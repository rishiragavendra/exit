import { Hono } from 'hono';
import { formatEther } from 'viem';
import { DEMO_INR_PER_USDC_PAISE, getChain } from '@exit/config';
import type { AppEnv } from '../context';

export const systemRoutes = new Hono<AppEnv>()
  .get('/health', async (c) => {
    const deps = c.get('deps');
    const checks: Record<string, unknown> = {};
    let ok = true;
    try {
      await deps.db.query('SELECT 1');
      checks.database = { ok: true, engine: deps.db.kind };
    } catch (e) {
      ok = false;
      checks.database = { ok: false, error: String(e).slice(0, 200) };
    }
    try {
      const [chainId, block] = await Promise.all([deps.chain.publicClient.getChainId(), deps.chain.publicClient.getBlockNumber({ cacheTime: 0 })]);
      const code = await deps.chain.publicClient.getCode({ address: deps.chain.deployment.factory });
      const deployed = !!code && code !== '0x';
      const relayerBal = await deps.chain.publicClient.getBalance({ address: deps.chain.relayer.account.address });
      const verifierMatches = deps.chain.verifier.address.toLowerCase() === deps.chain.deployment.verifier.toLowerCase();
      const chainOk = chainId === deps.chain.chainId && deployed && verifierMatches && relayerBal > 0n;
      if (!chainOk) ok = false;
      checks.chain = {
        ok: chainOk,
        chainId,
        expectedChainId: deps.chain.chainId,
        block: block.toString(),
        contractsDeployed: deployed,
        verifierMatchesDeployment: verifierMatches,
        relayer: { address: deps.chain.relayer.account.address, balanceEth: formatEther(relayerBal) },
      };
    } catch (e) {
      ok = false;
      checks.chain = { ok: false, error: 'RPC unreachable', detail: String(e).slice(0, 200) };
    }
    return c.json({ ok, service: 'exit-api', checks }, ok ? 200 : 503);
  })
  /** Public, non-secret runtime configuration for the main web app. */
  .get('/config', (c) => {
    const deps = c.get('deps');
    const d = deps.chain.deployment;
    const chain = getChain(deps.chain.chainId);
    return c.json({
      chainId: deps.chain.chainId,
      chainLabel: chain.label,
      rpcUrl: deps.env.CHAIN_ID === 31337 ? chain.rpcUrl : deps.env.RPC_URL.split(',')[0],
      explorerUrl: chain.explorerUrl ?? null,
      appOrigin: deps.env.APP_ORIGIN,
      exitOrigin: deps.env.EXIT_ORIGIN,
      demoSender: deps.env.DEMO_SENDER,
      inrRatePaise: DEMO_INR_PER_USDC_PAISE.toString(),
      relayer: deps.chain.relayer.account.address,
      deployment: d,
    });
  });
