import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Address } from 'viem';
import { readAccountStatus } from '@exit/sdk';
import type { AppEnv, UserRow } from '../context';
import { badRequest, conflict } from '../errors';
import { body } from '../middleware/validation';
import { requireAccount, requireRecentOtp } from '../middleware/session';
import { rateLimit } from '../middleware/rate-limit';
import { chainNow, signRecovery } from '../services/chain';
import { finalizeOnChain, startRecoveryOnChain } from '../services/relayer';
import { publicUser } from './auth';
import { requestIp, requestUserAgent } from '../middleware/session';
import { logAuthEvent } from '../services/audit';
import { alertEmail, deviceLabel, sendAlert } from '../services/email';

const uint = z.string().regex(/^\d{1,78}$/);

export const recoveryRoutes = new Hono<AppEnv>()
  /**
   * "New phone request": after a fresh OTP, the verifier attests a new everyday key and the relayer
   * starts the on-chain timelock. Nothing moves funds; the old keys can cancel during the delay, and
   * the backup (EXIT) key keeps working throughout.
   */
  .post('/request', async (c) => {
    const s = requireAccount(c);
    requireRecentOtp(s);
    const deps = c.get('deps');
    await rateLimit(deps.db, `recovery:${s.user.id}`, 3, 3600, 'Too many new-phone requests. Try again later.');
    const input = await body(c, z.object({ credentialId: z.string().regex(/^[A-Za-z0-9_-]{16,512}$/), x: uint, y: uint }));
    const account = s.user.account as Address;
    const status = await readAccountStatus(deps.chain.publicClient, account, deps.chain.deployment.token);
    if (status.pendingRecoveryAfter) throw conflict('A new-phone request is already waiting.');
    const x = BigInt(input.x);
    const y = BigInt(input.y);
    if (s.user.app_key_x === input.x && s.user.app_key_y === input.y) throw badRequest('This device already has the current key.');
    const deadline = BigInt((await chainNow(deps.chain)) + 900);
    const attestation = await signRecovery(deps.chain, account, x, y, status.recoveryNonce, deadline);
    const { txHash } = await startRecoveryOnChain(deps.chain, account, x, y, deadline, attestation);
    const rows = await deps.db.query<UserRow>(
      `UPDATE users SET pending_credential_id = $1, pending_key_x = $2, pending_key_y = $3 WHERE id = $4 RETURNING *`,
      [input.credentialId, input.x, input.y, s.user.id],
    );
    await deps.db.query(
      `INSERT INTO notifications (id, user_id, ref, kind, title, body, tx_hash) VALUES ($1,$2,$3,'alert',$4,$5,$6)
       ON CONFLICT (user_id, ref) DO NOTHING`,
      [
        randomUUID(),
        s.user.id,
        `recovery-request:${txHash}`,
        'New phone request started',
        'Payments from your old phone are paused until the safety delay ends. Your backup access still works. If this was not you, cancel from your old phone or the Exit Portal.',
        txHash,
      ],
    );
    deps.log.info('recovery.started', { userId: s.user.id, account, txHash });
    const ip = requestIp(c);
    const ua = requestUserAgent(c);
    await logAuthEvent(deps, { kind: 'recovery_requested', userId: s.user.id, email: s.user.email, ip, userAgent: ua, detail: txHash });
    await sendAlert(
      deps,
      s.user.email,
      alertEmail(
        'A new phone asked to take over your wallet',
        [
          'Someone signed in with your email code and started a "New phone request" for your EXIT wallet. Payments from your current phone are paused until the safety delay ends.',
          'If this was you, wait for the delay to finish on the new phone. If it was NOT you, cancel it now from Safety Centre on your current phone, or from the Exit Portal with your backup key.',
        ],
        { ip, device: deviceLabel(ua) },
      ),
    );
    const after = await readAccountStatus(deps.chain.publicClient, account, deps.chain.deployment.token);
    return c.json({ txHash, executeAfter: after.pendingRecoveryAfter, user: publicUser(rows[0]!) });
  })
  /** Anyone may finalize on chain after the delay; this just pays the gas for the user. */
  .post('/finalize', async (c) => {
    const s = requireAccount(c);
    const deps = c.get('deps');
    const { which } = await body(c, z.object({ which: z.enum(['recovery', 'exit-key']) }));
    const account = s.user.account as Address;
    const status = await readAccountStatus(deps.chain.publicClient, account, deps.chain.deployment.token);
    const now = await chainNow(deps.chain);
    const after = which === 'recovery' ? status.pendingRecoveryAfter : status.pendingExitAfter;
    if (!after) throw badRequest('Nothing is waiting to be completed.');
    if (now < after) throw badRequest('The safety delay has not ended yet.');
    const { txHash } = await finalizeOnChain(deps.chain, account, which === 'recovery' ? 'finalizeRecovery' : 'finalizeExitKey');
    return c.json({ txHash });
  });
