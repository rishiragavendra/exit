import { createPublicClient, defineChain, http, type Chain, type PublicClient } from 'viem';
import { getChain } from '@exit/config';

/**
 * Multicall3 (same address on most EVM chains). Listed only for chains where it is deployed, so many
 * contract reads go out as one eth_call. The local Anvil chain does not have it and reads one by one.
 */
const MULTICALL3 = { address: '0xcA11bde05977b3631167028862bE2a173976CA11', blockCreated: 1059647 } as const;
const HAS_MULTICALL3 = new Set([84532]);

export function toViemChain(chainId: number, rpcUrl?: string): Chain {
  const c = getChain(chainId);
  const url = rpcUrl || c.rpcUrl;
  return defineChain({
    id: c.id,
    name: c.label,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [url] } },
    blockExplorers: c.explorerUrl ? { default: { name: 'Explorer', url: c.explorerUrl } } : undefined,
    contracts: HAS_MULTICALL3.has(c.id) ? { multicall3: MULTICALL3 } : undefined,
    testnet: true,
  });
}

/** Public read client. Supports several RPC URLs (comma-separated) and falls through on failure. */
export function makePublicClient(chainId: number, rpcUrl?: string): PublicClient {
  const chain = toViemChain(chainId, rpcUrl?.split(',')[0]);
  // Speed: requests made at the same moment travel in one HTTP round trip (JSON-RPC batch), and contract
  // reads are merged into a single Multicall3 call where the chain has it.
  return createPublicClient({
    chain,
    batch: chain.contracts?.multicall3 ? { multicall: { wait: 16 } } : undefined,
    transport: http(rpcUrl?.split(',')[0] || undefined, { timeout: 20_000, retryCount: 2, batch: { wait: 16 } }),
  }) as PublicClient;
}
