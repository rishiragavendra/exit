#!/usr/bin/env node
// windows\doctor.bat: checks prerequisites and configuration, and explains how to fix what is missing.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { color, findFoundryBin, readEnvFile, root, rpcOk, which } from './lib/common.mjs';

const rows = [];
const add = (name, ok, detail, fix) => rows.push({ name, ok, detail, fix });
const version = (cmd, args = ['--version']) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' });
  return r.status === 0 ? (r.stdout || r.stderr).split(/\r?\n/)[0].trim() : null;
};

const [maj, min] = process.versions.node.split('.').map(Number);
add('Node.js', maj > 20 || (maj === 20 && min >= 19), process.versions.node, 'Install Node.js 22 LTS from https://nodejs.org');
add('pnpm', true, which('pnpm') ? version('pnpm') : 'not installed (run scripts use npx pnpm@10 automatically)', '');
add('Git', !!which('git'), version('git') ?? 'missing', 'Optional. Install from https://git-scm.com');
const anvil = findFoundryBin('anvil');
add('Foundry anvil', !!anvil, anvil ?? 'missing', 'Run windows\\setup.bat (downloads the official release into .tools/foundry)');
const forge = findFoundryBin('forge');
add('Foundry forge (contract tests)', !!forge, forge ?? 'missing', 'Optional for running contract tests: install Foundry');
add('Dependencies', existsSync(join(root, 'node_modules', '.pnpm')), existsSync(join(root, 'node_modules')) ? 'installed' : 'missing', 'Run windows\\setup.bat');

const env = readEnvFile();
add('.env file', existsSync(join(root, '.env')), existsSync(join(root, '.env')) ? 'present' : 'missing', 'Run windows\\setup.bat');
for (const k of ['CHAIN_ID', 'RPC_URL', 'APP_ORIGIN', 'EXIT_ORIGIN', 'SESSION_SECRET', 'VERIFIER_PRIVATE_KEY', 'RELAYER_PRIVATE_KEY']) {
  add(`env ${k}`, !!env[k], env[k] ? (/KEY|SECRET/.test(k) ? 'set (hidden)' : env[k]) : 'missing', 'Run windows\\setup.bat or edit .env');
}
if (env.APP_ORIGIN && env.EXIT_ORIGIN) {
  const a = new URL(env.APP_ORIGIN).hostname;
  const e = new URL(env.EXIT_ORIGIN).hostname;
  add('Independent passkey origins', a !== e, `${a} vs ${e}`, 'APP_ORIGIN and EXIT_ORIGIN must use different host names');
}

// Java / Android (only for windows\build-apk.bat)
const javaHome = process.env.JAVA_HOME;
const studioJbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
add('Java (APK builds)', !!(javaHome || which('java') || existsSync(studioJbr)), javaHome ?? (existsSync(studioJbr) ? studioJbr : which('java') ?? 'missing'), 'Install Android Studio (bundled JDK) or JDK 17');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const hasSdk = existsSync(join(sdk, 'platforms'));
add('Android SDK (APK builds)', hasSdk, hasSdk ? `${sdk} (${readdirSync(join(sdk, 'build-tools')).join(', ')})` : 'missing', 'Install Android Studio and the SDK');

// Network
const rpc = env.RPC_URL || 'http://127.0.0.1:8545';
let rpcState = 'not reachable (start windows\\run.bat for the local chain)';
try {
  if (await rpcOk(rpc)) rpcState = 'reachable';
} catch {
  // keep message
}
add('Chain RPC', rpcState === 'reachable', `${rpc} ${rpcState}`, '');
try {
  const r = await fetch(`http://127.0.0.1:${env.PORT || 8787}/api/health`);
  const j = await r.json();
  add('API health', j.ok, j.ok ? 'healthy' : JSON.stringify(j.checks).slice(0, 160), 'See .run/api.log');
} catch {
  add('API health', true, 'not running (start windows\\run.bat)', '');
}

console.log('');
console.log(color.bold('  EXIT. doctor'));
console.log('');
for (const r of rows) {
  console.log(`  ${r.ok ? color.green('OK ') : color.red('!! ')} ${r.name.padEnd(30)} ${color.dim(String(r.detail))}`);
  if (!r.ok && r.fix) console.log(`      ${color.yellow('fix:')} ${r.fix}`);
}
console.log('');
