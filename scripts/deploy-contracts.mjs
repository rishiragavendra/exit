#!/usr/bin/env node
// Deploys the four EXIT contracts (+ a local EntryPoint v0.6 on the local chain) and records the
// addresses in packages/config/src/deployments.json and contracts/deployments/<network>.json.
//
//   node scripts/deploy-contracts.mjs --network local            (anvil, uses public anvil keys)
//   node scripts/deploy-contracts.mjs --network base-sepolia     (needs DEPLOYER_PRIVATE_KEY + VERIFIER_PRIVATE_KEY)
//   add --force to redeploy, --profile production for 24h/48h delays (default: demo timings)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPublicClient, createWalletClient, http, defineChain, getContractAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ANVIL_KEYS, isWellKnownKey } from './lib/local-keys.mjs';
import { loadEnvFile } from './lib/env.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRYPOINT_V06 = '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789';

const PROFILES = {
  production: { starterLimit: 25_000_000n, provenLimit: 250_000_000n, instantExitCap: 25_000_000n, starterClaimCap: 25_000_000n, proofTtl: 7_776_000, exitAddDelay: 86_400, recoveryDelay: 172_800, claimTtl: 604_800 },
  demo: { starterLimit: 25_000_000n, provenLimit: 250_000_000n, instantExitCap: 25_000_000n, starterClaimCap: 25_000_000n, proofTtl: 7_776_000, exitAddDelay: 60, recoveryDelay: 120, claimTtl: 604_800 },
};

const artifact = (name) => JSON.parse(readFileSync(join(root, 'contracts', 'deployments', 'artifacts', `${name}.json`), 'utf8'));

