import { getChain, getDeployment, type Deployment } from '@exit/config';

/**
 * Everything the portal needs is vendored at BUILD time: chain, RPC, contract addresses, ABIs.
 * It never calls the main EXIT API, app server or database.
 */
const chainId = Number(import.meta.env.VITE_EXIT_CHAIN_ID ?? import.meta.env.VITE_CHAIN_ID ?? 31337);
const chain = getChain(chainId);

export const PORTAL = {
  chainId,
  chainLabel: chain.label,
  explorerUrl: chain.explorerUrl ?? null,
  rpcUrl: (import.meta.env.VITE_EXIT_RPC_URL as string | undefined) || chain.rpcUrl,
  deployment: getDeployment(chainId) as Deployment | undefined,
  /** Origins of the main app allowed to receive the backup public key via postMessage. */
  appOrigins: String(import.meta.env.VITE_APP_ORIGINS ?? 'http://app.localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  /**
   * Independent submission route (never the EXIT API):
   *  - "local-key":   a separate local relayer key, ONLY on the local test chain (31337)
   *  - "testnet-key": a separate throwaway Base Sepolia key with a little test ETH, ONLY on 84532.
   *                   It ships inside this public bundle on purpose: anyone could spend its test ETH,
   *                   which has no value. It is not the API relayer.
   *  - "injected":    the user's own browser wallet pays the test network fee
   */
  relay: (import.meta.env.VITE_EXIT_RELAY as string | undefined) ?? (chainId === 31337 ? 'local-key' : 'injected'),
  localRelayerKey: import.meta.env.VITE_EXIT_LOCAL_RELAYER_KEY as `0x${string}` | undefined,
  testnetRelayerKey: import.meta.env.VITE_EXIT_TESTNET_RELAYER_KEY as `0x${string}` | undefined,
};
