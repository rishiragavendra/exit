import { Hono } from 'hono';
import { z } from 'zod';
import { normalizePhone } from '@exit/sdk';
import type { AppEnv, UserRow } from '../context';
import { badRequest } from '../errors';
import { body } from '../middleware/validation';
import { createSession, destroySession, requireSession } from '../middleware/session';
import { requestOtp, upsertUser, verifyOtp } from '../services/otp';

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    phone: u.phone,
    displayName: u.display_name,
    account: u.account,
    appCredentialId: u.app_credential_id,
    appKey: u.app_key_x && u.app_key_y ? { x: u.app_key_x, y: u.app_key_y } : null,
    pendingCredentialId: u.pending_credential_id,
    pendingKey: u.pending_key_x && u.pending_key_y ? { x: u.pending_key_x, y: u.pending_key_y } : null,
  };
}

export function clientIp(c: { req: { header(n: string): string | undefined } }): string {
  return c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
}

export const authRoutes = new Hono<AppEnv>()
  .post('/otp/request', async (c) => {
    const { phone } = await body(c, z.object({ phone: z.string().min(5).max(20) }));
    const e164 = normalizePhone(phone);
    if (!e164) throw badRequest('Enter a 10-digit mobile number.');
    const r = await requestOtp(c.get('deps'), e164, clientIp(c));
    return c.json({ challengeId: r.challengeId, expiresAt: r.expiresAt, phone: e164, testCode: r.testCode, delivery: 'synthetic' });
  })
  .post('/otp/verify', async (c) => {
    const { challengeId, code } = await body(
      c,
      z.object({ challengeId: z.string().uuid(), code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') }),
    );
    const deps = c.get('deps');
    const phone = await verifyOtp(deps, challengeId, code);
    const user = await upsertUser(deps, phone);
    const prev = c.get('session');
    if (prev) await deps.db.query(`DELETE FROM sessions WHERE token_hash = $1`, [prev.tokenHash]);
    await createSession(c, user);
    return c.json({ user: publicUser(user) });
  })
  .get('/me', async (c) => {
    const s = c.get('session');
    if (!s) return c.json({ user: null });
    return c.json({ user: publicUser(s.user), otpVerifiedAt: s.otpVerifiedAt.toISOString(), expiresAt: s.expiresAt.toISOString() });
  })
  .post('/profile', async (c) => {
    const s = requireSession(c);
    const { displayName } = await body(c, z.object({ displayName: z.string().trim().min(1).max(40) }));
    const clean = displayName.replace(/[<>]/g, '');
    const rows = await c.get('deps').db.query<UserRow>(`UPDATE users SET display_name = $1 WHERE id = $2 RETURNING *`, [clean, s.user.id]);
    return c.json({ user: publicUser(rows[0]!) });
  })
  .post('/logout', async (c) => {
    await destroySession(c);
    return c.json({ ok: true });
  });
