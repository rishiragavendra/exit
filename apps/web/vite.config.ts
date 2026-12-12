import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Local development serves the app on http://app.localhost:5173 so its passkeys are bound to the
// relying party "app.localhost", separate from the Exit Portal's "exit.localhost".
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../../', '');
  const apiTarget = env.API_PROXY_TARGET || `http://127.0.0.1:${env.PORT || 8787}`;
  return {
    plugins: [react()],
    envDir: '../../',
    envPrefix: 'VITE_',
    server: {
      host: '127.0.0.1',
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      allowedHosts: ['app.localhost', 'localhost', '127.0.0.1', '.localhost'],
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false, xfwd: true },
      },
    },
    preview: {
      host: '127.0.0.1',
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      allowedHosts: ['app.localhost', 'localhost', '127.0.0.1', '.localhost'],
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false, xfwd: true },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: { viem: ['viem'], react: ['react', 'react-dom', 'react-router-dom'] },
        },
      },
    },
  };
});
