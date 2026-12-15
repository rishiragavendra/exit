import { Hono } from 'hono';
import { z } from 'zod';
import type { Address, Hex } from 'viem';
import { ClaimStatus, buildClaimLink, computeIdHash, maskPhone, normalizePhone, parseUsdc, readClaim } from '@exit/sdk';
import { ONE_USDC } from '@exit/config';
import type { AppEnv } from '../context';
import { badRequest, forbidden, notFound } from '../errors';
import { body } from '../middleware/validation';
import { requireAccount } from '../middleware/session';
import { rateLimit } from '../middleware/rate-limit';
import { chainNow, signClaimRelease } from '../services/chain';
import { demoDeposit } from '../services/relayer';
import { clientIp } from './auth';

const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'expected 32 bytes of hex');
const ATTESTATION_TTL_SEC = 15 * 60;
const DEMO_MAX = 500n * ONE_USDC;

export const claimRoutes = new Hono<AppEnv>()
  /** Public, read-only: who sent this payment (labels only; amounts come from chain in the app). */
  .get('/:claimId/meta', async (c) => {
    const claimId = c.req.param('claimId');
    if (!bytes32.safeParse(claimId).success) throw badRequest('Invalid payment link.');
    const deps = c.get('deps');
    const claim = await readClaim(deps.chain.publicClient, deps.chain.deployment.escrow, claimId as Hex);
    if (claim.status === ClaimStatus.NONE) throw notFound('This payment link does not exist.');
    let senderLabel = 'Unknown sender';
    if (claim.sender.toLowerCase() === deps.chain.relayer.account.address.toLowerCase()) {
      senderLabel = 'Asha (EXIT demo sender)';
    } else {
      const rows = await deps.db.query<{ display_name: string | null; phone: string | null }>(
        `SELECT display_name, phone FROM users WHERE lower(account) = lower($1)`,
        [claim.sender],
      );
      if (rows[0]) {
        const masked = rows[0].phone ? maskPhone(rows[0].phone) : 'EXIT user';
        senderLabel = rows[0].display_name ? `${rows[0].display_name} (${masked})` : masked;
      }
    }
    return c.json({ claimId, senderLabel });
  })
  /**
   * Issues the verifier attestation that lets the signed-in user's own account claim the payment.
   * Checks: the phone verified by OTP + the link secret reproduce the on-chain idHash, the claim is
   * open and unexpired. The attestation is bound to (claimId, account, deadline).
   */
  .post('/attest', async (c) => {
    const s = requireAccount(c);
    const deps = c.get('deps');
    await rateLimit(deps.db, `attest:${s.user.id}`, 20, 600);
    const { claimId, linkSecret } = await body(c, z.object({ claimId: bytes32, linkSecret: bytes32 }));
    const claim = await readClaim(deps.chain.publicClient, deps.chain.deployment.escrow, claimId as Hex);
    if (claim.status === ClaimStatus.NONE) throw notFound('This payment link does not exist.');
    if (claim.status !== ClaimStatus.OPEN) throw badRequest('This payment has already been claimed, cancelled or refunded.');
    const now = await chainNow(deps.chain);
    if (claim.expiry < now) throw badRequest('This payment link has expired. The sender can get a refund.');
    if (!s.user.phone || computeIdHash(s.user.phone, linkSecret as Hex).toLowerCase() !== claim.idHash.toLowerCase()) {
      throw forbidden('This payment was sent to a different phone number, or the link is incomplete.');
    }
    const deadline = BigInt(Math.min(now + ATTESTATION_TTL_SEC, claim.expiry));
    const attestation = await signClaimRelease(deps.chain, claimId as Hex, s.user.account as Address, deadline);
    deps.log.info('claim.attested', { userId: s.user.id, claimId });
    return c.json({ claimId, recipient: s.user.account, deadline: deadline.toString(), attestation });
  })
  /**
   * Demo sender: locks test USDC from the relayer's own test balance into escrow for a synthetic
   * phone number and returns the claim link. Only for MockUSDC demo deployments.
   */
  .post('/demo-send', async (c) => {
    const deps = c.get('deps');
    if (!deps.env.DEMO_SENDER) throw forbidden('The demo sender is turned off on this deployment.');
    const input = await body(c, z.object({ phone: z.string().min(5).max(20), amount: z.string().min(1).max(20) }));
    const phone = normalizePhone(input.phone);
    if (!phone) throw badRequest('Enter a phone number with 6 to 15 digits.');
    let amount: bigint;
    try {
      amount = parseUsdc(input.amount);
    } catch (e) {
      throw badRequest((e as Error).message);
    }
    if (amount <= 0n || amount > DEMO_MAX) throw badRequest('Demo payments can be between 0.01 and 500 test USDC.');
    await rateLimit(deps.db, `demo:ip:${clientIp(c)}`, 20, 3600);
    await rateLimit(deps.db, `demo:phone:${phone}`, 10, 3600);
    const { claimId, linkSecret, txHash } = await demoDeposit(deps.chain, phone, amount);
    deps.log.info('demo.sent', { phone, claimId, amount: amount.toString(), txHash });
    return c.json({ claimId, link: buildClaimLink(deps.env.APP_ORIGIN, claimId, linkSecret), txHash, amount: amount.toString() });
  });
