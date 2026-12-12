# Optional: run the EXIT API as a long-lived Node service (Render, Railway, Fly) instead of a Vercel function.
# Build from the repository root:  docker build -f apps/api/Dockerfile -t exit-api .
FROM node:22-alpine
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile --filter @exit/api... --ignore-scripts
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
# Set CHAIN_ID, RPC_URL, DATABASE_URL (or a persistent DATA_DIR volume), VERIFIER_PRIVATE_KEY,
# RELAYER_PRIVATE_KEY, SESSION_SECRET, APP_ORIGIN, EXIT_ORIGIN at runtime.
CMD ["node", "--import", "tsx", "apps/api/src/index.ts"]
