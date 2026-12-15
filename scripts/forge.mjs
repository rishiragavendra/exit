#!/usr/bin/env node
// Runs Foundry's forge inside contracts/ (finds forge in .tools/foundry, ~/.foundry/bin or PATH).
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fail, findFoundryBin, root } from './lib/common.mjs';

const forge = findFoundryBin('forge');
if (!forge) {
  fail('forge not found. Run windows\\setup.bat (downloads Foundry) or install from https://getfoundry.sh');
  process.exit(1);
}
const r = spawnSync(forge, process.argv.slice(2), { cwd: join(root, 'contracts'), stdio: 'inherit' });
process.exit(r.status ?? 1);
