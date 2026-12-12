/**
 * Ordered, idempotent migrations. The SQL is kept here (rather than loose .sql files) so the bundled
 * serverless function and the local server run exactly the same statements. A copy for reading lives
 * in db/schema.sql.
 */
export const MIGRATIONS: { id: string; statements: string[] }[] = [
  {
    id: '001_init',
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        phone TEXT NOT NULL UNIQUE,
        display_name TEXT,
        account TEXT UNIQUE,
        app_credential_id TEXT,
        app_key_x TEXT,
        app_key_y TEXT,
        pending_credential_id TEXT,
        pending_key_x TEXT,
        pending_key_y TEXT,
        created_block BIGINT,
        events_synced_block BIGINT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        otp_verified_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)`,
      `CREATE TABLE IF NOT EXISTS otp_challenges (
        id TEXT PRIMARY KEY,
        phone TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at TIMESTAMPTZ NOT NULL,
        consumed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX IF NOT EXISTS otp_phone_idx ON otp_challenges(phone, created_at)`,
      `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ref TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        tx_hash TEXT,
        read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (user_id, ref)
      )`,
      `CREATE TABLE IF NOT EXISTS payment_intents (
        intent_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_op_hash TEXT,
        tx_hash TEXT,
        status TEXT NOT NULL,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE IF NOT EXISTS rate_limits (
        key TEXT PRIMARY KEY,
        window_start BIGINT NOT NULL,
        count INTEGER NOT NULL
      )`,
    ],
  },
  {
    // Public RPCs cap eth_getLogs ranges (Base Sepolia: 200 blocks), so chain history is indexed once,
    // incrementally, into chain_logs; activity and notifications read from the database.
    id: '002_chain_index',
    statements: [
      `CREATE TABLE IF NOT EXISTS chain_logs (
        tx_hash TEXT NOT NULL,
        log_index INTEGER NOT NULL,
        block_number BIGINT NOT NULL,
        address TEXT NOT NULL,
        event TEXT NOT NULL,
        from_addr TEXT,
        to_addr TEXT,
        args TEXT NOT NULL,
        PRIMARY KEY (tx_hash, log_index)
      )`,
      `CREATE INDEX IF NOT EXISTS chain_logs_address_idx ON chain_logs(address, block_number)`,
      `CREATE INDEX IF NOT EXISTS chain_logs_from_idx ON chain_logs(from_addr, block_number)`,
      `CREATE INDEX IF NOT EXISTS chain_logs_to_idx ON chain_logs(to_addr, block_number)`,
      `CREATE TABLE IF NOT EXISTS indexer_state (
        name TEXT PRIMARY KEY,
        block BIGINT NOT NULL
      )`,
    ],
  },
];
