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
    res.end(JSON.stringify({ error: { code: 'unavailable', message: 'The API is not configured yet. See DEPLOYMENT_GUIDE.md.' } }));
  }
}
