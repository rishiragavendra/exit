#!/usr/bin/env node
// Generates fresh Base Sepolia TEST keys for a Vercel deployment and appends them to .env.sepolia
// (git-ignored; never commit it). Prints only the ADDRESSES to fund from a Base Sepolia faucet.
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { log, root, warn } from './lib/common.mjs';

const file = join(root, '.env.sepolia.local');
if (existsSync(file)) {
  warn('.env.sepolia.local already exists; not overwriting. Delete it to generate new keys.');
  process.exit(1);
}
const keys = {
  DEPLOYER_PRIVATE_KEY: generatePrivateKey(),
  RELAYER_PRIVATE_KEY: generatePrivateKey(),
  VERIFIER_PRIVATE_KEY: generatePrivateKey(),
  VITE_EXIT_TESTNET_RELAYER_KEY: generatePrivateKey(),
};
appendFileSync(file, `# Base Sepolia TEST keys generated ${new Date().toISOString()}. Never commit. Never use with real funds.\n${Object.entries(keys).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
log('wrote .env.sepolia.local (git-ignored). Fund these addresses with Base Sepolia ETH from a faucet:');
console.log(`  deployer        ${privateKeyToAccount(keys.DEPLOYER_PRIVATE_KEY).address}   (~0.02 ETH, one-time contract deployment)`);
console.log(`  API relayer     ${privateKeyToAccount(keys.RELAYER_PRIVATE_KEY).address}   (~0.02 ETH, pays users' gas)`);
console.log(`  portal relayer  ${privateKeyToAccount(keys.VITE_EXIT_TESTNET_RELAYER_KEY).address}   (~0.005 ETH, Exit Portal's own route; key is public in the portal bundle)`);
console.log(`  verifier        ${privateKeyToAccount(keys.VERIFIER_PRIVATE_KEY).address}   (no ETH needed; signs attestations)`);
