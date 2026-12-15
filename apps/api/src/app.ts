import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv, Deps } from './context';
import { ApiError } from './errors';
import { csrfGuard, loadSession } from './middleware/session';
import { authRoutes } from './routes/auth';
import { walletRoutes } from './routes/wallet';
import { claimRoutes } from './routes/claims';
import { recoveryRoutes } from './routes/recovery';
import { sponsorRoutes } from './routes/sponsor';
import { activityRoutes, notificationRoutes } from './routes/notifications';
import { systemRoutes } from './routes/system';

/** Builds the API. All routes live under /api so the web app can call it same-origin. */
export function createApp(deps: Deps) {
  const allowedOrigins = [deps.env.APP_ORIGIN, ...deps.env.EXTRA_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)];
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    const requestId = c.req.header('x-request-id')?.slice(0, 64) || randomUUID();
    c.set('deps', deps);
    c.set('requestId', requestId);
    const started = Date.now();
    await next();
    c.header('x-request-id', requestId);
    // Public, identical-for-everyone config: let Vercel's edge (e.g. Mumbai) serve it instead of the US
    // function. A new deployment starts with a fresh cache. Everything else stays uncached.
    const cacheable = c.req.method === 'GET' && c.req.path === '/api/config' && c.res.status === 200;
    c.header('cache-control', cacheable ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400' : 'no-store');
    deps.log.info('http', { id: requestId, m: c.req.method, p: c.req.path, s: c.res.status, ms: Date.now() - started });
  });
  app.use('*', secureHeaders({ crossOriginResourcePolicy: 'same-origin', referrerPolicy: 'no-referrer' }));
  app.use('*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: { code: 'too_large', message: 'Request too large.' } }, 413) }));
  app.use('/api/*', csrfGuard(allowedOrigins));
  app.use('/api/*', loadSession);

  app.route('/api', systemRoutes);
  app.route('/api/auth', authRoutes);
  app.route('/api/wallet', walletRoutes);
  app.route('/api/claims', claimRoutes);
  app.route('/api/recovery', recoveryRoutes);
  app.route('/api/sponsor', sponsorRoutes);
  app.route('/api/notifications', notificationRoutes);
  app.route('/api/activity', activityRoutes);

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
  app.onError((err, c) => {
    const requestId = c.get('requestId');
    if (err instanceof ApiError) {
      if (err.status >= 500) deps.log.warn('api.error', { id: requestId, code: err.code, msg: err.message, detail: String(err.detail ?? '') });
      return c.json({ error: { code: err.code, message: err.message, details: err.status === 400 ? err.detail : undefined }, requestId }, err.status);
    }
    if (err instanceof HTTPException) return c.json({ error: { code: 'http', message: err.message }, requestId }, err.status);
    deps.log.error('api.unhandled', { id: requestId, err: String(err), stack: (err as Error).stack?.split('\n').slice(0, 4).join(' | ') });
    return c.json({ error: { code: 'internal', message: 'Something went wrong on our side. Nothing was signed or sent.' }, requestId }, 500);
  });
  return app;
}
