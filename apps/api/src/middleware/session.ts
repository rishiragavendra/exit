import { createHash, randomBytes } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, Deps, SessionInfo, UserRow } from '../context';
import { cookieSecure } from '../env';
import { forbidden, unauthorized } from '../errors';

export function cookieName(deps: Deps): string {
  return cookieSecure(deps.env) ? '__Host-exit_session' : 'exit_session';
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(c: Context<AppEnv>, user: UserRow): Promise<void> {
  const deps = c.get('deps');
  const token = randomBytes(32).toString('base64url');
  const ttlMs = deps.env.SESSION_TTL_HOURS * 3600_000;
  const expires = new Date(Date.now() + ttlMs);
  await deps.db.query(
    `INSERT INTO sessions (token_hash, user_id, otp_verified_at, expires_at) VALUES ($1, $2, now(), $3)`,
    [hashToken(token), user.id, expires.toISOString()],
  );
  setCookie(c, cookieName(deps), token, {
    httpOnly: true,
    secure: cookieSecure(deps.env),
    sameSite: 'Strict',
    path: '/',
    maxAge: Math.floor(ttlMs / 1000),
  });
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const deps = c.get('deps');
  const s = c.get('session');
  if (s) await deps.db.query(`DELETE FROM sessions WHERE token_hash = $1`, [s.tokenHash]);
  deleteCookie(c, cookieName(deps), { path: '/', secure: cookieSecure(deps.env) });
}

/** Loads the session (if any) for every request. */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const deps = c.get('deps');
  const token = getCookie(c, cookieName(deps));
  c.set('session', null);
  if (token && token.length < 200) {
    const tokenHash = hashToken(token);
    const rows = await deps.db.query<UserRow & { otp_verified_at: string | Date; expires_at: string | Date }>(
      `SELECT u.*, s.otp_verified_at, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [tokenHash],
    );
    const row = rows[0];
    if (row) {
      const { otp_verified_at, expires_at, ...user } = row;
      c.set('session', {
        tokenHash,
        user: user as UserRow,
        otpVerifiedAt: new Date(otp_verified_at),
        expiresAt: new Date(expires_at),
      });
    }
  }
  await next();
};

export function requireSession(c: Context<AppEnv>): SessionInfo {
  const s = c.get('session');
  if (!s) throw unauthorized();
  return s;
}

export function requireAccount(c: Context<AppEnv>): SessionInfo & { user: UserRow & { account: string } } {
  const s = requireSession(c);
  if (!s.user.account) throw forbidden('Create your wallet first.');
  return s as SessionInfo & { user: UserRow & { account: string } };
}

/** Step-up check: sensitive actions need an OTP verified in the last `maxAgeSec` seconds. */
export function requireRecentOtp(s: SessionInfo, maxAgeSec = 600): void {
  if (Date.now() - s.otpVerifiedAt.getTime() > maxAgeSec * 1000) {
    throw unauthorized('For your safety, verify your phone number again to continue.');
  }
}

/**
 * CSRF defence for cookie-authenticated writes: SameSite=Strict cookies, a custom header that
 * cross-site forms cannot send, and an Origin allow-list when the browser sends one.
 */
export function csrfGuard(allowedOrigins: string[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
      if (c.req.header('x-exit-client') !== 'web') throw forbidden('Request blocked (missing client header).');
      const origin = c.req.header('origin');
      if (origin && !allowedOrigins.includes(origin)) throw forbidden('Request blocked (unexpected origin).');
    }
    await next();
  };
}
