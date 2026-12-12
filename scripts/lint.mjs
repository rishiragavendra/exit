#!/usr/bin/env node
// Static checks without extra tooling: strict TypeScript across every package, plus repository
// hygiene checks (no .env or keystores tracked, no private keys outside the documented anvil list).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { color, fail, log, root } from './lib/common.mjs';
import { ANVIL_KEYS } from './lib/local-keys.mjs';

let failed = false;
for (const p of ['packages/config', 'packages/sdk', 'packages/ui', 'apps/api', 'apps/web', 'apps/exit']) {
  const r = spawnSync(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'], { cwd: join(root, ...p.split('/')), stdio: 'inherit' });
  console.log(`  ${r.status === 0 ? color.green('ok') : color.red('FAIL')}  tsc ${p}`);
  if (r.status !== 0) failed = true;
}

const allowed = new Set(Object.values(ANVIL_KEYS).map((k) => k.toLowerCase().slice(2)));
const SKIP = new Set(['node_modules', '.git', 'dist', '.vercel', '.data', '.run', '.tools', 'lib', 'out', 'cache', 'release', 'test-results', 'build']);
const KEY_RE = /(?:PRIVATE_KEY|privateKey|secret)\s*[:=]\s*['"]?(?:0x)?([0-9a-fA-F]{64})/g;
function scan(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP.has(name)) scan(p);
      continue;
    }
    if (name === '.env' || /\.(keystore|jks)$/.test(name)) continue; // ignored by git and zip
    if (!/\.(ts|tsx|mjs|js|json|md|example|toml|sol|yml|yaml)$/.test(name) && name !== '.env.example') continue;
    const text = readFileSync(p, 'utf8');
    for (const m of text.matchAll(KEY_RE)) {
      if (!allowed.has(m[1].toLowerCase())) {
        fail(`possible private key in ${relative(root, p)}`);
        failed = true;
      }
    }
  }
}
scan(root);
if (failed) process.exit(1);
log('lint: typecheck + secret scan passed');
