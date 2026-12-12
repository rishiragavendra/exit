import { serve } from '@hono/node-server';
import { loadDotEnv } from './load-dotenv';
import { bootstrap } from './bootstrap';

loadDotEnv();

const { app, deps } = await bootstrap();
const server = serve({ fetch: app.fetch, port: deps.env.PORT, hostname: '127.0.0.1' }, (info) => {
  deps.log.info('api.listening', {
    url: `http://127.0.0.1:${info.port}`,
    chainId: deps.env.CHAIN_ID,
    db: deps.db.kind,
    relayer: deps.chain.relayer.account.address,
  });
});

const shutdown = async () => {
  server.close();
  await deps.db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
