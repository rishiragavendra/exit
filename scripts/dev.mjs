#!/usr/bin/env node
// windows\run.bat -> starts the whole local stack:
//   anvil (local test chain, state persisted in .data/anvil)  :8545
//   contracts (deployed once, addresses in packages/config)
//   API (Hono + embedded PGlite)                              :8787
//   main app (Vite)          http://app.localhost:5173
//   Exit Portal (Vite)       http://exit.localhost:5174   <- separate origin and passkey RP
// Process ids are written to .run/pids.json so windows\stop.bat stops only these processes.
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { color, fail, log, portFree, rpcOk, root, runDir, waitFor, warn, isWin } from './lib/common.mjs';
import { ensureAnvil, ensureDeps, ensureEnv } from './setup.mjs';

const children = [];
const pidsFile = join(runDir(), 'pids.json');

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function startProc(name, cmd, args, opts = {}) {
  const logFile = createWriteStream(join(runDir(), `${name}.log`), { flags: 'a' });
  const child = spawn(cmd, args, { cwd: opts.cwd ?? root, env: { ...process.env, ...(opts.env ?? {}) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const tag = color.dim(`[${name}]`.padEnd(8));
  const pipe = (stream) =>
    stream.on('data', (d) => {
      logFile.write(d);
      if (opts.quiet) return;
      for (const line of String(d).split(/\r?\n/)) if (line.trim()) process.stdout.write(`${tag} ${line}\n`);
    });
  pipe(child.stdout);
  pipe(child.stderr);
  child.on('exit', (code) => {
    if (!shuttingDown) warn(`${name} exited (code ${code}). See .run/${name}.log`);
  });
  children.push({ name, child });
  return child;
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('stopping EXIT services...');
  for (const { child } of children.reverse()) {
    try {
      if (isWin && child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGTERM');
    } catch {
      // already gone
    }
  }
  try {
    writeFileSync(pidsFile, '{}');
  } catch {
    // ignore
  }
  setTimeout(() => process.exit(code), 600);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function main() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 20 || (major === 20 && minor < 19)) {
    fail(`Node.js ${process.versions.node} is too old. Install Node.js 20.19+ or 22 LTS from https://nodejs.org`);
    process.exit(1);
  }
  if (existsSync(pidsFile)) {
    const prev = JSON.parse(readFileSync(pidsFile, 'utf8') || '{}');
    const running = Object.entries(prev).filter(([, pid]) => alive(pid));
    if (running.length) {
      fail(`EXIT is already running (${running.map(([n]) => n).join(', ')}). Run windows\\stop.bat first.`);
      process.exit(1);
    }
  }
  const env = await ensureEnv();
  if (!ensureDeps()) process.exit(1);

  const ports = { anvil: 8545, api: Number(env.PORT || 8787), web: 5173, exit: 5174 };
  for (const [name, port] of Object.entries(ports)) {
    if (!(await portFree(port))) {
      fail(`Port ${port} (${name}) is already in use by another program. Close it or run windows\\stop.bat, then try again.`);
      process.exit(1);
    }
  }

  const anvil = await ensureAnvil();
  if (!anvil) {
    fail('anvil (Foundry) is required for the local test chain. Run windows\\setup.bat or install Foundry from https://getfoundry.sh');
    process.exit(1);
  }
  mkdirSync(join(root, '.data', 'anvil'), { recursive: true });
  log('starting local test chain (anvil)...');
  startProc('anvil', anvil, ['--host', '127.0.0.1', '--port', String(ports.anvil), '--state', join(root, '.data', 'anvil', 'state.json'), '--state-interval', '5', '--silent'], { quiet: true });
  await waitFor(() => rpcOk(`http://127.0.0.1:${ports.anvil}`), { label: 'anvil' });

  log('checking contracts...');
  await new Promise((resolve, reject) => {
    const d = spawn(process.execPath, [join(root, 'scripts', 'deploy-contracts.mjs'), '--network', 'local'], { cwd: root, stdio: 'inherit' });
    d.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('contract deployment failed'))));
  });

  const tsx = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  log('starting API...');
  startProc('api', process.execPath, [tsx, join(root, 'apps', 'api', 'src', 'index.ts')], { env: { NODE_ENV: 'development' } });
  await waitFor(async () => (await fetch(`http://127.0.0.1:${ports.api}/api/health`)).status < 600, { label: 'API', timeoutMs: 90_000 });

  const vite = (app) => join(root, 'apps', app, 'node_modules', 'vite', 'bin', 'vite.js');
  log('starting main app and Exit Portal...');
  startProc('web', process.execPath, [vite('web')], { cwd: join(root, 'apps', 'web') });
  startProc('exit', process.execPath, [vite('exit')], { cwd: join(root, 'apps', 'exit') });
  await waitFor(async () => (await fetch(`http://127.0.0.1:${ports.web}/`)).ok, { label: 'main app' });
  await waitFor(async () => (await fetch(`http://127.0.0.1:${ports.exit}/`)).ok, { label: 'Exit Portal' });

  const pids = Object.fromEntries(children.map(({ name, child }) => [name, child.pid]));
  pids.runner = process.pid;
  writeFileSync(pidsFile, JSON.stringify(pids, null, 2));

  const health = await fetch(`http://127.0.0.1:${ports.api}/api/health`).then((r) => r.json()).catch(() => null);
  console.log('');
  console.log(color.bold('  EXIT. is running (local test chain, synthetic data)'));
  console.log('');
  console.log(`  Main app      ${color.green('http://app.localhost:5173')}`);
  console.log(`  Exit Portal   ${color.green('http://exit.localhost:5174')}   (independent backup site)`);
  console.log(`  API health    http://127.0.0.1:${ports.api}/api/health  -> ${health?.ok ? color.green('healthy') : color.red('check .run/api.log')}`);
  console.log(`  Chain RPC     http://127.0.0.1:${ports.anvil}  (chain 31337)`);
  console.log('');
  console.log(color.dim('  Use Chrome or Edge. Sign in with any email (code shown on screen unless SMTP_* is set in .env); any phone number works (test mode).'));
  console.log(color.dim('  KILL THE APP demo: run windows\\kill-demo.bat (stops only the main app + API).'));
  console.log(color.dim('  Press Ctrl+C here or run windows\\stop.bat to stop everything.'));
  console.log('');
}

main().catch((e) => {
  fail(e.message);
  shutdown(1);
});
