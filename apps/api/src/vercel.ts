import { getRequestListener } from '@hono/node-server';
import { bootstrap } from './bootstrap';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Vercel Node.js function entry (Build Output API v3). The app is created once per instance and
 * reused across invocations. DATABASE_URL must point at Neon Postgres on Vercel (no persistent disk).
 */
let listener: ReturnType<typeof getRequestListener> | null = null;
let booting: Promise<void> | null = null;

async function init() {
  if (!process.env.DATABASE_URL && process.env.EXIT_ALLOW_PGLITE !== '1') {
    throw new Error('DATABASE_URL is required on Vercel (add the Neon Postgres integration).');
  }
  const { app } = await bootstrap();
  listener = getRequestListener(app.fetch);
}

/** Routes rewrite /api/<path> to /api?__path=<path>; restore the original path for the router. */
function restorePath(req: IncomingMessage) {
  const url = new URL(req.url ?? '/', 'http://local');
  const p = url.searchParams.get('__path');
  if (p !== null) {
    url.searchParams.delete('__path');
    const qs = url.searchParams.toString();
    req.url = `/api/${p.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
  }
}

/**
 * Names of the settings that failed validation, for the operator. The messages come from our own
 * schema (see env.ts) and never include the value itself, so no secret is echoed back.
 */
function configProblems(e: unknown): string[] {
  const text = String(e instanceof Error ? e.message : e);
  if (text.includes('DATABASE_URL is required')) return ['DATABASE_URL: missing (connect the Neon Postgres integration, then redeploy)'];
  if (text.includes('No EXIT contracts are recorded')) {
    return ['contracts: none recorded for this CHAIN_ID. Run "node scripts/deploy-contracts.mjs --network base-sepolia", commit packages/config/src/deployments.json and push'];
  }
  if (text.includes('must be different keys')) return ['VERIFIER_PRIVATE_KEY and RELAYER_PRIVATE_KEY must be different keys'];
  const lines = text.split('\n').filter((l) => l.startsWith('  - ')).map((l) => l.slice(4));
  return lines.length ? lines : ['startup failed: see the runtime logs (api.boot_failed)'];
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (!listener) {
      booting ??= init();
      await booting;
    }
    restorePath(req);
    await listener!(req, res);
  } catch (e) {
    booting = null;
    console.error(JSON.stringify({ lvl: 'error', msg: 'api.boot_failed', err: String(e) }));
    if (!res.headersSent) {
      res.statusCode = 503;
      res.setHeader('content-type', 'application/json');
    }
    res.end(JSON.stringify({ error: { code: 'unavailable', message: 'The API is not configured yet. See DEPLOYMENT_GUIDE.md.', problems: configProblems(e) } }));
  }
}
