#!/usr/bin/env node
// One-time setup: .env with local values, dependencies, Foundry's anvil (local test chain).
// Safe to run repeatedly. Makes no system-wide changes: Foundry is unpacked into ./.tools/foundry
// when it is not already installed.
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { FOUNDRY_VERSION, findFoundryBin, isWin, log, pnpm, readEnvFile, root, sha256File, warn, writeEnvValues, fail } from './lib/common.mjs';
import { ANVIL_KEYS } from './lib/local-keys.mjs';

export async function ensureEnv() {
  const env = readEnvFile();
  const values = {};
  if (!existsSync(join(root, '.env'))) log('creating .env from .env.example');
  if (!env.SESSION_SECRET) values.SESSION_SECRET = randomBytes(48).toString('base64url');
  const local = (env.CHAIN_ID ?? '31337') === '31337';
  if (local) {
    if (!env.VERIFIER_PRIVATE_KEY) values.VERIFIER_PRIVATE_KEY = ANVIL_KEYS.verifier;
    if (!env.RELAYER_PRIVATE_KEY) values.RELAYER_PRIVATE_KEY = ANVIL_KEYS.relayer;
    if (!env.VITE_EXIT_LOCAL_RELAYER_KEY) values.VITE_EXIT_LOCAL_RELAYER_KEY = ANVIL_KEYS.exitRelayer;
  }
  if (Object.keys(values).length || !existsSync(join(root, '.env'))) writeEnvValues(values);
  return readEnvFile();
}

export function ensureDeps() {
  if (existsSync(join(root, 'node_modules', '.pnpm')) && existsSync(join(root, 'apps', 'web', 'node_modules', 'vite'))) return true;
  log('installing dependencies (pnpm, locked versions)...');
  const r = pnpm(['install', '--frozen-lockfile']);
  if (r.status !== 0) {
    fail('dependency install failed. Check your internet connection and run windows\\setup.bat again.');
    return false;
  }
  return true;
}

export async function ensureAnvil({ allowDownload = true } = {}) {
  const found = findFoundryBin('anvil');
  if (found) return found;
  if (!allowDownload) return null;
  if (!isWin && process.platform !== 'linux' && process.platform !== 'darwin') return null;
  const platform = isWin ? 'win32_amd64.zip' : process.platform === 'darwin' ? (process.arch === 'arm64' ? 'darwin_arm64.tar.gz' : 'darwin_amd64.tar.gz') : 'linux_amd64.tar.gz';
  const name = `foundry_${FOUNDRY_VERSION}_${platform}`;
  const base = `https://github.com/foundry-rs/foundry/releases/download/${FOUNDRY_VERSION}`;
  const dir = join(root, '.tools', 'foundry');
  mkdirSync(dir, { recursive: true });
  const archive = join(dir, name);
  log(`Foundry (anvil) not found. Downloading the official ${FOUNDRY_VERSION} release into .tools/foundry ...`);
  const res = await fetch(`${base}/${name}`);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
  const sumRes = await fetch(`${base}/foundry_${FOUNDRY_VERSION}_${platform.replace(/\.(zip|tar\.gz)$/, '')}.sha256`);
  if (sumRes.ok) {
    const expected = (await sumRes.text()).trim().split(/\s+/)[0].toLowerCase();
    const actual = sha256File(archive);
    if (expected !== actual) {
      rmSync(archive, { force: true });
      throw new Error('Foundry download checksum mismatch. Not installing.');
    }
    log('checksum verified');
  } else {
    warn('could not fetch the release checksum; continuing with the downloaded archive');
  }
  const r = isWin
    ? spawnSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force -LiteralPath '${archive}' -DestinationPath '${dir}'`], { stdio: 'inherit' })
    : spawnSync('tar', ['-xzf', archive, '-C', dir], { stdio: 'inherit' });
  rmSync(archive, { force: true });
  if (r.status !== 0) throw new Error('could not unpack Foundry');
  return findFoundryBin('anvil');
}

async function main() {
  await ensureEnv();
  if (!ensureDeps()) process.exit(1);
  try {
    const anvil = await ensureAnvil();
    log(anvil ? `anvil: ${anvil}` : 'anvil not available');
  } catch (e) {
    fail(`Foundry setup failed: ${e.message}`);
    process.exit(1);
  }
  log('setup complete. Start everything with windows\\run.bat');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
