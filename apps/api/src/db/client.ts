import { MIGRATIONS } from './migrations';

export interface Db {
  kind: 'pglite' | 'postgres';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

/**
 * One database engine per deployment:
 *  - DATABASE_URL set  -> any PostgreSQL (Neon via the Vercel integration, Supabase, Render...) with postgres.js
 *  - otherwise         -> embedded PGlite (Postgres in WASM) persisted to dataDir (local, windows\run.bat)
 * Both speak the same SQL, so the schema and queries are identical.
 */
export async function openDb(opts: { databaseUrl?: string; dataDir: string; memory?: boolean }): Promise<Db> {
  let db: Db;
  if (opts.databaseUrl) {
    const { default: postgres } = await import('postgres');
    // Small pool: serverless instances are short-lived. prepare:false keeps it compatible with poolers.
    const sql = postgres(opts.databaseUrl, { max: 3, idle_timeout: 20, connect_timeout: 15, prepare: false, onnotice: () => {} });
    db = {
      kind: 'postgres',
      async query<T>(text: string, params: unknown[] = []) {
        return (await sql.unsafe(text, params as never[])) as unknown as T[];
      },
      async close() {
        await sql.end({ timeout: 5 });
      },
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = opts.memory ? new PGlite() : new PGlite(opts.dataDir);
    await pg.waitReady;
    db = {
      kind: 'pglite',
      async query<T>(text: string, params: unknown[] = []) {
        const res = await pg.query<T>(text, params);
        return res.rows;
      },
      async close() {
        await pg.close();
      },
    };
  }
  await migrate(db);
  return db;
}

export async function migrate(db: Db): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const applied = new Set((await db.query<{ id: string }>(`SELECT id FROM schema_migrations`)).map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    for (const stmt of m.statements) await db.query(stmt);
    await db.query(`INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [m.id]);
  }
}
