#!/usr/bin/env node
// Smoke-tests the Vercel Build Output locally: serves .vercel/output/static and routes /api/* into the
// bundled function exactly like config.json does (/api/<p> -> /api?__path=<p>), then calls the API.
// Requires a running local chain (run.bat). The function talks to a real Postgres wire-protocol
// server (PGlite socket server) through DATABASE_URL, the same code path as Neon on Vercel.
import http from 'node:http';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { root, log, fail } from './lib/common.mjs';
import { ANVIL_KEYS } from './lib/local-keys.mjs';

const out = join(root, '.vercel', 'output');
const port = 3999;
const pgPort = 55432;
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
  const otp = await fetch(`${base}/api/auth/otp/request`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-exit-client': 'web', origin: base }, body: JSON.stringify({ phone: '9000077777' }) });
  const oj = await otp.json();
  check('POST /api/auth/otp/request', otp.status === 200 && /^\d{6}$/.test(oj.testCode ?? ''), `status ${otp.status}`);
  const v = await fetch(`${base}/api/auth/otp/verify`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-exit-client': 'web', origin: base }, body: JSON.stringify({ challengeId: oj.challengeId, code: oj.testCode }) });
  const cookie = v.headers.get('set-cookie') ?? '';
  check('POST /api/auth/otp/verify sets session cookie', v.status === 200 && /exit_session=/.test(cookie), cookie.split(';').slice(1, 4).join(';'));
  const me = await fetch(`${base}/api/auth/me?x=1`, { headers: { cookie: cookie.split(';')[0] } }).then((r) => r.json());
  check('GET /api/auth/me with query string', me.user?.phone === '+919000077777');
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
  await pgServer.stop().catch(() => {});
}
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
if (results.some((r) => !r.ok)) {
  fail('Vercel output verification failed');
  process.exit(1);
}
log('Vercel output verified locally (function + static routing).');
process.exit(0);
