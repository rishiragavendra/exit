import { z } from 'zod';

const hexKey = z
  .string()
  // Accept a key pasted without its 0x prefix; the format check below still applies in full.
  .transform((v) => (/^[0-9a-fA-F]{64}$/.test(v) ? `0x${v}` : v))
  .pipe(z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'must be a 0x-prefixed 32-byte hex private key'));

/**
 * Values pasted into hosting dashboards often pick up a trailing newline, surrounding spaces or
 * wrapping quotes. Strip those before validating so a correct key is not rejected for invisible
 * characters. Nothing else about the value is changed.
 */
function cleanEnv(source: Record<string, string | undefined>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(source)) {
    if (typeof v !== 'string') {
      out[k] = v;
      continue;
    }
    let s = v.trim();
    if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
      s = s.slice(1, -1).trim();
    }
    out[k] = s;
  }
  return out;
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  CHAIN_ID: z.coerce.number().int().refine((n) => n === 31337 || n === 84532, 'CHAIN_ID must be 31337 (local) or 84532 (Base Sepolia)'),
  RPC_URL: z.string().url(),
  /** Neon/Postgres URL. When absent, an embedded PGlite database is used at DATA_DIR. */
  DATABASE_URL: z.string().optional(),
  DATA_DIR: z.string().default('.data/pglite'),
  VERIFIER_PRIVATE_KEY: hexKey,
  RELAYER_PRIVATE_KEY: hexKey,
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  APP_ORIGIN: z.string().url(),
  EXIT_ORIGIN: z.string().url(),
  /** Extra origins allowed to call the API (comma separated), e.g. a preview deployment. */
  EXTRA_ORIGINS: z.string().default(''),
  DEMO_SENDER: z
    .string()
    .default('true')
    .transform((v) => v === 'true' || v === '1'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /**
   * Email OTP delivery over SMTP (Gmail: smtp.gmail.com, port 465, your Gmail address and a Google
   * "app password"; Brevo / Outlook / any SMTP server also work). All four must be set to send email.
   */
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().default(''),
  /** Google shows app passwords in groups of four ("abcd efgh ijkl mnop"); spaces are removed. */
  SMTP_PASS: z
    .string()
    .default('')
    .transform((v) => v.replace(/\s+/g, '')),
  /** Sender shown to users, e.g. "EXIT Wallet <you@gmail.com>". Defaults to SMTP_USER. */
  EMAIL_FROM: z.string().default(''),
  /**
   * Show the email code on screen instead of sending it. "auto": only when SMTP is not configured and
   * NODE_ENV is not production (local development and tests). Never on a production deployment.
   */
  EMAIL_DEV_CODES: z.enum(['auto', 'true', 'false']).default('auto'),
  /** Keep "true". Only the local throwaway test inboxes (self-signed certificates) set "false". */
  SMTP_TLS_REJECT_UNAUTHORIZED: z.enum(['true', 'false']).default('true'),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(cleanEnv(source));
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid API environment:\n${lines}\nCopy .env.example to .env or run "node scripts/setup.mjs".`);
  }
  if (parsed.data.VERIFIER_PRIVATE_KEY.toLowerCase() === parsed.data.RELAYER_PRIVATE_KEY.toLowerCase()) {
    throw new Error('VERIFIER_PRIVATE_KEY and RELAYER_PRIVATE_KEY must be different keys.');
  }
  return parsed.data;
}

export function smtpConfigured(env: Env): boolean {
  return !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

/** How email codes reach people: real email, on screen (development only), or not at all. */
export function emailDelivery(env: Env): 'smtp' | 'screen' | 'off' {
  if (smtpConfigured(env)) return 'smtp';
  if (env.EMAIL_DEV_CODES === 'true' && env.NODE_ENV !== 'production') return 'screen';
  if (env.EMAIL_DEV_CODES === 'auto' && env.NODE_ENV !== 'production') return 'screen';
  return 'off';
}

export function cookieSecure(env: Env): boolean {
  if (env.COOKIE_SECURE === 'true') return true;
  if (env.COOKIE_SECURE === 'false') return false;
  return env.APP_ORIGIN.startsWith('https://');
}
