#!/usr/bin/env node
// windows\test.bat: contract tests (Foundry), SDK unit tests, API integration tests (each starts its own
// anvil), typechecks, and optionally the browser end-to-end test (needs windows\run.bat running: --e2e).
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { color, fail, findFoundryBin, log, root } from './lib/common.mjs';
import { ensureDeps, ensureEnv } from './setup.mjs';

await ensureEnv();
if (!ensureDeps()) process.exit(1);
const node = process.execPath;
const bin = (p) => join(root, ...p.split('/'));
const steps = [
  ['Contracts (Foundry: unit, fuzz, invariant)', findFoundryBin('forge'), ['test'], join(root, 'contracts')],
  ['SDK unit tests', node, [bin('packages/sdk/node_modules/vitest/vitest.mjs'), 'run'], join(root, 'packages', 'sdk')],
  ['API integration tests (real local chain)', node, [bin('apps/api/node_modules/vitest/vitest.mjs'), 'run'], join(root, 'apps', 'api')],
  ...['packages/config', 'packages/sdk', 'packages/ui', 'apps/api', 'apps/web', 'apps/exit'].map((p) => [`Typecheck ${p}`, node, [bin('node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], join(root, ...p.split('/'))]),
];
if (process.argv.includes('--e2e')) {
  steps.push(['Browser E2E: KILL THE APP (needs windows\\run.bat)', node, [bin('node_modules/@playwright/test/cli.js'), 'test', '-c', 'tests/playwright.config.ts'], root]);
}
const results = [];
for (const [name, cmd, args, cwd] of steps) {
  log(color.bold(name));
  if (!cmd) {
    results.push([name, 'SKIPPED (tool missing)']);
    continue;
  }
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  results.push([name, r.status === 0 ? 'PASS' : 'FAIL']);
}
console.log('');
for (const [name, res] of results) console.log(`  ${res === 'PASS' ? color.green('PASS') : res === 'FAIL' ? color.red('FAIL') : color.yellow(res)}  ${name}`);
if (results.some(([, r]) => r === 'FAIL')) {
  fail('some checks failed');
  process.exit(1);
}
