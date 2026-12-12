export interface ChainInfo {
  id: number;
  name: string;
  /** Short label shown to users ("Base Sepolia testnet", "Local test chain"). */
  label: string;
  rpcUrl: string;
  explorerUrl?: string;
  testnet: true;
}

export const LOCAL_CHAIN_ID = 31337;
export const BASE_SEPOLIA_CHAIN_ID = 84532;

export const CHAINS: Record<number, ChainInfo> = {
  [LOCAL_CHAIN_ID]: {
    id: LOCAL_CHAIN_ID,
    name: 'anvil',
    label: 'Local test chain',
    rpcUrl: 'http://127.0.0.1:8545',
    testnet: true,
  },
  [BASE_SEPOLIA_CHAIN_ID]: {
    id: BASE_SEPOLIA_CHAIN_ID,
    name: 'base-sepolia',
    label: 'Base Sepolia testnet',
    rpcUrl: 'https://sepolia.base.org',
    explorerUrl: 'https://sepolia.basescan.org',
    testnet: true,
  },
};

/** Canonical ERC-4337 EntryPoint v0.6 on public chains. Local chains deploy their own copy. */
export const ENTRYPOINT_V06 = '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789' as const;

export function getChain(chainId: number): ChainInfo {
  const c = CHAINS[chainId];
  if (!c) throw new Error(`Unsupported chain ${chainId}. EXIT runs on a local test chain or Base Sepolia only.`);
  return c;
}

export function explorerTxUrl(chainId: number, hash: string): string | undefined {
  const c = CHAINS[chainId];
  return c?.explorerUrl ? `${c.explorerUrl}/tx/${hash}` : undefined;
}
