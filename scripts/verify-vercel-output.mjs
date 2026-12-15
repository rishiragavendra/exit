#!/usr/bin/env node
// Smoke-tests the Vercel Build Output locally: serves .vercel/output/static and routes /api/* into the
// bundled function exactly like config.json does (/api/<p> -> /api?__path=<p>), then calls the API.
// Requires a running local chain (windows\run.bat). The function talks to a real Postgres wire-protocol
// server (PGlite socket server) through DATABASE_URL, the same code path as Neon on Vercel.
import http from 'node:http';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { root, log, fail } from './lib/common.mjs';
import { ANVIL_KEYS } from './lib/local-keys.mjs';

const out = join(root, '.vercel', 'output');
const port = 3999;
const pgPort = 55432;
// A throwaway SMTP inbox, so the bundled function sends a real email code (production mode never shows codes).
const { SMTPServer } = createRequire(join(root, 'apps', 'api', 'package.json'))('smtp-server');
const inbox = [];
const smtp = new SMTPServer({
  secure: false,
  logger: false,
  onAuth: (_a, _s, cb) => cb(null, { user: 'verify' }),
  onData(stream, _s, cb) {
    let raw = '';
    stream.on('data', (d) => (raw += d));
    stream.on('end', () => {
      inbox.push(raw);
      cb();
    });
  },
});
const smtpPort = 2526;
await new Promise((r) => smtp.listen(smtpPort, '127.0.0.1', r));
const pg = new PGlite();
await pg.waitReady;
const pgServer = new PGLiteSocketServer({ db: pg, port: pgPort, host: '127.0.0.1' });
await pgServer.start();
Object.assign(process.env, {
  NODE_ENV: 'production',
  CHAIN_ID: '31337',
  RPC_URL: 'http://127.0.0.1:8545',
  VERIFIER_PRIVATE_KEY: ANVIL_KEYS.verifier,
  RELAYER_PRIVATE_KEY: ANVIL_KEYS.relayer,
  SESSION_SECRET: 'verify-vercel-output-secret-verify-vercel-output',
  APP_ORIGIN: `http://127.0.0.1:${port}`,
  EXIT_ORIGIN: 'http://exit.localhost:5174',
  DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${pgPort}/postgres?sslmode=disable`,
  DATA_DIR: mkdtempSync(join(tmpdir(), 'exit-vercel-')),
  LOG_LEVEL: 'warn',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(smtpPort),
  SMTP_USER: 'verify@example.test',
  SMTP_PASS: 'verify-password',
  SMTP_TLS_REJECT_UNAUTHORIZED: 'false', // local inbox has a self-signed certificate
});
const { default: handler } = await import(pathToFileURL(join(out, 'functions', 'api.func', 'index.mjs')).href);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    const p = url.pathname.slice(5);
    url.searchParams.set('__path', p);
    req.url = `/api?${url.searchParams.toString()}`;
    return handler(req, res);
  }
  let file = join(out, 'static', decodeURIComponent(url.pathname));
  if (!existsSync(file) || url.pathname === '/') file = join(out, 'static', 'index.html');
  res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(port, '127.0.0.1', r));

const base = `http://127.0.0.1:${port}`;
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok, detail });
try {
  const h = await fetch(`${base}/api/health`).then((r) => r.json());
  check('GET /api/health', h.ok === true, JSON.stringify(h.checks?.chain?.contractsDeployed));
  const c = await fetch(`${base}/api/config`).then((r) => r.json());
  check('GET /api/config', c.chainId === 31337 && !!c.deployment?.factory, c.deployment?.factory);
  const H = { 'content-type': 'application/json', 'x-exit-client': 'web', origin: base };
  const otp = await fetch(`${base}/api/auth/email/request`, { method: 'POST', headers: H, body: JSON.stringify({ email: 'verify.user@example.test' }) });
  const oj = await otp.json();
  check('POST /api/auth/email/request sends an email (no code in response)', otp.status === 200 && oj.delivery === 'smtp' && !oj.devCode, `status ${otp.status} ${oj.error?.message ?? ''}`);
  const mailed = /(\d{6}) is your EXIT verification code/.exec(inbox.at(-1) ?? '')?.[1];
  check('email arrived with a 6-digit code', !!mailed);
  const v = await fetch(`${base}/api/auth/email/verify`, { method: 'POST', headers: H, body: JSON.stringify({ challengeId: oj.challengeId, code: mailed }) });
  const cookie = v.headers.get('set-cookie') ?? '';
  check('POST /api/auth/email/verify sets session cookie', v.status === 200 && /exit_session=/.test(cookie), cookie.split(';').slice(1, 4).join(';'));
  const C = { ...H, cookie: cookie.split(';')[0] };
  const pr = await fetch(`${base}/api/auth/phone/request`, { method: 'POST', headers: C, body: JSON.stringify({ phone: '98877665544' }) }).then((r) => r.json());
  const pv = await fetch(`${base}/api/auth/phone/verify`, { method: 'POST', headers: C, body: JSON.stringify({ challengeId: pr.challengeId, code: pr.testCode }) });
  check('phone (test mode) links any number', pv.status === 200, `status ${pv.status}`);
  const me = await fetch(`${base}/api/auth/me?x=1`, { headers: { cookie: C.cookie } }).then((r) => r.json());
  check('GET /api/auth/me with query string', me.user?.email === 'verify.user@example.test' && me.user?.phone === '+9198877665544', `${me.user?.email} ${me.user?.phone}`);
  const sessions = await fetch(`${base}/api/auth/sessions`, { headers: { cookie: C.cookie } }).then((r) => r.json());
  check('session log lists the session', sessions.sessions?.[0]?.current === true && sessions.sessions[0].status === 'active');
  const html = await fetch(`${base}/safety/drill`).then((r) => r.text());
  check('SPA fallback serves index.html', html.includes('<div id="root">'));
  const nf = await fetch(`${base}/api/nope`);
  check('unknown API route is a JSON 404', nf.status === 404);
  const h2 = await fetch(`${base}/api/health`).then((r) => r.json()).catch(() => null);
  check('database engine is postgres (DATABASE_URL path)', h2?.checks?.database?.engine === 'postgres', h2?.checks?.database?.engine);
} catch (e) {
  check('requests', false, String(e));
} finally {
  server.close();
  smtp.close();
  await pgServer.stop().catch(() => {});
}
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
if (results.some((r) => !r.ok)) {
  fail('Vercel output verification failed');
  process.exit(1);
}
log('Vercel output verified locally (function + static routing).');
process.exit(0);
