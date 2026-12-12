#!/usr/bin/env node
// Produces Vercel Build Output API v3 folders.
//
//   node scripts/build-vercel.mjs web   -> .vercel/output            (main PWA static + /api Node function)
//   node scripts/build-vercel.mjs exit  -> apps/exit/.vercel/output  (Exit Portal static site, separate project/domain)
//
// Vercel runs this as the project's Build Command (see vercel.json and apps/exit/vercel.json).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { fail, log, root } from './lib/common.mjs';

const target = process.argv[2] ?? 'web';

function viteBuild(app) {
  const vite = join(root, 'apps', app, 'node_modules', 'vite', 'bin', 'vite.js');
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  log(`typechecking apps/${app}`);
  let r = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], { cwd: join(root, 'apps', app), stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`typecheck failed for ${app}`);
  log(`building apps/${app}`);
  r = spawnSync(process.execPath, [vite, 'build'], { cwd: join(root, 'apps', app), stdio: 'inherit', env: process.env });
  if (r.status !== 0) throw new Error(`vite build failed for ${app}`);
  return join(root, 'apps', app, 'dist');
}

function inlineScriptHashes(html) {
  const hashes = [];
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    hashes.push(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  }
  return hashes.join(' ');
}

/**
 * coop: the main app uses same-origin-allow-popups so the Exit Portal popup it opens stays reachable.
 * The portal itself must send unsafe-none: a popup with any stricter COOP is moved to its own
 * browsing-context group, which severs window.opener and breaks the postMessage hand-back of the
 * backup key and the drill result.
 */
function securityHeaders(csp, coop = 'same-origin-allow-popups') {
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
    'Strict-Transport-Security': 'max-age=31536000',
    'Cross-Origin-Opener-Policy': coop,
  };
}

async function buildWeb() {
  const dist = viteBuild('web');
  const out = join(root, '.vercel', 'output');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'static'), { recursive: true });
  cpSync(dist, join(out, 'static'), { recursive: true });

  // Digital Asset Links for the Android TWA (only when the signing fingerprint is provided).
  const pkg = process.env.ANDROID_PACKAGE_ID;
  const fp = process.env.ANDROID_CERT_SHA256;
  if (pkg && fp) {
    mkdirSync(join(out, 'static', '.well-known'), { recursive: true });
    writeFileSync(
      join(out, 'static', '.well-known', 'assetlinks.json'),
      JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fp.split(',').map((s) => s.trim()) } }], null, 2),
    );
    log(`wrote /.well-known/assetlinks.json for ${pkg}`);
  }

  // API as one Node.js function.
  const fn = join(out, 'functions', 'api.func');
  mkdirSync(fn, { recursive: true });
  await build({
    entryPoints: [join(root, 'apps', 'api', 'src', 'vercel.ts')],
    outfile: join(fn, 'index.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['@electric-sql/pglite'],
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    legalComments: 'none',
    logLevel: 'warning',
  });
  writeFileSync(join(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 }, null, 2));
  writeFileSync(join(fn, 'package.json'), JSON.stringify({ type: 'module' }));

  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${inlineScriptHashes(html)}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' https:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
  writeFileSync(
    join(out, 'config.json'),
    JSON.stringify(
      {
        version: 3,
        routes: [
          { src: '/(.*)', headers: securityHeaders(csp), continue: true },
          { src: '/sw.js', headers: { 'Cache-Control': 'no-cache' }, continue: true },
          { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
          { src: '/\\.well-known/assetlinks\\.json', headers: { 'Content-Type': 'application/json' }, continue: true },
          { src: '/api/(.*)', dest: '/api?__path=$1' },
          { handle: 'filesystem' },
          { src: '/(.*)', dest: '/index.html' },
        ],
      },
      null,
      2,
    ),
  );
  log(`Vercel output ready: ${out}`);
}

async function buildExit() {
  const dist = viteBuild('exit');
  const out = join(root, 'apps', 'exit', '.vercel', 'output');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'static'), { recursive: true });
  cpSync(dist, join(out, 'static'), { recursive: true });
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${inlineScriptHashes(html)}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' https:",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; ');
  writeFileSync(
    join(out, 'config.json'),
    JSON.stringify(
      {
        version: 3,
        routes: [
          { src: '/(.*)', headers: securityHeaders(csp, 'unsafe-none'), continue: true },
          { handle: 'filesystem' },
          { src: '/(.*)', dest: '/index.html' },
        ],
      },
      null,
      2,
    ),
  );
  log(`Vercel output ready: ${out}`);
}

try {
  if (!existsSync(join(root, 'node_modules'))) throw new Error('run pnpm install first');
  if (target === 'web') await buildWeb();
  else if (target === 'exit') await buildExit();
  else throw new Error(`unknown target ${target} (use web or exit)`);
} catch (e) {
  fail(e.message);
  process.exit(1);
}
