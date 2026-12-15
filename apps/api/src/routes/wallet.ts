import { createHmac, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Address } from 'viem';
import { findKeyIndex, maskPhone, normalizePhone, parseInrToPaise, readKeys } from '@exit/sdk';
import type { AppEnv, Deps, UserRow } from '../context';
import { badRequest, conflict } from '../errors';
import { body } from '../middleware/validation';
import { requestIp, requestUserAgent, requireAccount, requirePhone, requireSession } from '../middleware/session';
import { logAuthEvent } from '../services/audit';
import { rateLimit } from '../middleware/rate-limit';
import { createAccount } from '../services/relayer';
import { publicUser } from './auth';

/**
 * Payment request links (/send?to=&amount=&sig=) are signed by the server, so the recipient number and
 * the requested amount cannot be changed by editing the link. The signature covers exactly the
 * requester's phone and the amount in paise ("" when no amount was set).
 */
function requestSignature(deps: Deps, phone: string, paise: string): string {
  return createHmac('sha256', deps.env.SESSION_SECRET).update(`exit-request:v1:${phone}:${paise}`).digest('base64url').slice(0, 22);
}

function amountToPaise(amount: string | undefined): string | null {
  if (!amount || !amount.trim()) return '';
  try {
    const p = parseInrToPaise(amount);
    return p > 0n ? p.toString() : null;
  } catch {
    return null;
  }
}

const uint = z.string().regex(/^\d{1,78}$/, 'expected a decimal integer');

export const walletRoutes = new Hono<AppEnv>()
  /** Creates (or returns) the user's smart account for their first everyday passkey. */
  .post('/', async (c) => {
    const s = requirePhone(c);
    const deps = c.get('deps');
    const input = await body(
      c,
      z.object({
        credentialId: z.string().regex(/^[A-Za-z0-9_-]{16,512}$/),
        x: uint,
        y: uint,
        displayName: z.string().trim().min(1).max(40).optional(),
      }),
    );
    const x = BigInt(input.x);
    const y = BigInt(input.y);
    if (x === 0n || y === 0n) throw badRequest('Invalid public key.');
    if (s.user.account) {
      if (s.user.app_key_x === input.x && s.user.app_key_y === input.y) {
        return c.json({ user: publicUser(s.user), txHash: null });
      }
      throw conflict('This account already has a wallet. Use "New phone request" to move it to this device.');
    }
    await rateLimit(deps.db, `wallet:create:${s.user.id}`, 5, 3600);
    const { account, txHash, blockNumber } = await createAccount(deps.chain, x, y);
    const taken = await deps.db.query<{ id: string }>(`SELECT id FROM users WHERE lower(account) = lower($1) AND id <> $2`, [account, s.user.id]);
    if (taken.length) throw conflict('This passkey is already linked to another wallet.');
    const rows = await deps.db.query<UserRow>(
      `UPDATE users SET account = $1, app_credential_id = $2, app_key_x = $3, app_key_y = $4, created_block = $5,
              display_name = COALESCE($6, display_name)
        WHERE id = $7 RETURNING *`,
      [account, input.credentialId, input.x, input.y, blockNumber.toString(), input.displayName?.replace(/[<>]/g, '') ?? null, s.user.id],
    );
    deps.log.info('wallet.created', { userId: s.user.id, account, txHash });
    await logAuthEvent(deps, { kind: 'wallet_created', userId: s.user.id, email: s.user.email, ip: requestIp(c), userAgent: requestUserAgent(c), detail: account });
    return c.json({ user: publicUser(rows[0]!), txHash });
  })
  /**
   * Reconciles DB metadata with chain state after a recovery finalizes: if the pending key is now an
   * active key on chain, it becomes the recorded everyday key.
   */
  .post('/sync', async (c) => {
    const s = requireAccount(c);
    const deps = c.get('deps');
    let user: UserRow = s.user;
    if (user.pending_key_x && user.pending_key_y) {
      const keys = await readKeys(deps.chain.publicClient, user.account as Address);
      const idx = findKeyIndex(keys, BigInt(user.pending_key_x), BigInt(user.pending_key_y));
      if (idx !== null) {
        const rows = await deps.db.query<UserRow>(
          `UPDATE users SET app_credential_id = pending_credential_id, app_key_x = pending_key_x, app_key_y = pending_key_y,
                  pending_credential_id = NULL, pending_key_x = NULL, pending_key_y = NULL
            WHERE id = $1 RETURNING *`,
          [user.id],
        );
        user = rows[0]!;
      }
    }
    return c.json({ user: publicUser(user) });
  })
  /** Who is this phone number? Used by Send to choose direct transfer vs a payment link. */
  .post('/recipients/lookup', async (c) => {
    const s = requireSession(c);
    const deps = c.get('deps');
    await rateLimit(deps.db, `lookup:${s.user.id}`, 60, 600);
    const { phone } = await body(c, z.object({ phone: z.string().min(5).max(20) }));
    const e164 = normalizePhone(phone);
    if (!e164) throw badRequest('Enter a phone number with 6 to 15 digits.');
    const rows = await deps.db.query<{ account: string | null; display_name: string | null }>(
      `SELECT account, display_name FROM users WHERE phone = $1`,
      [e164],
    );
    const r = rows[0];
    return c.json({
      phone: e164,
      masked: maskPhone(e164),
      registered: !!r?.account,
      account: r?.account ?? null,
      displayName: r?.display_name ?? null,
      isSelf: e164 === s.user.phone,
    });
  })
  /** Signs a payment request for the signed-in person's own number (and amount, if set). */
  .post('/request-link', async (c) => {
    const s = requirePhone(c);
    const deps = c.get('deps');
    await rateLimit(deps.db, `reqlink:${s.user.id}`, 60, 600);
    const { amount } = await body(c, z.object({ amount: z.string().max(20).optional() }));
    const paise = amountToPaise(amount);
    if (paise === null) throw badRequest('Enter an amount like 1,500');
    return c.json({ phone: s.user.phone, amountPaise: paise, sig: requestSignature(deps, s.user.phone, paise) });
  })
  /** Checks that a request link was not edited: same number and amount as when it was signed. */
  .post('/request-link/verify', async (c) => {
    const deps = c.get('deps');
    await rateLimit(deps.db, `reqverify:${requestIp(c)}`, 120, 600);
    const input = await body(c, z.object({ to: z.string().max(24), amount: z.string().max(20).optional(), sig: z.string().max(64).optional() }));
    const phone = normalizePhone(input.to);
    const paise = amountToPaise(input.amount);
    if (!phone || paise === null || !input.sig) return c.json({ valid: false });
    const expected = Buffer.from(requestSignature(deps, phone, paise));
    const given = Buffer.from(input.sig);
    const valid = expected.length === given.length && timingSafeEqual(expected, given);
    return c.json({ valid, phone, amountPaise: paise });
  });
