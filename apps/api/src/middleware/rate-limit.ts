import type { Db } from '../db/client';
import { tooMany } from '../errors';

/**
 * Fixed-window limiter stored in the database, so it also holds across serverless instances.
 * Throws a 429 ApiError when `limit` is exceeded inside the current window.
 */
export async function rateLimit(db: Db, key: string, limit: number, windowSec: number, message?: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const win = now - (now % windowSec);
  const rows = await db.query<{ count: number }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, $2, 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = $2 THEN rate_limits.count + 1 ELSE 1 END,
       window_start = $2
     RETURNING count`,
    [key, win],
  );
  if ((rows[0]?.count ?? 0) > limit) throw tooMany(message);
}
