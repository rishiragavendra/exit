import type { Address, Hex } from 'viem';
import { APP_SELECTORS, DEFAULT_GAS, getUserOpHash, submitUserOp, type UserOperationV06 } from '@exit/sdk';
import type { ChainCtx } from './chain';
import { ApiError, badRequest, forbidden } from '../errors';

const ALLOWED = new Set<string>(Object.values(APP_SELECTORS).map((s) => s.toLowerCase()));

/**
 * Pre-flight filter for operations the API agrees to pay gas for. It never signs anything; the
 * account contract still enforces role, limit and recovery rules on chain. This only stops the
 * relayer from paying for operations it should not (other accounts, EXIT-key operations, odd gas).
 */
export function checkSponsorable(op: UserOperationV06, account: Address): void {
  if (op.sender.toLowerCase() !== account.toLowerCase()) throw forbidden('You can only submit operations for your own wallet.');
  if (op.initCode !== '0x') throw badRequest('Account creation goes through /wallet.');
  if (op.paymasterAndData !== '0x') throw badRequest('Paymasters are not used.');
  if (op.maxFeePerGas !== 0n || op.maxPriorityFeePerGas !== 0n) throw badRequest('Fees must be zero; the relay pays gas.');
  if (op.callGasLimit > DEFAULT_GAS.callGasLimit || op.verificationGasLimit > DEFAULT_GAS.verificationGasLimit || op.preVerificationGas > DEFAULT_GAS.preVerificationGas) {
    throw badRequest('Gas limits are above the sponsored maximum.');
  }
  const selector = op.callData.slice(0, 10).toLowerCase();
  if (!ALLOWED.has(selector)) {
    throw forbidden('The main app only relays everyday-key operations. Use the Exit Portal for backup-key actions.');
  }
  if (op.signature.length < 10) throw badRequest('The operation is not signed.');
}

export async function sponsor(ctx: ChainCtx, op: UserOperationV06): Promise<{ txHash: Hex; userOpHash: Hex }> {
  const userOpHash = getUserOpHash(op, ctx.deployment.entryPoint, ctx.chainId);
  const txHash = await ctx.withRelayerLock(async () => {
    try {
      return await submitUserOp({
        publicClient: ctx.publicClient,
        walletClient: ctx.relayer,
        entryPoint: ctx.deployment.entryPoint,
        op,
      });
    } catch (e) {
      const err = e as { message?: string; detail?: string };
      throw new ApiError(422, 'op_rejected', err.message ?? 'The operation was rejected.', err.detail);
    }
  });
  return { txHash, userOpHash };
}
