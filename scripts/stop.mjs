#!/usr/bin/env node
// windows\stop.bat: stops ONLY the processes windows\run.bat started (recorded in .run/pids.json).
// Before killing, it checks each PID still belongs to node/anvil so a reused PID is never touched.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isWin, log, root, warn } from './lib/common.mjs';

export function imageName(pid) {
  if (!isWin) {
    const r = spawnSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  }
  const r = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
  const line = r.stdout.split(/\r?\n/).find((l) => l.includes(`"${pid}"`));
  return line ? line.split('","')[0].replace(/^"/, '') : null;
}

export function stopPids(names, { quiet = false } = {}) {
  const file = join(root, '.run', 'pids.json');
  if (!existsSync(file)) {
    if (!quiet) log('nothing to stop (no .run/pids.json).');
    return [];
  }
  const pids = JSON.parse(readFileSync(file, 'utf8') || '{}');
  const stopped = [];
  for (const [name, pid] of Object.entries(pids)) {
    if (names && !names.includes(name)) continue;
    const img = imageName(pid);
    if (!img) continue;
    if (!/^(node|anvil)(\.exe)?$/i.test(img)) {
      warn(`skipping ${name} (PID ${pid} is now "${img}", not ours)`);
      continue;
    }
    if (isWin) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // gone
      }
    }
    stopped.push(name);
    delete pids[name];
  }
  writeFileSync(file, JSON.stringify(pids, null, 2));
  return stopped;
}

if (process.argv[1]?.endsWith('stop.mjs')) {
  const stopped = stopPids(null);
  log(stopped.length ? `stopped: ${stopped.join(', ')}` : 'no EXIT processes were running.');
}
