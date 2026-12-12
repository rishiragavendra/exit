import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import net from 'node:net';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const isWin = process.platform === 'win32';
export const PNPM = 'pnpm@10.34.10';
export const FOUNDRY_VERSION = 'v1.10.1';

const c = (n) => (s) => (process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s);
export const color = { green: c(32), red: c(31), yellow: c(33), cyan: c(36), dim: c(2), bold: c(1) };

export function log(msg) {
  console.log(`${color.cyan('[exit]')} ${msg}`);
}
export function warn(msg) {
  console.log(`${color.yellow('[exit] !')} ${msg}`);
}
export function fail(msg) {
  console.error(`${color.red('[exit] x')} ${msg}`);
}

export function which(cmd) {
  const r = spawnSync(isWin ? 'where' : 'which', [cmd], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  return r.stdout.split(/\r?\n/).find(Boolean) ?? null;
}

export function findFoundryBin(name) {
  const exe = isWin ? `${name}.exe` : name;
  const candidates = [join(root, '.tools', 'foundry', exe), join(homedir(), '.foundry', 'bin', exe)];
  for (const p of candidates) if (existsSync(p)) return p;
  return which(name);
}

export function portFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, host);
  });
}

export async function waitFor(fn, { timeoutMs = 60_000, intervalMs = 400, label = 'service' } = {}) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      if (await fn()) return true;
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`${label} did not become ready in ${Math.round(timeoutMs / 1000)}s${lastErr ? ` (${lastErr.message})` : ''}`);
}

export async function rpcOk(url) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }) });
  return r.ok;
}

export function readEnvFile(file = join(root, '.env')) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) continue;
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function writeEnvValues(values, file = join(root, '.env')) {
  let text = existsSync(file) ? readFileSync(file, 'utf8') : readFileSync(join(root, '.env.example'), 'utf8');
  for (const [k, v] of Object.entries(values)) {
    const re = new RegExp(`^${k}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, `${k}=${v}`) : `${text.trimEnd()}\n${k}=${v}\n`;
  }
  writeFileSync(file, text);
}

export function runDir() {
  const d = join(root, '.run');
  mkdirSync(d, { recursive: true });
  return d;
}

export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Runs pnpm through npx so a global pnpm install is not required. */
export function pnpm(args, opts = {}) {
  const npx = isWin ? 'npx.cmd' : 'npx';
  return spawnSync(npx, ['--yes', PNPM, ...args], { cwd: root, stdio: 'inherit', shell: isWin, ...opts });
}
