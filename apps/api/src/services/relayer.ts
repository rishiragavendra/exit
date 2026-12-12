import { randomBytes } from 'node:crypto';
import { maxUint256, type Address, type Hex } from 'viem';
import { claimEscrowAbi, exitAccountAbi, exitAccountFactoryAbi, mockUsdcAbi } from '@exit/config';
import { computeIdHash, friendlyRevert, toRelayError } from '@exit/sdk';
import type { ChainCtx } from './chain';
import { ApiError, unavailable } from '../errors';

/**
 * Direct contract calls the relayer makes on behalf of users. None of these can move a user's funds:
 * account creation (fixed to the user's own public key), public finalize functions, verifier-attested
 * recovery requests, and demo deposits from the relayer's own test tokens.
 */
async function send(ctx: ChainCtx, fn: () => Promise<Hex>): Promise<{ txHash: Hex; blockNumber: bigint }> {
  return ctx.withRelayerLock(async () => {
    let txHash: Hex;
    try {
      txHash = await fn();
    } catch (e) {
      const err = toRelayError(e);
      throw new ApiError(502, 'chain_rejected', err.message, err.detail);
    }
    const receipt = await ctx.publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
    if (receipt.status !== 'success') throw new ApiError(502, 'chain_reverted', 'The network reverted this transaction.');
    return { txHash, blockNumber: receipt.blockNumber };
  });
}

export async function createAccount(ctx: ChainCtx, x: bigint, y: bigint): Promise<{ account: Address; txHash: Hex | null; blockNumber: bigint }> {
  const { factory } = ctx.deployment;
  const account = (await ctx.publicClient.readContract({
    address: factory,
    abi: exitAccountFactoryAbi,
    functionName: 'getAddress',
    args: [x, y, 0n],
  })) as Address;
  const code = await ctx.publicClient.getCode({ address: account });
  if (code && code !== '0x') {
    return { account, txHash: null, blockNumber: await ctx.publicClient.getBlockNumber({ cacheTime: 0 }) };
  }
  const { txHash, blockNumber } = await send(ctx, async () => {
    await ctx.publicClient.simulateContract({
      address: factory,
      abi: exitAccountFactoryAbi,
      functionName: 'createAccount',
      args: [x, y, 0n],
      account: ctx.relayer.account,
    });
    return ctx.relayer.writeContract({ address: factory, abi: exitAccountFactoryAbi, functionName: 'createAccount', args: [x, y, 0n] });
  });
  return { account, txHash, blockNumber };
}

export async function startRecoveryOnChain(
  ctx: ChainCtx,
  account: Address,
  x: bigint,
  y: bigint,
  deadline: bigint,
  attestation: Hex,
) {
  return send(ctx, async () => {
    try {
      await ctx.publicClient.simulateContract({
        address: account,
        abi: exitAccountAbi,
        functionName: 'startRecovery',
        args: [x, y, deadline, attestation],
        account: ctx.relayer.account,
      });
    } catch (e) {
      throw e;
    }
    return ctx.relayer.writeContract({ address: account, abi: exitAccountAbi, functionName: 'startRecovery', args: [x, y, deadline, attestation] });
  });
}

export async function finalizeOnChain(ctx: ChainCtx, account: Address, which: 'finalizeExitKey' | 'finalizeRecovery') {
  return send(ctx, async () => {
    await ctx.publicClient.simulateContract({ address: account, abi: exitAccountAbi, functionName: which, account: ctx.relayer.account });
    return ctx.relayer.writeContract({ address: account, abi: exitAccountAbi, functionName: which });
  });
}

/** Demo sender ("Asha"): mints test USDC to itself and locks it in escrow for a phone number. */
export async function demoDeposit(ctx: ChainCtx, phone: string, amount: bigint): Promise<{ claimId: Hex; linkSecret: Hex; txHash: Hex }> {
  const { token, escrow } = ctx.deployment;
  const relayer = ctx.relayer.account.address;
  const claimId = `0x${randomBytes(32).toString('hex')}` as Hex;
  const linkSecret = `0x${randomBytes(32).toString('hex')}` as Hex;
  const idHash = computeIdHash(phone, linkSecret);
  const balance = (await ctx.publicClient.readContract({ address: token, abi: mockUsdcAbi, functionName: 'balanceOf', args: [relayer] })) as bigint;
  if (balance < amount) {
    try {
      await send(ctx, () => ctx.relayer.writeContract({ address: token, abi: mockUsdcAbi, functionName: 'mint', args: [relayer, 10_000_000_000n] }));
    } catch (e) {
      throw unavailable('The demo sender could not get test tokens (is the token a MockUSDC?).', String(e));
    }
  }
  const allowance = (await ctx.publicClient.readContract({
    address: token,
    abi: mockUsdcAbi,
    functionName: 'allowance',
    args: [relayer, escrow],
  })) as bigint;
  if (allowance < amount) {
    await send(ctx, () => ctx.relayer.writeContract({ address: token, abi: mockUsdcAbi, functionName: 'approve', args: [escrow, maxUint256] }));
  }
  const { txHash } = await send(ctx, async () => {
    await ctx.publicClient.simulateContract({
      address: escrow,
      abi: claimEscrowAbi,
      functionName: 'deposit',
      args: [claimId, amount, idHash],
      account: ctx.relayer.account,
    });
    return ctx.relayer.writeContract({ address: escrow, abi: claimEscrowAbi, functionName: 'deposit', args: [claimId, amount, idHash] });
  });
  return { claimId, linkSecret, txHash };
}

export { friendlyRevert };
