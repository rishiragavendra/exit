#!/usr/bin/env node
// Creates release/EXIT_Complete_Project.zip with the full source, lockfile, docs, test evidence,
// compiled contract artifacts and the pinned Solidity library SOURCES the contracts compile against.
// Excludes dependencies, build output, local data, tools, secrets (.env*, keystores) and caches.
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fail, isWin, log, root } from './lib/common.mjs';

const EXCLUDE_DIRS = new Set(['node_modules', 'dist', '.vercel', '.data', '.run', '.tools', 'test-results', 'playwright-report', 'release', '.git', 'out', 'cache', 'broadcast', '.gradle', '.github-cache']);
const EXCLUDE_FILES = [/^\.env$/, /^\.env\..*\.local$/, /\.keystore$/, /\.jks$/, /^keystore\.properties$/, /\.log$/, /\.apk$/, /\.aab$/];
// Keep LOGS that are test evidence.
const KEEP_LOG_DIR = 'docs/test-logs/';
// Only the Solidity sources needed to compile + test (plus licenses) from the vendored libraries.
const LIB_KEEP = [
  'contracts/lib/account-abstraction/contracts/',
  'contracts/lib/openzeppelin-contracts/contracts/',
  'contracts/lib/solady/src/',
  'contracts/lib/webauthn-sol/src/',
  'contracts/lib/webauthn-sol/lib/FreshCryptoLib/solidity/src/',
  'contracts/lib/webauthn-sol/lib/openzeppelin-contracts/contracts/',
  'contracts/lib/webauthn-sol/lib/forge-std/src/',
  'contracts/lib/webauthn-sol/lib/forge-std/lib/ds-test/src/',
];
const libAllowed = (rel) => LIB_KEEP.some((p) => rel.startsWith(p)) || /^contracts\/lib\/[^/]+(\/lib\/[^/]+)?\/(LICENSE|LICENSE\.md|LICENSE-MIT|COPYING)$/i.test(rel);

const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative(root, p).replace(/\\/g, '/');
    let st;
    try {
      st = statSync(p);
    } catch {
      continue; // broken link
    }
    if (st.isDirectory()) {
      if (EXCLUDE_DIRS.has(name) || rel === 'apps/android-twa/build' || rel === 'tests/screenshots/tmp') continue;
      walk(p);
    } else {
      if (rel.startsWith('contracts/lib/') && !libAllowed(rel)) continue;
      if (EXCLUDE_FILES.some((re) => re.test(name)) && !rel.startsWith(KEEP_LOG_DIR)) continue;
      files.push(rel);
    }
  }
}
walk(root);

const zip = join(root, 'release', 'EXIT_Complete_Project.zip');
rmSync(zip, { force: true });
const listFile = join(root, 'release', 'zip-files.txt');
writeFileSync(listFile, files.join('\n'), 'utf8');

let r;
if (isWin) {
  const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = '${root.replace(/'/g, "''")}'
$zip = [System.IO.Compression.ZipFile]::Open('${zip.replace(/'/g, "''")}', 'Create')
try {
  foreach ($rel in [System.IO.File]::ReadAllLines('${listFile.replace(/'/g, "''")}')) {
    if ([string]::IsNullOrWhiteSpace($rel)) { continue }
    $src = Join-Path $root ($rel -replace '/', '\\')
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $src, ('exit-wallet/' + $rel), 'Optimal')
  }
} finally { $zip.Dispose() }`;
  r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'inherit' });
} else {
  writeFileSync(listFile, files.map((f) => `exit-wallet/${f}`).join('\n'));
  r = spawnSync('zip', ['-q', '-@', zip], { cwd: join(root, '..'), input: files.map((f) => `exit-wallet/${f}`).join('\n'), stdio: ['pipe', 'inherit', 'inherit'] });
}
rmSync(listFile, { force: true });
if (r.status !== 0 || !existsSync(zip)) {
  fail('zip creation failed');
  process.exit(1);
}
log(`release/EXIT_Complete_Project.zip (${files.length} files, ${(statSync(zip).size / 1024 / 1024).toFixed(1)} MB)`);
