#!/usr/bin/env node
// windows\build-web.bat: typechecks and builds the main PWA and the Exit Portal as two independent static
// bundles (apps/web/dist and apps/exit/dist), then the Vercel outputs.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fail, log, root } from './lib/common.mjs';
import { ensureDeps, ensureEnv } from './setup.mjs';

await ensureEnv();
if (!ensureDeps()) process.exit(1);
for (const target of ['web', 'exit']) {
  const r = spawnSync(process.execPath, [join(root, 'scripts', 'build-vercel.mjs'), target], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    fail(`build failed for ${target}`);
    process.exit(1);
  }
}
log('builds ready: apps/web/dist, apps/exit/dist, .vercel/output, apps/exit/.vercel/output');
