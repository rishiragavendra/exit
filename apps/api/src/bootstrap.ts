import { loadEnv, type Env } from './env';
import { openDb } from './db/client';
import { makeChainCtx } from './services/chain';
import { makeLogger } from './log';
import { createApp } from './app';
import type { Deps } from './context';

export async function bootstrap(source: Record<string, string | undefined> = process.env) {
  const env: Env = loadEnv(source);
  const log = makeLogger(env.LOG_LEVEL);
  const db = await openDb({ databaseUrl: env.DATABASE_URL || undefined, dataDir: env.DATA_DIR });
  const chain = makeChainCtx(env);
  const deps: Deps = { env, db, chain, log };
  return { deps, app: createApp(deps) };
}
