#!/usr/bin/env node
// KILL THE APP demo: stops ONLY this project's main web app and API (from .run/pids.json).
// The local chain and the independent Exit Portal keep running, so the audience can see a
// withdrawal succeed with the main app and its server gone.
import { color, log } from './lib/common.mjs';
import { stopPids } from './stop.mjs';

const stopped = stopPids(['web', 'api']);
if (!stopped.length) {
  log('main app/API were not running (start with windows\\run.bat first).');
} else {
  log(`stopped ${stopped.join(' + ')}.`);
  console.log('');
  console.log(`  Main app http://app.localhost:5173 and its API are now ${color.red('OFF')}.`);
  console.log(`  Open the Exit Portal: ${color.green('http://exit.localhost:5174')} -> Continue with emergency access -> Withdraw.`);
  console.log(color.dim('  windows\\stop.bat stops the rest; windows\\run.bat starts everything again.'));
}
