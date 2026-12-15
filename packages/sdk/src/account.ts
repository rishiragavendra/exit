import { encodeFunctionData, type Address, type Hex, type PublicClient } from 'viem';
import { claimEscrowAbi, exitAccountAbi, exitAccountFactoryAbi, mockUsdcAbi } from '@exit/config';

export interface AppCall {
  target: Address;
  value: bigint;
  data: Hex;
}

export enum KeyRole {
  NONE = 0,
  APP = 1,
  EXIT = 2,
}

export interface AccountKey {
  index: number;
  x: bigint;
  y: bigint;
  role: KeyRole;
  active: boolean;
  quarantined: boolean;
  addedAt: number;
}

export interface AccountStatus {
  deployed: boolean;
  appKeys: number;
  hasExitKey: boolean;
  exitKeyIndex: number | null;
  lastProofAt: number;
  proofFresh: boolean;
  proofExpiresAt: number;
  dailyLimit: bigint;
  spentToday: bigint;
  pendingExitAfter: number;
  pendingRecoveryAfter: number;
  balance: bigint;
  recoveryNonce: bigint;
}

// ------------------------------------------------------------------ call encoders (APP role)
export function encodeExecuteApp(calls: AppCall[]): Hex {
  return encodeFunctionData({ abi: exitAccountAbi, functionName: 'executeApp', args: [calls] });
}

export function tokenTransferCall(token: Address, to: Address, amount: bigint): AppCall {
  return { target: token, value: 0n, data: encodeFunctionData({ abi: mockUsdcAbi, functionName: 'transfer', args: [to, amount] }) };
}

export function escrowApproveCall(token: Address, escrow: Address, amount: bigint): AppCall {
  return { target: token, value: 0n, data: encodeFunctionData({ abi: mockUsdcAbi, functionName: 'approve', args: [escrow, amount] }) };
}

export function escrowDepositCall(escrow: Address, claimId: Hex, amount: bigint, idHash: Hex): AppCall {
  return {
    target: escrow,
    value: 0n,
    data: encodeFunctionData({ abi: claimEscrowAbi, functionName: 'deposit', args: [claimId, amount, idHash] }),
  };
}

export function escrowClaimCall(escrow: Address, claimId: Hex, deadline: bigint, attestation: Hex): AppCall {
  return {
    target: escrow,
    value: 0n,
    data: encodeFunctionData({ abi: claimEscrowAbi, functionName: 'claim', args: [claimId, deadline, attestation] }),
  };
}

export function escrowCancelCall(escrow: Address, claimId: Hex): AppCall {
  return { target: escrow, value: 0n, data: encodeFunctionData({ abi: claimEscrowAbi, functionName: 'cancel', args: [claimId] }) };
}

export function encodeAddExitKey(x: bigint, y: bigint): Hex {
  return encodeFunctionData({ abi: exitAccountAbi, functionName: 'addExitKey', args: [x, y] });
}

export function encodeCancelRecovery(): Hex {
  return encodeFunctionData({ abi: exitAccountAbi, functionName: 'cancelRecovery', args: [] });
}

export function encodeCancelPendingExitKey(): Hex {
  return encodeFunctionData({ abi: exitAccountAbi, functionName: 'cancelPendingExitKey', args: [] });
}

// ------------------------------------------------------------------ call encoders (EXIT role)
export function encodeProveExit(): Hex {
  return encodeFunctionData({ abi: exitAccountAbi, functionName: 'proveExit', args: [] });
}

export function encodeExitWithdraw(token: Address, to: Address, amount: bigint): Hex {
  const transfer = encodeFunctionData({ abi: mockUsdcAbi, functionName: 'transfer', args: [to, amount] });
  return encodeFunctionData({ abi: exitAccountAbi, functionName: 'execute', args: [token, 0n, transfer] });
}

/** APP-allowed selectors, mirrored from ExitAccount.validateUserOp (used by the API sponsor filter). */
export const APP_SELECTORS = {
  executeApp: encodeFunctionData({ abi: exitAccountAbi, functionName: 'executeApp', args: [[]] }).slice(0, 10) as Hex,
  addExitKey: encodeAddExitKey(1n, 1n).slice(0, 10) as Hex,
  cancelRecovery: encodeCancelRecovery().slice(0, 10) as Hex,
  cancelPendingExitKey: encodeCancelPendingExitKey().slice(0, 10) as Hex,
};

