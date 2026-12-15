import type { Env } from './env';
import type { Db } from './db/client';
import type { ChainCtx } from './services/chain';
import type { Logger } from './log';

export interface Deps {
  env: Env;
  db: Db;
  chain: ChainCtx;
  log: Logger;
}

export interface UserRow {
  id: string;
  /** Test-mode payment identity (not SMS-verified yet). Null until the user adds it after email sign-in. */
  phone: string | null;
  email: string | null;
  email_verified_at: string | Date | null;
  phone_linked_at: string | Date | null;
  display_name: string | null;
  account: string | null;
  app_credential_id: string | null;
  app_key_x: string | null;
  app_key_y: string | null;
  pending_credential_id: string | null;
  pending_key_x: string | null;
  pending_key_y: string | null;
  created_block: string | number | null;
  events_synced_block: string | number | null;
}

export interface SessionInfo {
  tokenHash: string;
  /** Public, non-secret id of this session (prefix of the token hash), used to list and revoke it. */
  id: string;
  user: UserRow;
  otpVerifiedAt: Date;
  expiresAt: Date;
}

export type AppEnv = {
  Variables: {
    deps: Deps;
    requestId: string;
    session: SessionInfo | null;
  };
};
