import {
  BaseError,
  ContractFunctionRevertedError,
  decodeEventLog,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from 'viem';
import { entryPointAbi } from '@exit/config';
import type { UserOperationV06 } from './user-operations';
import { friendlyFailedOp, friendlyRevert } from './errors';

export class RelayError extends Error {
  constructor(message: string, public readonly detail?: string) {
    super(message);
    this.name = 'RelayError';
  }
}

export interface UserOpOutcome {
  status: 'success' | 'failed';
  txHash: Hex;
  blockNumber: bigint;
  userOpHash?: Hex;
  /** Plain-language reason when the account call reverted (funds did not move). */
  reason?: string;
}

/** Gas for the outer handleOps transaction: inner limits plus EntryPoint overhead. */
export function outerGas(op: UserOperationV06): bigint {
  return op.callGasLimit + op.verificationGasLimit + op.preVerificationGas + 400_000n;
}

/**
 * Self-relay: submits EntryPoint.handleOps([op]) from any funded EOA. Simulates first so a validation
 * failure (bad signature, disallowed call) is reported without spending gas.
 */
export async function submitUserOp(params: {
  publicClient: PublicClient;
  walletClient: WalletClient<Transport, Chain | undefined, Account>;
  entryPoint: Address;
  op: UserOperationV06;
  beneficiary?: Address;
}): Promise<Hex> {
  const { publicClient, walletClient, entryPoint, op } = params;
  const beneficiary = params.beneficiary ?? walletClient.account.address;
  try {
    await publicClient.simulateContract({
      address: entryPoint,
      abi: entryPointAbi,
      functionName: 'handleOps',
      args: [[op], beneficiary],
      account: walletClient.account,
      gas: outerGas(op),
    });
  } catch (e) {
    throw toRelayError(e);
  }
  try {
    return await walletClient.writeContract({
      address: entryPoint,
      abi: entryPointAbi,
      functionName: 'handleOps',
      args: [[op], beneficiary],
      account: walletClient.account,
      chain: walletClient.chain ?? null,
      gas: outerGas(op),
    });
  } catch (e) {
    throw toRelayError(e);
  }
}

export function toRelayError(e: unknown): RelayError {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert?.data?.errorName === 'FailedOp') {
      const reason = String(revert.data.args?.[1] ?? '');
      return new RelayError(friendlyFailedOp(reason), reason);
    }
    if (revert?.raw) return new RelayError(friendlyRevert(revert.raw), revert.shortMessage);
    const msg = e.shortMessage || e.message;
    if (/insufficient funds/i.test(msg)) {
      return new RelayError('The relay that pays network fees is out of test ETH. Top it up from a faucet.', msg);
    }
    if (/fetch|network|timeout|ECONNREFUSED/i.test(msg)) {
      return new RelayError('The test network could not be reached. Check your connection and try again.', msg);
    }
    return new RelayError('The operation could not be submitted.', msg);
  }
  return new RelayError('The operation could not be submitted.', String(e));
}

/** Waits for the handleOps receipt and reports the account call's real result. */
export async function waitForUserOp(publicClient: PublicClient, txHash: Hex, timeoutMs = 120_000): Promise<UserOpOutcome> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: timeoutMs, confirmations: 1 });
  if (receipt.status !== 'success') {
    return { status: 'failed', txHash, blockNumber: receipt.blockNumber, reason: 'The transaction was reverted by the network.' };
  }
  let outcome: UserOpOutcome | undefined;
  let revertData: Hex | undefined;
  for (const log of receipt.logs) {
    try {
      const ev = decodeEventLog({ abi: entryPointAbi, data: log.data, topics: log.topics });
      if (ev.eventName === 'UserOperationEvent') {
        const a = ev.args as unknown as { userOpHash: Hex; success: boolean };
        outcome = { status: a.success ? 'success' : 'failed', txHash, blockNumber: receipt.blockNumber, userOpHash: a.userOpHash };
      } else if (ev.eventName === 'UserOperationRevertReason') {
        revertData = (ev.args as unknown as { revertReason: Hex }).revertReason;
      }
    } catch {
      // not an EntryPoint log
    }
  }
  if (!outcome) return { status: 'failed', txHash, blockNumber: receipt.blockNumber, reason: 'No wallet operation was found in this transaction.' };
  if (outcome.status === 'failed') outcome.reason = friendlyRevert(revertData);
  return outcome;
}
