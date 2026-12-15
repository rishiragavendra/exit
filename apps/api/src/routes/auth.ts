import { Hono } from 'hono';
import { z } from 'zod';
import { maskPhone, normalizePhone } from '@exit/sdk';
import type { AppEnv, UserRow } from '../context';
import { emailDelivery } from '../env';
import { badRequest, notFound } from '../errors';
import { body } from '../middleware/validation';
import { createSession, destroySession, requestIp, requestUserAgent, requireSession, sessionPublicId } from '../middleware/session';
import { logAuthEvent } from '../services/audit';
import { alertEmail, deviceLabel, maskEmail, sendAlert } from '../services/email';
import { WrongCode, linkPhone, normalizeEmail, requestEmailOtp, requestPhoneOtp, upsertUserByEmail, verifyEmailOtp, verifyPhoneOtp } from '../services/otp';

const iso = (d: string | Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    emailVerified: !!u.email_verified_at,
    phone: u.phone,
    /** Phone numbers are in test mode: any number is accepted and no SMS is sent. */
    phoneMode: 'test' as const,
    displayName: u.display_name,
    account: u.account,
    appCredentialId: u.app_credential_id,
    appKey: u.app_key_x && u.app_key_y ? { x: u.app_key_x, y: u.app_key_y } : null,
    pendingCredentialId: u.pending_credential_id,
    pendingKey: u.pending_key_x && u.pending_key_y ? { x: u.pending_key_x, y: u.pending_key_y } : null,
  };
}

/** Kept for existing callers. */
export const clientIp = requestIp;

const code6 = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');

