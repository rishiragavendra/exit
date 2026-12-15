import { randomUUID } from 'node:crypto';
import type { Deps } from '../context';

/** Security events kept in the database (auth_events). Shown to the user in Settings → Security activity. */
export type AuthEventKind =
  | 'email_code_sent'
  | 'email_code_failed'
  | 'email_verified'
  | 'signup'
  | 'login'
  | 'phone_code_sent'
  | 'phone_linked'
  | 'account_merged'
  | 'logout'
  | 'session_revoked'
  | 'sessions_revoked_others'
  | 'wallet_created'
  | 'recovery_requested';

export interface AuthEvent {
  kind: AuthEventKind;
  userId?: string | null;
  email?: string | null;
  phone?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: string | null;
}

/** Never throws: an audit write must not break sign-in. */
export async function logAuthEvent(deps: Deps, e: AuthEvent): Promise<void> {
  try {
    await deps.db.query(
      `INSERT INTO auth_events (id, user_id, email, phone, kind, ip, user_agent, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [randomUUID(), e.userId ?? null, e.email ?? null, e.phone ?? null, e.kind, e.ip ?? null, e.userAgent?.slice(0, 300) ?? null, e.detail?.slice(0, 300) ?? null],
    );
  } catch (err) {
    deps.log.warn('audit.write_failed', { kind: e.kind, err: String(err).slice(0, 200) });
  }
}