export async function deployAll({ network, rpcUrl, deployerKey, verifierAddress, profile = 'demo', force = false, write = true, log = console.log }) {
  const chainId = network === 'local' ? 31337 : 84532;
  const chain = defineChain({ id: chainId, name: network, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
  const actual = await publicClient.getChainId();
  if (actual !== chainId) throw new Error(`RPC ${rpcUrl} is chain ${actual}, expected ${chainId}`);
  if (network !== 'local' && isWellKnownKey(deployerKey)) throw new Error('Refusing to use a public anvil key on a public network.');

  const deploymentsPath = join(root, 'packages', 'config', 'src', 'deployments.json');
  const all = existsSync(deploymentsPath) ? JSON.parse(readFileSync(deploymentsPath, 'utf8')) : {};
  const prev = all[String(chainId)];
  if (prev && !force) {
    const code = await publicClient.getCode({ address: prev.factory });
    if (code && code !== '0x' && prev.verifier.toLowerCase() === verifierAddress.toLowerCase()) {
      log(`contracts already deployed on ${network} (factory ${prev.factory}); use --force to redeploy`);
      return prev;
    }
  }

  const account = privateKeyToAccount(deployerKey);
  const wallet = createWalletClient({ account, chain, transport: http(rpcUrl) });
  const bal = await publicClient.getBalance({ address: account.address });
  if (bal === 0n) throw new Error(`Deployer ${account.address} has no ETH on ${network}. Use a testnet faucet first.`);
  const p = PROFILES[profile];
  if (!p) throw new Error(`unknown profile ${profile}`);

  async function deploy(name, args = []) {
    const a = artifact(name);
    const hash = await wallet.deployContract({ abi: a.abi, bytecode: a.bytecode, args });
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== 'success' || !r.contractAddress) throw new Error(`${name} deployment failed (${hash})`);
    log(`  ${name.padEnd(20)} ${r.contractAddress}`);
    return { address: r.contractAddress, block: r.blockNumber };
  }

  log(`deploying EXIT contracts to ${network} (chain ${chainId}) from ${account.address}, profile=${profile}`);
  let entryPoint;
  if (network === 'local') {
    entryPoint = (await deploy('EntryPoint')).address;
  } else {
    const code = await publicClient.getCode({ address: ENTRYPOINT_V06 });
    if (!code || code === '0x') throw new Error('EntryPoint v0.6 is not deployed at the canonical address on this chain.');
    entryPoint = ENTRYPOINT_V06;
    log(`  ${'EntryPoint v0.6'.padEnd(20)} ${entryPoint} (canonical)`);
  }
  const token = await deploy('MockUSDC');
  const escrow = await deploy('ClaimEscrow', [token.address, verifierAddress, p.starterClaimCap, BigInt(p.claimTtl)]);
  const impl = await deploy('ExitAccount', [
    entryPoint,
    token.address,
    escrow.address,
    verifierAddress,
    { starterLimit: p.starterLimit, provenLimit: p.provenLimit, instantExitCap: p.instantExitCap, proofTtl: BigInt(p.proofTtl), exitAddDelay: BigInt(p.exitAddDelay), recoveryDelay: BigInt(p.recoveryDelay) },
  ]);
  const factory = await deploy('ExitAccountFactory', [impl.address]);
  const escrowAbi = artifact('ClaimEscrow').abi;
  const h = await wallet.writeContract({ address: escrow.address, abi: escrowAbi, functionName: 'setFactory', args: [factory.address] });
  await publicClient.waitForTransactionReceipt({ hash: h });
  log('  escrow wired to factory');

  const record = {
    chainId,
    network: network === 'local' ? 'local' : 'base-sepolia',
    entryPoint,
    token: token.address,
    escrow: escrow.address,
    implementation: impl.address,
    factory: factory.address,
    verifier: verifierAddress,
    params: {
      starterLimit: p.starterLimit.toString(),
      provenLimit: p.provenLimit.toString(),
      instantExitCap: p.instantExitCap.toString(),
      starterClaimCap: p.starterClaimCap.toString(),
      proofTtl: p.proofTtl,
      exitAddDelay: p.exitAddDelay,
      recoveryDelay: p.recoveryDelay,
      claimTtl: p.claimTtl,
      profile,
    },
    blockNumber: Number(token.block),
    deployedAt: new Date().toISOString(),
  };
  if (write) {
    all[String(chainId)] = record;
    writeFileSync(deploymentsPath, JSON.stringify(all, null, 2) + '\n');
    const dir = join(root, 'contracts', 'deployments');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${record.network}.json`), JSON.stringify(record, null, 2) + '\n');
    log(`recorded in packages/config/src/deployments.json`);
  }
  return record;
}

// Predicts local addresses without deploying (anvil #0, fresh chain).
export function predictLocalAddresses() {
  const from = privateKeyToAccount(ANVIL_KEYS.deployer).address;
  return Array.from({ length: 5 }, (_, nonce) => getContractAddress({ from, nonce: BigInt(nonce) }));
}

async function main() {
  const args = process.argv.slice(2);
  const get = (k, d) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : d;
  };
  const network = get('--network', 'local');
  loadEnvFile(join(root, '.env'));
  if (network === 'local') {
    const rpcUrl = process.env.LOCAL_RPC_URL || 'http://127.0.0.1:8545';
    const verifierAddress = privateKeyToAccount(ANVIL_KEYS.verifier).address;
    await deployAll({ network, rpcUrl, deployerKey: ANVIL_KEYS.deployer, verifierAddress, profile: get('--profile', 'demo'), force: args.includes('--force') });
  } else if (network === 'base-sepolia') {
    // The testnet key file wins over .env: .env carries empty or local-anvil values for these keys,
    // which must never shadow the Base Sepolia keys from scripts/new-testnet-keys.mjs.
    const sepolia = loadEnvFile(join(root, '.env.sepolia.local'));
    const deployerKey = (sepolia.DEPLOYER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY || '').trim();
    const verifierKey = (sepolia.VERIFIER_PRIVATE_KEY || process.env.VERIFIER_PRIVATE_KEY || '').trim();
    if (sepolia.SEPOLIA_RPC_URL) process.env.SEPOLIA_RPC_URL = sepolia.SEPOLIA_RPC_URL;
    if (!deployerKey || !verifierKey) throw new Error('Set DEPLOYER_PRIVATE_KEY and VERIFIER_PRIVATE_KEY in .env (your own testnet keys).');
    if (isWellKnownKey(verifierKey)) throw new Error('VERIFIER_PRIVATE_KEY is a public anvil key. Generate your own for Base Sepolia.');
    const rpcUrl = (process.env.SEPOLIA_RPC_URL || 'https://sepolia.base.org').split(',')[0];
    await deployAll({
      network,
      rpcUrl,
      deployerKey,
      verifierAddress: privateKeyToAccount(verifierKey).address,
      profile: get('--profile', 'demo'),
      force: args.includes('--force'),
    });
  } else {
    throw new Error(`unknown network ${network}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(`deploy failed: ${e.message}`);
    process.exit(1);
  });
}
