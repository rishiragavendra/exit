import { createWalletClient, http, type Account, type Address, type Chain, type Hex, type PublicClient, type Transport, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { requireDeployment, type Deployment, claimEscrowAbi, exitAccountAbi } from '@exit/config';
import { makePublicClient, toViemChain } from '@exit/sdk';
import type { Env } from '../env';

export interface ChainCtx {
  chainId: number;
  rpcUrl: string;
  publicClient: PublicClient;
  relayer: WalletClient<Transport, Chain, Account>;
  verifier: Account & { signTypedData: NonNullable<Account['signTypedData']> };
  deployment: Deployment;
  /** Serializes relayer transactions so nonces never collide inside one process. */
  withRelayerLock<T>(fn: () => Promise<T>): Promise<T>;
}

export function makeChainCtx(env: Env, deploymentOverride?: Deployment): ChainCtx {
  const deployment = deploymentOverride ?? requireDeployment(env.CHAIN_ID);
  const chain = toViemChain(env.CHAIN_ID, env.RPC_URL);
  const publicClient = makePublicClient(env.CHAIN_ID, env.RPC_URL);
  const relayerAccount = privateKeyToAccount(env.RELAYER_PRIVATE_KEY as Hex);
  const relayer = createWalletClient({ account: relayerAccount, chain, transport: http(env.RPC_URL, { timeout: 30_000 }) });
  const verifier = privateKeyToAccount(env.VERIFIER_PRIVATE_KEY as Hex);
  let queue: Promise<unknown> = Promise.resolve();
  return {
    chainId: env.CHAIN_ID,
    rpcUrl: env.RPC_URL,
    publicClient,
    relayer,
    verifier: verifier as ChainCtx['verifier'],
    deployment,
    withRelayerLock<T>(fn: () => Promise<T>): Promise<T> {
      const run = queue.then(fn, fn);
      queue = run.catch(() => undefined);
      return run;
    },
  };
}

/** Current chain time (latest block timestamp). Deadlines and delays are compared against this. */
export async function chainNow(ctx: ChainCtx): Promise<number> {
  const b = await ctx.publicClient.getBlock({ blockTag: 'latest' });
  return Number(b.timestamp);
}

/** Verifier attestation releasing one escrow claim to one recipient account until `deadline`. */
export async function signClaimRelease(ctx: ChainCtx, claimId: Hex, recipient: Address, deadline: bigint): Promise<Hex> {
  return ctx.verifier.signTypedData({
    domain: { name: 'ClaimEscrow', version: '1', chainId: ctx.chainId, verifyingContract: ctx.deployment.escrow },
    types: {
      ClaimRelease: [
        { name: 'claimId', type: 'bytes32' },
        { name: 'recipient', type: 'address' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'ClaimRelease',
    message: { claimId, recipient, deadline },
  });
}

/** Verifier attestation that starts a delayed, cancellable recovery for `account`. */
export async function signRecovery(
  ctx: ChainCtx,
  account: Address,
  x: bigint,
  y: bigint,
  nonce: bigint,
  deadline: bigint,
): Promise<Hex> {
  return ctx.verifier.signTypedData({
    domain: { name: 'ExitAccount', version: '1', chainId: ctx.chainId, verifyingContract: account },
    types: {
      Recovery: [
        { name: 'account', type: 'address' },
        { name: 'x', type: 'uint256' },
        { name: 'y', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'Recovery',
    message: { account, x, y, nonce, deadline },
  });
}

export { claimEscrowAbi, exitAccountAbi };