// ------------------------------------------------------------------ reads
export async function predictAccountAddress(client: PublicClient, factory: Address, x: bigint, y: bigint, salt = 0n): Promise<Address> {
  return (await client.readContract({ address: factory, abi: exitAccountFactoryAbi, functionName: 'getAddress', args: [x, y, salt] })) as Address;
}

export async function isDeployed(client: PublicClient, address: Address): Promise<boolean> {
  const code = await client.getCode({ address });
  return !!code && code !== '0x';
}

export async function readAccountStatus(client: PublicClient, account: Address, token: Address): Promise<AccountStatus> {
  // All three reads go out together (one round trip); status() fails harmlessly for an undeployed account.
  const [deployed, rawStatus, rawBalance] = await Promise.all([
    isDeployed(client, account),
    client.readContract({ address: account, abi: exitAccountAbi, functionName: 'status' }).catch(() => null),
    client.readContract({ address: token, abi: mockUsdcAbi, functionName: 'balanceOf', args: [account] }).catch(() => null),
  ]);
  if (!deployed || !rawStatus) {
    const balance =
      rawBalance != null
        ? (rawBalance as bigint)
        : ((await client.readContract({ address: token, abi: mockUsdcAbi, functionName: 'balanceOf', args: [account] })) as bigint);
    if (deployed) throw new Error('Could not read the wallet status from the network.');
    return {
      deployed: false,
      appKeys: 0,
      hasExitKey: false,
      exitKeyIndex: null,
      lastProofAt: 0,
      proofFresh: false,
      proofExpiresAt: 0,
      dailyLimit: 0n,
      spentToday: 0n,
      pendingExitAfter: 0,
      pendingRecoveryAfter: 0,
      balance,
      recoveryNonce: 0n,
    };
  }
  const s = rawStatus as {
    appKeys: bigint;
    hasExitKey: boolean;
    exitKeyIndex: bigint;
    lastProofAt: bigint;
    proofFresh: boolean;
    proofExpiresAt: bigint;
    dailyLimit: bigint;
    spentToday: bigint;
    pendingExitAfter: bigint;
    pendingRecoveryAfter: bigint;
    balance: bigint;
    recoveryNonce: bigint;
  };
  return {
    deployed: true,
    appKeys: Number(s.appKeys),
    hasExitKey: s.hasExitKey,
    exitKeyIndex: s.hasExitKey ? Number(s.exitKeyIndex) : null,
    lastProofAt: Number(s.lastProofAt),
    proofFresh: s.proofFresh,
    proofExpiresAt: Number(s.proofExpiresAt),
    dailyLimit: s.dailyLimit,
    spentToday: s.spentToday,
    pendingExitAfter: Number(s.pendingExitAfter),
    pendingRecoveryAfter: Number(s.pendingRecoveryAfter),
    balance: s.balance,
    recoveryNonce: s.recoveryNonce,
  };
}

export async function readKeys(client: PublicClient, account: Address): Promise<AccountKey[]> {
  const count = Number((await client.readContract({ address: account, abi: exitAccountAbi, functionName: 'keyCount' })) as bigint);
  // Every key is read at once (one round trip / one multicall) instead of one after another.
  const raw = (await Promise.all(
    Array.from({ length: count }, (_, i) => client.readContract({ address: account, abi: exitAccountAbi, functionName: 'getKey', args: [BigInt(i)] })),
  )) as { x: bigint; y: bigint; role: number; active: boolean; quarantined: boolean; addedAt: bigint }[];
  return raw.map((k, i) => ({ index: i, x: k.x, y: k.y, role: k.role as KeyRole, active: k.active, quarantined: k.quarantined, addedAt: Number(k.addedAt) }));
}

/** Index of the active key whose public key matches (x, y), or null. */
export function findKeyIndex(keys: AccountKey[], x: bigint, y: bigint): number | null {
  const k = keys.find((k) => k.active && k.x === x && k.y === y);
  return k ? k.index : null;
}
