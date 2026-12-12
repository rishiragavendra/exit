import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { isSyntheticPhone } from '@exit/sdk';
import type { Deps, UserRow } from '../context';
import { badRequest, tooMany } from '../errors';
import { rateLimit } from '../middleware/rate-limit';

const OTP_TTL_SEC = 300;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_SEC = 15;

function codeHash(secret: string, challengeId: string, code: string): string {
  return createHmac('sha256', secret).update(`${challengeId}:${code}`).digest('hex');
}

/**
 * Synthetic OTP: only numbers in the +91 90000 xxxxx test range are accepted and no SMS is sent.
 * The code is returned to the caller as `testCode` and the UI labels it as a test code.
 */
export async function requestOtp(deps: Deps, phone: string, ip: string) {
  if (!isSyntheticPhone(phone)) {
    throw badRequest('This prototype only accepts synthetic test numbers from +91 90000 00000 to +91 90000 99999.');
  }
  await rateLimit(deps.db, `otp:phone:${phone}`, 6, 600);
  await rateLimit(deps.db, `otp:ip:${ip}`, 40, 600);
  const recent = await deps.db.query<{ created_at: string | Date }>(
    `SELECT created_at FROM otp_challenges WHERE phone = $1 ORDER BY created_at DESC LIMIT 1`,
    [phone],
  );
  if (recent[0] && Date.now() - new Date(recent[0].created_at).getTime() < RESEND_COOLDOWN_SEC * 1000) {
    throw tooMany(`Please wait ${RESEND_COOLDOWN_SEC} seconds before asking for another code.`);
  }
  const id = randomUUID();
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const expiresAt = new Date(Date.now() + OTP_TTL_SEC * 1000);
  await deps.db.query(
    `INSERT INTO otp_challenges (id, phone, code_hash, expires_at) VALUES ($1, $2, $3, $4)`,
    [id, phone, codeHash(deps.env.SESSION_SECRET, id, code), expiresAt.toISOString()],
  );
  return { challengeId: id, expiresAt: expiresAt.toISOString(), testCode: code };
}

/** Consumes a challenge exactly once. Returns the verified phone number. */
export async function verifyOtp(deps: Deps, challengeId: string, code: string): Promise<string> {
  const rows = await deps.db.query<{
    phone: string;
    code_hash: string;
    attempts: number;
    expires_at: string | Date;
    consumed_at: string | Date | null;
  }>(`SELECT phone, code_hash, attempts, expires_at, consumed_at FROM otp_challenges WHERE id = $1`, [challengeId]);
  const row = rows[0];
  if (!row || row.consumed_at || new Date(row.expires_at).getTime() < Date.now()) {
    throw badRequest('This code has expired. Ask for a new one.');
  }
  if (row.attempts >= MAX_ATTEMPTS) throw tooMany('Too many wrong codes. Ask for a new one.');
  await deps.db.query(`UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = $1`, [challengeId]);
  const expected = Buffer.from(row.code_hash, 'hex');
  const actual = Buffer.from(codeHash(deps.env.SESSION_SECRET, challengeId, code), 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    const left = MAX_ATTEMPTS - row.attempts - 1;
    throw badRequest(left > 0 ? `That code is not right. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong codes. Ask for a new one.');
  }
  const consumed = await deps.db.query(
    `UPDATE otp_challenges SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id`,
    [challengeId],
  );
  if (consumed.length === 0) throw badRequest('This code was already used. Ask for a new one.');
  return row.phone;
}

export async function upsertUser(deps: Deps, phone: string): Promise<UserRow> {
  const rows = await deps.db.query<UserRow>(
    `INSERT INTO users (id, phone) VALUES ($1, $2)
     ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone
     RETURNING *`,
    [randomUUID(), phone],
  );
  return rows[0]!;
}
