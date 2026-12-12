import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Writes integrity-manifest.json next to the build: the chain, contract addresses and SHA-256 of
 * every emitted file, so anyone can check a mirrored copy of the portal against the original.
 */
function integrityManifest(chainId: number): Plugin {
  return {
    name: 'exit-integrity-manifest',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const deployments = JSON.parse(readFileSync(join(__dirname, '../../packages/config/src/deployments.json'), 'utf8'));
      const files: Record<string, string> = {};
      for (const [name, item] of Object.entries(bundle)) {
        const content = item.type === 'chunk' ? item.code : item.source;
        files[name] = createHash('sha256').update(content).digest('hex');
      }
      this.emitFile({
        type: 'asset',
        fileName: 'integrity-manifest.json',
        source: JSON.stringify({ app: 'exit-portal', chainId, deployment: deployments[String(chainId)] ?? null, builtAt: new Date().toISOString(), sha256: files }, null, 2),
      });
    },
  };
}

// Local development serves the portal on http://exit.localhost:5174: a different relying party
// ("exit.localhost") from the main app ("app.localhost").
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../../', '');
  const chainId = Number(env.VITE_EXIT_CHAIN_ID || env.VITE_CHAIN_ID || 31337);
  return {
    envDir: '../../',
    envPrefix: 'VITE_',
    plugins: [integrityManifest(chainId)],
    server: {
      host: '127.0.0.1',
      port: Number(env.EXIT_PORT || 5174),
      strictPort: true,
      allowedHosts: ['exit.localhost', 'localhost', '127.0.0.1', '.localhost'],
    },
    preview: {
      host: '127.0.0.1',
      port: Number(env.EXIT_PORT || 5174),
      strictPort: true,
      allowedHosts: ['exit.localhost', 'localhost', '127.0.0.1', '.localhost'],
    },
    build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
  };
});