export const authRoutes = new Hono<AppEnv>()
  // ---------------------------------------------------------------- email: primary sign-in
  .post('/email/request', async (c) => {
    const { email: raw } = await body(c, z.object({ email: z.string().min(3).max(254) }));
    const email = normalizeEmail(raw);
    if (!email) throw badRequest('Enter a valid email address, like name@example.com.');
    const deps = c.get('deps');
    const ip = requestIp(c);
    const r = await requestEmailOtp(deps, email, ip);
    await logAuthEvent(deps, { kind: 'email_code_sent', email, ip, userAgent: requestUserAgent(c), detail: r.delivery });
    return c.json({ challengeId: r.challengeId, expiresAt: r.expiresAt, email, delivery: r.delivery, devCode: r.devCode });
  })
  .post('/email/verify', async (c) => {
    const { challengeId, code } = await body(c, z.object({ challengeId: z.string().uuid(), code: code6 }));
    const deps = c.get('deps');
    const ip = requestIp(c);
    const ua = requestUserAgent(c);
    let email: string;
    try {
      email = await verifyEmailOtp(deps, challengeId, code);
    } catch (e) {
      if (e instanceof WrongCode) await logAuthEvent(deps, { kind: 'email_code_failed', email: e.email, ip, userAgent: ua });
      throw e;
    }
    const { user, isNew } = await upsertUserByEmail(deps, email);
    const prev = c.get('session');
    if (prev) await deps.db.query(`UPDATE sessions SET revoked_at = now(), revoked_reason = 'replaced' WHERE token_hash = $1 AND revoked_at IS NULL`, [prev.tokenHash]);
    const sessionId = await createSession(c, user, 'email_otp');
    await logAuthEvent(deps, { kind: isNew ? 'signup' : 'login', userId: user.id, email, ip, userAgent: ua, detail: `session ${sessionId}` });
    if (!isNew && user.account) {
      await sendAlert(
        deps,
        email,
        alertEmail('New sign-in to your EXIT account', ['Someone just signed in to your EXIT account with a code sent to this email.', 'If it was you, there is nothing to do.'], {
          ip,
          device: deviceLabel(ua),
        }),
      );
    }
    return c.json({ user: publicUser(user), isNew });
  })
  // ---------------------------------------------------------------- phone: test mode, linked after email
  .post('/phone/request', async (c) => {
    const s = requireSession(c);
    const { phone } = await body(c, z.object({ phone: z.string().min(4).max(24) }));
    const e164 = normalizePhone(phone);
    if (!e164) throw badRequest('Enter a phone number with 6 to 15 digits.');
    if (s.user.account && s.user.phone && s.user.phone !== e164) throw badRequest('Your wallet is tied to the phone number you signed up with.');
    const deps = c.get('deps');
    const r = await requestPhoneOtp(deps, s.user, e164, requestIp(c));
    await logAuthEvent(deps, { kind: 'phone_code_sent', userId: s.user.id, phone: e164, ip: requestIp(c), userAgent: requestUserAgent(c), detail: 'test mode' });
    return c.json({ challengeId: r.challengeId, expiresAt: r.expiresAt, phone: e164, testCode: r.testCode, delivery: 'test' });
  })
  .post('/phone/verify', async (c) => {
    const s = requireSession(c);
    const { challengeId, code } = await body(c, z.object({ challengeId: z.string().uuid(), code: code6 }));
    const deps = c.get('deps');
    const phone = await verifyPhoneOtp(deps, s.user, challengeId, code);
    const { user, merged } = await linkPhone(deps, s.user, phone);
    const ip = requestIp(c);
    const ua = requestUserAgent(c);
    if (merged) {
      // The email moved onto an older phone-only account: start a fresh session for that account.
      await createSession(c, user, 'email_otp');
      await logAuthEvent(deps, { kind: 'account_merged', userId: user.id, email: user.email, phone, ip, userAgent: ua });
    } else {
      await logAuthEvent(deps, { kind: 'phone_linked', userId: user.id, email: user.email, phone, ip, userAgent: ua, detail: 'test mode' });
    }
    return c.json({ user: publicUser(user), merged });
  })
  // ---------------------------------------------------------------- session + profile
  .get('/me', async (c) => {
    const s = c.get('session');
    const delivery = emailDelivery(c.get('deps').env);
    if (!s) return c.json({ user: null, emailDelivery: delivery });
    return c.json({ user: publicUser(s.user), sessionId: s.id, otpVerifiedAt: s.otpVerifiedAt.toISOString(), expiresAt: s.expiresAt.toISOString(), emailDelivery: delivery });
  })
  .post('/profile', async (c) => {
    const s = requireSession(c);
    const { displayName } = await body(c, z.object({ displayName: z.string().trim().min(1).max(40) }));
    const clean = displayName.replace(/[<>]/g, '');
    const rows = await c.get('deps').db.query<UserRow>(`UPDATE users SET display_name = $1 WHERE id = $2 RETURNING *`, [clean, s.user.id]);
    return c.json({ user: publicUser(rows[0]!) });
  })
  .post('/logout', async (c) => {
    const s = c.get('session');
    const deps = c.get('deps');
    if (s) await logAuthEvent(deps, { kind: 'logout', userId: s.user.id, email: s.user.email, ip: requestIp(c), userAgent: requestUserAgent(c), detail: `session ${s.id}` });
    await destroySession(c, 'logout');
    return c.json({ ok: true });
  })
  /** Session log: every sign-in of this account, newest first, with device, IP and status. */
  .get('/sessions', async (c) => {
    const s = requireSession(c);
    const rows = await c.get('deps').db.query<{
      token_hash: string;
      auth_method: string | null;
      ip: string | null;
      user_agent: string | null;
      created_at: string | Date;
      last_seen_at: string | Date | null;
      expires_at: string | Date;
      revoked_at: string | Date | null;
      revoked_reason: string | null;
    }>(
      `SELECT token_hash, auth_method, ip, user_agent, created_at, last_seen_at, expires_at, revoked_at, revoked_reason
         FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
      [s.user.id],
    );
    const now = Date.now();
    return c.json({
      sessions: rows.map((r) => {
        const id = sessionPublicId(r.token_hash);
        const active = !r.revoked_at && new Date(r.expires_at).getTime() > now;
        return {
          id,
          current: id === s.id,
          status: r.revoked_at ? 'signed_out' : active ? 'active' : 'expired',
          method: r.auth_method ?? 'phone_otp',
          device: deviceLabel(r.user_agent),
          ip: r.ip,
          createdAt: iso(r.created_at),
          lastSeenAt: iso(r.last_seen_at) ?? iso(r.created_at),
          expiresAt: iso(r.expires_at),
          endedAt: iso(r.revoked_at),
          endedReason: r.revoked_reason,
        };
      }),
    });
  })
  .post('/sessions/revoke', async (c) => {
    const s = requireSession(c);
    const { id } = await body(c, z.object({ id: z.string().regex(/^[0-9a-f]{16}$/) }));
    const deps = c.get('deps');
    if (id === s.id) {
      await logAuthEvent(deps, { kind: 'logout', userId: s.user.id, email: s.user.email, ip: requestIp(c), userAgent: requestUserAgent(c), detail: `session ${id}` });
      await destroySession(c, 'logout');
      return c.json({ ok: true, signedOutHere: true });
    }
    const rows = await deps.db.query(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = 'revoked' WHERE user_id = $1 AND left(token_hash, 16) = $2 AND revoked_at IS NULL RETURNING token_hash`,
      [s.user.id, id],
    );
    if (!rows.length) throw notFound('That session is already signed out.');
    await logAuthEvent(deps, { kind: 'session_revoked', userId: s.user.id, email: s.user.email, ip: requestIp(c), userAgent: requestUserAgent(c), detail: `session ${id}` });
    return c.json({ ok: true, signedOutHere: false });
  })
  .post('/sessions/revoke-others', async (c) => {
    const s = requireSession(c);
    const deps = c.get('deps');
    const rows = await deps.db.query(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = 'revoked' WHERE user_id = $1 AND token_hash <> $2 AND revoked_at IS NULL AND expires_at > now() RETURNING token_hash`,
      [s.user.id, s.tokenHash],
    );
    await logAuthEvent(deps, { kind: 'sessions_revoked_others', userId: s.user.id, email: s.user.email, ip: requestIp(c), userAgent: requestUserAgent(c), detail: `${rows.length} session(s)` });
    return c.json({ ok: true, revoked: rows.length });
  })
  /** Security activity: sign-ins, codes, failures and changes for this account (and its email). */
  .get('/events', async (c) => {
    const s = requireSession(c);
    const rows = await c.get('deps').db.query<{ id: string; kind: string; ip: string | null; user_agent: string | null; detail: string | null; phone: string | null; created_at: string | Date }>(
      `SELECT id, kind, ip, user_agent, detail, phone, created_at FROM auth_events
        WHERE user_id = $1 OR (user_id IS NULL AND email = $2)
        ORDER BY created_at DESC LIMIT 40`,
      [s.user.id, s.user.email ?? ''],
    );
    return c.json({
      events: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        device: deviceLabel(r.user_agent),
        ip: r.ip,
        phone: r.phone ? maskPhone(r.phone) : null,
        detail: r.detail,
        at: iso(r.created_at),
      })),
      email: s.user.email ? maskEmail(s.user.email) : null,
    });
  });
