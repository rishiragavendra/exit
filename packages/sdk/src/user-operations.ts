import { encodeAbiParameters, keccak256, type Address, type Hex, type PublicClient } from 'viem';
import { entryPointAbi } from '@exit/config';

/** ERC-4337 v0.6 UserOperation (the EntryPoint version these accounts are pinned to). */
export interface UserOperationV06 {
  sender: Address;
  nonce: bigint;
  initCode: Hex;
  callData: Hex;
  callGasLimit: bigint;
  verificationGasLimit: bigint;
  preVerificationGas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  paymasterAndData: Hex;
  signature: Hex;
}

export const DEFAULT_GAS = {
  callGasLimit: 1_500_000n,
  // P-256 verification falls back to FreshCryptoLib in Solidity where RIP-7212 is unavailable.
  verificationGasLimit: 2_500_000n,
  preVerificationGas: 100_000n,
};

/**
 * Builds an unsigned v0.6 UserOperation. Fees are zero: EXIT relays submit `handleOps` directly and pay
 * the transaction gas themselves, so the account needs no ETH and no paymaster deposit.
 */
export async function buildUserOp(
  client: PublicClient,
  entryPoint: Address,
  sender: Address,
  callData: Hex,
): Promise<UserOperationV06> {
  const nonce = (await client.readContract({
    address: entryPoint,
    abi: entryPointAbi,
    functionName: 'getNonce',
    args: [sender, 0n],
  })) as bigint;
  return {
    sender,
    nonce,
    initCode: '0x',
    callData,
    ...DEFAULT_GAS,
    maxFeePerGas: 0n,
    maxPriorityFeePerGas: 0n,
    paymasterAndData: '0x',
    signature: '0x',
  };
}

/** EntryPoint v0.6 getUserOpHash, computed locally. */
export function getUserOpHash(op: UserOperationV06, entryPoint: Address, chainId: number): Hex {
  const packed = encodeAbiParameters(
    [
      { type: 'address' },
      { type: 'uint256' },
      { type: 'bytes32' },
      { type: 'bytes32' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'bytes32' },
    ],
    [
      op.sender,
      op.nonce,
      keccak256(op.initCode),
      keccak256(op.callData),
      op.callGasLimit,
      op.verificationGasLimit,
      op.preVerificationGas,
      op.maxFeePerGas,
      op.maxPriorityFeePerGas,
      keccak256(op.paymasterAndData),
    ],
  );
  return keccak256(
    encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }], [keccak256(packed), entryPoint, BigInt(chainId)]),
  );
}

export function hexToChallenge(hash: Hex): Uint8Array {
  const h = hash.slice(2);
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** JSON-safe form for sending a UserOperation to the API (bigints as decimal strings). */
export type SerializedUserOp = { [K in keyof UserOperationV06]: string };

export function serializeUserOp(op: UserOperationV06): SerializedUserOp {
  return {
    sender: op.sender,
    nonce: op.nonce.toString(),
    initCode: op.initCode,
    callData: op.callData,
    callGasLimit: op.callGasLimit.toString(),
    verificationGasLimit: op.verificationGasLimit.toString(),
    preVerificationGas: op.preVerificationGas.toString(),
    maxFeePerGas: op.maxFeePerGas.toString(),
    maxPriorityFeePerGas: op.maxPriorityFeePerGas.toString(),
    paymasterAndData: op.paymasterAndData,
    signature: op.signature,
  };
}

export function deserializeUserOp(s: SerializedUserOp): UserOperationV06 {
  return {
    sender: s.sender as Address,
    nonce: BigInt(s.nonce),
    initCode: s.initCode as Hex,
    callData: s.callData as Hex,
    callGasLimit: BigInt(s.callGasLimit),
    verificationGasLimit: BigInt(s.verificationGasLimit),
    preVerificationGas: BigInt(s.preVerificationGas),
    maxFeePerGas: BigInt(s.maxFeePerGas),
    maxPriorityFeePerGas: BigInt(s.maxPriorityFeePerGas),
    paymasterAndData: s.paymasterAndData as Hex,
    signature: s.signature as Hex,
  };
}
