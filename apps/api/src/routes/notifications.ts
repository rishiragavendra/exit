import { Hono } from 'hono';
import type { AppEnv } from '../context';
import { requireSession } from '../middleware/session';
import { readActivity, syncNotifications } from '../services/chain-events';

export const notificationRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const s = requireSession(c);
    const deps = c.get('deps');
    let syncError: string | null = null;
    try {
      await syncNotifications(deps, s.user);
    } catch (e) {
      syncError = 'Could not read the latest network events. Showing saved notifications.';
      deps.log.warn('notifications.sync_failed', { err: String(e).slice(0, 500) });
      if (deps.env.NODE_ENV === 'test') console.error('notifications.sync_failed', e);
    }
    const rows = await deps.db.query<{
      id: string;
      kind: string;
      title: string;
      body: string;
      tx_hash: string | null;
      read_at: string | null;
      created_at: string;
    }>(`SELECT id, kind, title, body, tx_hash, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [
      s.user.id,
    ]);
    return c.json({
      notifications: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        txHash: r.tx_hash,
        read: !!r.read_at,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      unread: rows.filter((r) => !r.read_at).length,
      syncError,
    });
  })
  .post('/read-all', async (c) => {
    const s = requireSession(c);
    await c.get('deps').db.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [s.user.id]);
    return c.json({ ok: true });
  });

export const activityRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const s = requireSession(c);
  const items = await readActivity(c.get('deps'), s.user);
  return c.json({ items });
});
