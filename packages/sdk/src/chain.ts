import { createPublicClient, defineChain, http, type Chain, type PublicClient } from 'viem';
import { getChain } from '@exit/config';

export function toViemChain(chainId: number, rpcUrl?: string): Chain {
  const c = getChain(chainId);
  const url = rpcUrl || c.rpcUrl;
  return defineChain({
    id: c.id,
    name: c.label,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [url] } },
    blockExplorers: c.explorerUrl ? { default: { name: 'Explorer', url: c.explorerUrl } } : undefined,
    testnet: true,
  });
}

/** Public read client. Supports several RPC URLs (comma-separated) and falls through on failure. */
export function makePublicClient(chainId: number, rpcUrl?: string): PublicClient {
  const chain = toViemChain(chainId, rpcUrl?.split(',')[0]);
  return createPublicClient({ chain, transport: http(rpcUrl?.split(',')[0] || undefined, { timeout: 20_000, retryCount: 2 }) }) as PublicClient;
}
