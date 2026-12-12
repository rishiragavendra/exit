import type { Context } from 'hono';
import type { z } from 'zod';
import { badRequest } from '../errors';

/** Parses a JSON body with a zod schema; rejects non-JSON and unknown shapes with a 400. */
export async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const ct = c.req.header('content-type') ?? '';
  if (!ct.includes('application/json')) throw badRequest('Expected a JSON request.');
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest('The request body is not valid JSON.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw badRequest(
      'Some details are missing or invalid.',
      parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return parsed.data;
}
