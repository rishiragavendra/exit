import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Deps, UserRow } from '../context';
import { emailDelivery } from '../env';
import { ApiError, badRequest, conflict, tooMany } from '../errors';
import { rateLimit } from '../middleware/rate-limit';
import { otpEmail, sendMail } from './email';

const OTP_TTL_SEC = 300;
const MAX_ATTEMPTS = 5;
export const EMAIL_RESEND_COOLDOWN_SEC = 30;
export const PHONE_RESEND_COOLDOWN_SEC = 15;

type Channel = 'email' | 'phone';

function codeHash(secret: string, challengeId: string, code: string): string {
  return createHmac('sha256', secret).update(`${challengeId}:${code}`).digest('hex');
}

/** Lower-cased, trimmed email, or null when it is not a plausible address. */
export function normalizeEmail(input: string): string | null {
  const e = input.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@<>()[\]\\,;:"]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(e)) return null;
  return e;
}

async function cooldown(deps: Deps, column: 'email' | 'phone', value: string, sec: number) {
  const recent = await deps.db.query<{ created_at: string | Date }>(
    `SELECT created_at FROM otp_challenges WHERE ${column} = $1 ORDER BY created_at DESC LIMIT 1`,
    [value],
  );
  if (recent[0] && Date.now() - new Date(recent[0].created_at).getTime() < sec * 1000) {
    throw tooMany(`Please wait ${sec} seconds before asking for another code.`);
  }
}

async function createChallenge(deps: Deps, channel: Channel, target: { email?: string; phone?: string; userId?: string }) {
  const id = randomUUID();
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const expiresAt = new Date(Date.now() + OTP_TTL_SEC * 1000);
  await deps.db.query(
    `INSERT INTO otp_challenges (id, channel, email, phone, user_id, code_hash, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, channel, target.email ?? null, target.phone ?? null, target.userId ?? null, codeHash(deps.env.SESSION_SECRET, id, code), expiresAt.toISOString()],
  );
  return { id, code, expiresAt };
}

/** Consumes a challenge exactly once (constant-time compare, 5 attempts, 5-minute expiry). */
async function consumeChallenge(deps: Deps, channel: Channel, challengeId: string, code: string) {
  const rows = await deps.db.query<{
    channel: string;
    email: string | null;
    phone: string | null;
    user_id: string | null;
    code_hash: string;
    attempts: number;
    expires_at: string | Date;
    consumed_at: string | Date | null;
  }>(`SELECT channel, email, phone, user_id, code_hash, attempts, expires_at, consumed_at FROM otp_challenges WHERE id = $1`, [challengeId]);
  const row = rows[0];
  if (!row || row.channel !== channel || row.consumed_at || new Date(row.expires_at).getTime() < Date.now()) {
    throw badRequest('This code has expired. Ask for a new one.');
  }
  if (row.attempts >= MAX_ATTEMPTS) throw tooMany('Too many wrong codes. Ask for a new one.');
  await deps.db.query(`UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = $1`, [challengeId]);
  const expected = Buffer.from(row.code_hash, 'hex');
  const actual = Buffer.from(codeHash(deps.env.SESSION_SECRET, challengeId, code), 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    const left = MAX_ATTEMPTS - row.attempts - 1;
    throw new WrongCode(left > 0 ? `That code is not right. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong codes. Ask for a new one.', row.email, row.phone);
  }
  const consumed = await deps.db.query(`UPDATE otp_challenges SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id`, [challengeId]);
  if (consumed.length === 0) throw badRequest('This code was already used. Ask for a new one.');
  return row;
}

/** A wrong code; carries the target so the route can write it to the security log. */
export class WrongCode extends ApiError {
  constructor(
    message: string,
    public readonly email: string | null,
    public readonly phone: string | null,
  ) {
    super(400, 'wrong_code', message);
  }
}

// ------------------------------------------------------------------ email (primary, real delivery)

/**
 * Sends a real one-time code to any email address over SMTP. In local development without SMTP the
 * code is returned for the screen instead ("screen" delivery); production never does that.
 */
