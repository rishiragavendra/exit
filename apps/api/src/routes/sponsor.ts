import { Hono } from 'hono';
import { z } from 'zod';
import type { Address } from 'viem';
import { deserializeUserOp } from '@exit/sdk';
import type { AppEnv } from '../context';
import { ApiError, badRequest } from '../errors';
import { body } from '../middleware/validation';
import { requireAccount } from '../middleware/session';
import { rateLimit } from '../middleware/rate-limit';
import { checkSponsorable, sponsor } from '../services/sponsorship';

const hex = z.string().regex(/^0x[0-9a-fA-F]*$/);
const uint = z.string().regex(/^\d{1,78}$/);

const userOpSchema = z.object({
  sender: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  nonce: uint,
  initCode: hex,
  callData: hex.refine((v) => v.length >= 10 && v.length <= 20_000, 'callData size'),
  callGasLimit: uint,
  verificationGasLimit: uint,
  preVerificationGas: uint,
  maxFeePerGas: uint,
  maxPriorityFeePerGas: uint,
  paymasterAndData: hex,
  signature: hex.refine((v) => v.length <= 10_000, 'signature size'),
});

export const sponsorRoutes = new Hono<AppEnv>()
  /**
   * Relays an everyday-key UserOperation the user's device already signed. `intentId` makes retries
   * idempotent: the same intent never produces a second submission.
   */
  .post('/userop', async (c) => {
    const s = requireAccount(c);
    const deps = c.get('deps');
    const input = await body(c, z.object({ intentId: z.string().uuid(), userOp: userOpSchema }));
    const existing = await deps.db.query<{ user_id: string; tx_hash: string | null; status: string; error: string | null }>(
      `SELECT user_id, tx_hash, status, error FROM payment_intents WHERE intent_id = $1`,
      [input.intentId],
    );
    if (existing[0]) {
      if (existing[0].user_id !== s.user.id) throw badRequest('Invalid request id.');
      if (existing[0].status === 'submitted') return c.json({ intentId: input.intentId, txHash: existing[0].tx_hash, duplicate: true });
      if (existing[0].status === 'pending') throw new ApiError(409, 'in_progress', 'This payment is already being submitted.');
      throw new ApiError(422, 'op_rejected', existing[0].error ?? 'This request failed. Start a new payment.');
    }
    await rateLimit(deps.db, `sponsor:${s.user.id}`, 40, 3600, 'Too many operations this hour.');
    const op = deserializeUserOp(input.userOp);
    checkSponsorable(op, s.user.account as Address);
    const inserted = await deps.db.query(
      `INSERT INTO payment_intents (intent_id, user_id, status) VALUES ($1, $2, 'pending') ON CONFLICT (intent_id) DO NOTHING RETURNING intent_id`,
      [input.intentId, s.user.id],
    );
    if (inserted.length === 0) throw new ApiError(409, 'in_progress', 'This payment is already being submitted.');
    try {
      const { txHash, userOpHash } = await sponsor(deps.chain, op);
      await deps.db.query(`UPDATE payment_intents SET status = 'submitted', tx_hash = $1, user_op_hash = $2 WHERE intent_id = $3`, [
        txHash,
        userOpHash,
        input.intentId,
      ]);
      deps.log.info('sponsor.submitted', { userId: s.user.id, txHash, selector: op.callData.slice(0, 10) });
      return c.json({ intentId: input.intentId, txHash, userOpHash });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'failed';
      await deps.db.query(`UPDATE payment_intents SET status = 'failed', error = $1 WHERE intent_id = $2`, [msg, input.intentId]);
      throw e;
    }
  })
  .get('/userop/:intentId', async (c) => {
    const s = requireAccount(c);
    const rows = await c.get('deps').db.query<{ tx_hash: string | null; status: string; error: string | null }>(
      `SELECT tx_hash, status, error FROM payment_intents WHERE intent_id = $1 AND user_id = $2`,
      [c.req.param('intentId'), s.user.id],
    );
    if (!rows[0]) return c.json({ status: 'unknown' });
    return c.json({ status: rows[0].status, txHash: rows[0].tx_hash, error: rows[0].error });
  });
