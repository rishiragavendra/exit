import { createWalletClient, custom, getAddress, http, isAddress, type Account, type Address, type Chain, type Hex, type Transport, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  buildUserOp,
  encodeAccountSignature,
  getUserOpHash,
  hexToChallenge,
  makePublicClient,
  readAccountStatus,
  readKeys,
  signWithPasskey,
  submitUserOp,
  toViemChain,
  verifyAssertionLocally,
  waitForUserOp,
  type AccountStatus,
  type UserOpOutcome,
} from '@exit/sdk';
import { PORTAL } from './config';

export const publicClient = makePublicClient(PORTAL.chainId, PORTAL.rpcUrl);
const chain: Chain = toViemChain(PORTAL.chainId, PORTAL.rpcUrl);

export interface Unlocked {
  account: Address;
  credentialId: string;
  exitIndex: number;
  x: bigint;
  y: bigint;
}

let unlocked: Unlocked | null = null;
export const session = {
  get: () => unlocked,
  set: (u: Unlocked | null) => {
    unlocked = u;
  },
};

export function deployment() {
  if (!PORTAL.deployment) throw new Error(`This portal build has no EXIT contracts for chain ${PORTAL.chainId}.`);
  return PORTAL.deployment;
}

export function userHandleToAccount(handle: Hex | null): Address | null {
  if (!handle || handle.length !== 42) return null;
  return isAddress(handle) ? getAddress(handle) : null;
}

export async function status(account: Address): Promise<AccountStatus> {
  return readAccountStatus(publicClient, account, deployment().token);
}

/**
 * Unlock = the backup passkey signs a random challenge, and we check that signature locally against
 * the EXIT key registered in the wallet contract. Nothing is sent anywhere.
 */
export async function unlockWithBackup(expectedAccount?: Address | null): Promise<Unlocked> {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const a = await signWithPasskey({ rpId: window.location.hostname, challenge });
  const account = userHandleToAccount(a.userHandle);
  if (!account) throw new Error('This passkey is not an EXIT backup key. Pick the passkey created on this Exit Portal.');
  if (expectedAccount && account.toLowerCase() !== expectedAccount.toLowerCase()) {
    throw new Error('That backup passkey belongs to a different wallet than the one you opened.');
  }
  const s = await status(account);
  if (!s.deployed) throw new Error('This wallet does not exist on this network.');
  if (s.exitKeyIndex === null) throw new Error('This wallet has no backup access registered on chain (or it is still waiting for its safety delay).');
  const keys = await readKeys(publicClient, account);
  const k = keys[s.exitKeyIndex];
  if (!k || !k.active) throw new Error('The registered backup key is not active.');
  const ok = await verifyAssertionLocally(a.raw, k.x, k.y);
  if (!ok) throw new Error('This passkey is not the backup key registered for this wallet.');
  const u = { account, credentialId: a.credentialId, exitIndex: s.exitKeyIndex, x: k.x, y: k.y };
  session.set(u);
  remember(u);
  return u;
}

export function remember(u: { account: Address; credentialId: string }) {
  try {
    localStorage.setItem('exit.portal.last', JSON.stringify({ account: u.account, credentialId: u.credentialId }));
  } catch {
    // ignore
  }
}

export function lastKnown(): { account: Address; credentialId: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem('exit.portal.last') ?? 'null');
    return v && isAddress(v.account) ? v : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- independent submission route
let injectedWallet: WalletClient<Transport, Chain, Account> | null = null;

async function relayWallet(): Promise<WalletClient<Transport, Chain | undefined, Account>> {
  if (PORTAL.relay === 'local-key') {
    if (PORTAL.chainId !== 31337 || !PORTAL.localRelayerKey) throw new Error('The local relay route is only available on the local test chain.');
    return createWalletClient({ account: privateKeyToAccount(PORTAL.localRelayerKey), chain, transport: http(PORTAL.rpcUrl) });
  }
  if (PORTAL.relay === 'testnet-key') {
    if (PORTAL.chainId !== 84532 || !PORTAL.testnetRelayerKey) throw new Error('The testnet relay route is only available on Base Sepolia.');
    return createWalletClient({ account: privateKeyToAccount(PORTAL.testnetRelayerKey), chain, transport: http(PORTAL.rpcUrl) });
  }
  if (injectedWallet) return injectedWallet;
  const eth = (window as unknown as { ethereum?: { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> } }).ethereum;
  if (!eth) throw new Error('No browser wallet found. Install a wallet extension with a little test ETH on this network to pay the network fee.');
  const [addr] = (await eth.request({ method: 'eth_requestAccounts' })) as Address[];
  if (!addr) throw new Error('No wallet account was shared.');
  const current = Number(await eth.request({ method: 'eth_chainId' }));
  if (current !== PORTAL.chainId) {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${PORTAL.chainId.toString(16)}` }] });
  }
  injectedWallet = createWalletClient({ account: addr, chain, transport: custom(eth) }) as unknown as WalletClient<Transport, Chain, Account>;
  return injectedWallet;
}

export function relayLabel(): string {
  if (PORTAL.relay === 'local-key') return 'Independent local relay (not the EXIT API)';
  if (PORTAL.relay === 'testnet-key') return 'Exit Portal test relay (not the EXIT API)';
  return 'Your own browser wallet pays the test network fee';
}

export type Phase = 'signing' | 'submitting' | 'confirming';

/** Target wallet + its on-chain EXIT key, without a separate unlock prompt (used by the drill). */
export async function targetFor(account: Address): Promise<Unlocked> {
  const s = session.get();
  if (s && s.account.toLowerCase() === account.toLowerCase()) return s;
  const st = await status(account);
  if (!st.deployed) throw new Error('This wallet does not exist on this network.');
  if (st.exitKeyIndex === null) throw new Error('This wallet has no backup access registered on chain yet.');
  const keys = await readKeys(publicClient, account);
  const k = keys[st.exitKeyIndex];
  if (!k || !k.active) throw new Error('The registered backup key is not active.');
  const last = lastKnown();
  return { account, exitIndex: st.exitKeyIndex, x: k.x, y: k.y, credentialId: last && last.account.toLowerCase() === account.toLowerCase() ? last.credentialId : '' };
}

/** Signs `callData` with the EXIT passkey and submits it via the portal's own route (never the EXIT API). */
export async function signAndSubmit(callData: Hex, onPhase: (p: Phase) => void, target?: Unlocked): Promise<UserOpOutcome> {
  const u = target ?? session.get();
  if (!u) throw new Error('Unlock with your backup passkey first.');
  const d = deployment();
  const op = await buildUserOp(publicClient, d.entryPoint, u.account, callData);
  const hash = getUserOpHash(op, d.entryPoint, PORTAL.chainId);
  onPhase('signing');
  const a = await signWithPasskey({ rpId: window.location.hostname, challenge: hexToChallenge(hash), credentialIds: u.credentialId ? [u.credentialId] : [] });
  if (!(await verifyAssertionLocally(a.raw, u.x, u.y))) throw new Error('That passkey is not the backup key registered for this wallet.');
  if (!u.credentialId) {
    const full = { ...u, credentialId: a.credentialId };
    session.set(full);
    remember(full);
  }
  op.signature = encodeAccountSignature(BigInt(u.exitIndex), a.auth);
  onPhase('submitting');
  const wallet = await relayWallet();
  const txHash = await submitUserOp({ publicClient, walletClient: wallet, entryPoint: d.entryPoint, op });
  onPhase('confirming');
  return waitForUserOp(publicClient, txHash);
}
