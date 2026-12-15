import { createHash, randomBytes } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, Deps, SessionInfo, UserRow } from '../context';
import { cookieSecure } from '../env';
import { ApiError, forbidden, unauthorized } from '../errors';

export function cookieName(deps: Deps): string {
  return cookieSecure(deps.env) ? '__Host-exit_session' : 'exit_session';
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionPublicId(tokenHash: string): string {
  return tokenHash.slice(0, 16);
}

export function requestIp(c: { req: { header(n: string): string | undefined } }): string {
  return c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
}

export function requestUserAgent(c: { req: { header(n: string): string | undefined } }): string {
  return (c.req.header('user-agent') ?? '').slice(0, 300);
}

/** Starts a session after a verified email code. The row records device, IP and method for the session log. */
export async function createSession(c: Context<AppEnv>, user: UserRow, method = 'email_otp'): Promise<string> {
  const deps = c.get('deps');
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const ttlMs = deps.env.SESSION_TTL_HOURS * 3600_000;
  const expires = new Date(Date.now() + ttlMs);
  await deps.db.query(
    `INSERT INTO sessions (token_hash, user_id, otp_verified_at, expires_at, auth_method, ip, user_agent, last_seen_at)
     VALUES ($1, $2, now(), $3, $4, $5, $6, now())`,
    [tokenHash, user.id, expires.toISOString(), method, requestIp(c), requestUserAgent(c)],
  );
  setCookie(c, cookieName(deps), token, {
    httpOnly: true,
    secure: cookieSecure(deps.env),
    sameSite: 'Strict',
    path: '/',
    maxAge: Math.floor(ttlMs / 1000),
  });
  return sessionPublicId(tokenHash);
}

/** Signs this browser out. The row is kept (revoked) so it stays in the user's session history. */
export async function destroySession(c: Context<AppEnv>, reason = 'logout'): Promise<void> {
  const deps = c.get('deps');
  const s = c.get('session');
  if (s) await deps.db.query(`UPDATE sessions SET revoked_at = now(), revoked_reason = $2 WHERE token_hash = $1 AND revoked_at IS NULL`, [s.tokenHash, reason]);
  deleteCookie(c, cookieName(deps), { path: '/', secure: cookieSecure(deps.env) });
}

/** Loads the session (if any) for every request. */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const deps = c.get('deps');
  const token = getCookie(c, cookieName(deps));
  c.set('session', null);
  if (token && token.length < 200) {
    const tokenHash = hashToken(token);
    const rows = await deps.db.query<UserRow & { otp_verified_at: string | Date; expires_at: string | Date; last_seen_at: string | Date | null }>(
      `SELECT u.*, s.otp_verified_at, s.expires_at, s.last_seen_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND s.revoked_at IS NULL`,
      [tokenHash],
    );
    const row = rows[0];
    if (row) {
      const { otp_verified_at, expires_at, last_seen_at, ...user } = row;
      // Session log: refresh "last active" at most every 5 minutes to keep writes low.
      if (!last_seen_at || Date.now() - new Date(last_seen_at).getTime() > 300_000) {
        await deps.db
          .query(`UPDATE sessions SET last_seen_at = now(), ip = $2 WHERE token_hash = $1`, [tokenHash, requestIp(c)])
          .catch(() => undefined);
      }
      c.set('session', {
        tokenHash,
        id: sessionPublicId(tokenHash),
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

export function requirePhone(c: Context<AppEnv>): SessionInfo & { user: UserRow & { phone: string } } {
  const s = requireSession(c);
  if (!s.user.phone) throw forbidden('Add your phone number first.');
  return s as SessionInfo & { user: UserRow & { phone: string } };
}

/** Step-up check: sensitive actions need an OTP verified in the last `maxAgeSec` seconds. */
export function requireRecentOtp(s: SessionInfo, maxAgeSec = 600): void {
  if (Date.now() - s.otpVerifiedAt.getTime() > maxAgeSec * 1000) {
    throw new ApiError(401, 'reauth_required', 'For your safety, sign in again with your email code to continue.');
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