export async function requestEmailOtp(deps: Deps, email: string, ip: string) {
  const delivery = emailDelivery(deps.env);
  if (delivery === 'off') throw new ApiError(503, 'email_off', 'Email sign-in is not configured on this server yet. The site owner must set the SMTP settings.');
  await rateLimit(deps.db, `otp:email:${email}`, 5, 900, 'Too many codes for this email. Try again in 15 minutes.');
  await rateLimit(deps.db, `otp:ip:${ip}`, 30, 900);
  await cooldown(deps, 'email', email, EMAIL_RESEND_COOLDOWN_SEC);
  const ch = await createChallenge(deps, 'email', { email });
  if (delivery === 'smtp') {
    try {
      await sendMail(deps, { to: email, ...otpEmail(ch.code, OTP_TTL_SEC / 60) });
    } catch (e) {
      // An unsent code must not count against the cooldown.
      await deps.db.query(`DELETE FROM otp_challenges WHERE id = $1`, [ch.id]);
      throw e;
    }
    return { challengeId: ch.id, expiresAt: ch.expiresAt.toISOString(), delivery, devCode: undefined as string | undefined };
  }
  deps.log.info('otp.email.screen', { note: 'SMTP not configured; development code shown on screen' });
  return { challengeId: ch.id, expiresAt: ch.expiresAt.toISOString(), delivery, devCode: ch.code };
}

export async function verifyEmailOtp(deps: Deps, challengeId: string, code: string): Promise<string> {
  const row = await consumeChallenge(deps, 'email', challengeId, code);
  return row.email!;
}

/** Finds or creates the user for a verified email. Returns whether the account is new. */
export async function upsertUserByEmail(deps: Deps, email: string): Promise<{ user: UserRow; isNew: boolean }> {
  const found = await deps.db.query<UserRow>(`UPDATE users SET email_verified_at = now() WHERE email = $1 RETURNING *`, [email]);
  if (found[0]) return { user: found[0], isNew: false };
  const rows = await deps.db.query<UserRow>(
    `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())
     ON CONFLICT (email) DO UPDATE SET email_verified_at = now()
     RETURNING *`,
    [randomUUID(), email],
  );
  return { user: rows[0]!, isNew: true };
}

// ------------------------------------------------------------------ phone (test mode)

/**
 * TEST MODE: any phone number is accepted and no SMS is sent. The code is returned for the screen so the
 * flow keeps its real shape; a real SMS provider would replace only this delivery step.
 */
export async function requestPhoneOtp(deps: Deps, user: UserRow, phone: string, ip: string) {
  await rateLimit(deps.db, `otp:phone:${phone}`, 6, 600);
  await rateLimit(deps.db, `otp:phone-user:${user.id}`, 10, 600);
  await rateLimit(deps.db, `otp:ip:${ip}`, 30, 900);
  await cooldown(deps, 'phone', phone, PHONE_RESEND_COOLDOWN_SEC);
  const ch = await createChallenge(deps, 'phone', { phone, userId: user.id });
  return { challengeId: ch.id, expiresAt: ch.expiresAt.toISOString(), testCode: ch.code };
}

export async function verifyPhoneOtp(deps: Deps, user: UserRow, challengeId: string, code: string): Promise<string> {
  const row = await consumeChallenge(deps, 'phone', challengeId, code);
  if (row.user_id !== user.id) throw badRequest('This code belongs to a different sign-in. Ask for a new one.');
  return row.phone!;
}

/**
 * Links a phone number to the signed-in (email-verified) user.
 * - Free number: linked.
 * - Number of an older phone-only account (created before email sign-in existed): that account takes
 *   over this verified email, so earlier test wallets are not stranded. Only when the current user is
 *   brand new (no wallet, no phone).
 * - Number already linked to another email: refused.
 */
export async function linkPhone(deps: Deps, user: UserRow, phone: string): Promise<{ user: UserRow; merged: boolean }> {
  if (user.phone === phone) return { user, merged: false };
  if (user.account) throw conflict('Your wallet is tied to the phone number you signed up with, so it cannot be changed.');
  const existing = (await deps.db.query<UserRow>(`SELECT * FROM users WHERE phone = $1`, [phone]))[0];
  if (!existing) {
    const rows = await deps.db.query<UserRow>(`UPDATE users SET phone = $1, phone_linked_at = now() WHERE id = $2 RETURNING *`, [phone, user.id]);
    return { user: rows[0]!, merged: false };
  }
  if (existing.email || user.phone) throw conflict('This number is already linked to another EXIT account.');
  // Legacy phone-only account: move the verified email onto it and drop the empty email-only row.
  await deps.db.query(`DELETE FROM users WHERE id = $1 AND account IS NULL AND phone IS NULL`, [user.id]);
  const rows = await deps.db.query<UserRow>(
    `UPDATE users SET email = $1, email_verified_at = $2, phone_linked_at = COALESCE(phone_linked_at, now()) WHERE id = $3 RETURNING *`,
    [user.email, user.email_verified_at ?? new Date(), existing.id],
  );
  return { user: rows[0]!, merged: true };
}
