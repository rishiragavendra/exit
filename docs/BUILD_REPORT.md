# Build report

Build machine: Windows 11, Node.js 22.21.0, pnpm 10.34.10 (via npx), Foundry 1.10.1, Android SDK
(build-tools 36.0.0), Eclipse Temurin JDK 17.0.21 for Gradle. Date: 12 Dec 2026.

## Artifacts

| Artifact | Status | Details |
|---|---|---|
| `release/EXIT_Complete_Project.zip` | **built** | Full source, `pnpm-lock.yaml`, docs, compiled contract artifacts, vendored Solidity libs, test logs, screenshots. Excludes `node_modules`, builds, `.env`, keys and local data. SHA-256 in `release/SHA256SUMS.txt` |
| `release/EXIT_Android.apk` | **built: DEBUG** | Trusted Web Activity for `https://exit-proof-wallet.vercel.app`. Package `com.exitproof.wallet`, version 1.0.0, min SDK 24, target SDK 36, about 5.1 MB. Signed with the Android **debug** key (v2 scheme verified by `apksigner`). Details in `release/EXIT_Android.apk.json` |
| Main PWA (`apps/web/dist`) | **built** | Vite 7 production build: JS 380 kB + viem 286 kB + React 105 kB (124 + 92 + 35 kB gzip), CSS 33 kB |
| API Vercel function (`.vercel/output/functions/api.func`) | **built** | esbuild ESM bundle (1.85 MB), Node 22 runtime, routes `/api/*` |
| Exit Portal (`apps/exit/dist`) | **built** | 391 kB JS (123 kB gzip), no framework, plus `integrity-manifest.json` |
| Contracts (`contracts/out` → `contracts/deployments/artifacts`) | **built** | solc 0.8.23, optimizer 200 runs. Runtime sizes: ExitAccount 17,183 B; ClaimEscrow 4,861 B; Factory 1,244 B; MockUSDC 2,366 B (all under the 24,576 B limit) |
| Local deployment (chain 31337) | **deployed by `windows\run.bat`** | Deterministic addresses in `packages/config/src/deployments.json` |
| Base Sepolia deployment | **not performed** | Needs your funded testnet keys: `node scripts/deploy-contracts.mjs --network base-sepolia` |
| Live Vercel deployment | **not performed** | Needs your Vercel account. Output is verified locally (`verify-vercel-output.mjs`, 8/8) |
| Signed release APK | **not produced** | No release keystore available. Use `windows\build-apk.bat --release` with your own keystore |

## Pinned versions

**Frontend:** React 19.2.9, React Router 7.18.7, Vite 7.3.8, TypeScript 5.9.3, viem 2.58.13,
@fontsource-variable/manrope 5.3.2.

**API:** Hono 4.13.24, @hono/node-server 2.1.11, zod 4.6.7, postgres.js 3.4.11, PGlite 0.6.3.

**Contracts:**
- base/webauthn-sol v1.0.0
- solady v0.1.9
- eth-infinitism/account-abstraction v0.6.0 (EntryPoint v0.6)
- OpenZeppelin 4.9.6

**Tooling:** vitest 4.1.12, Playwright 1.56.1 (Edge channel), esbuild 0.25.12, sharp 0.35.6,
@bubblewrap/core 1.28.1 (Gradle 8.11.1, AGP 8.9.1).

## Reproduce

```powershell
.\setup.bat
```
Installs dependencies, creates `.env`, and fetches anvil.

```powershell
.\build-web.bat
```
Builds the PWA, the Exit Portal and the Vercel outputs.

```powershell
.\test.bat
```
Runs the contract, SDK and API tests, plus the typecheck.

```powershell
.\build-apk.bat --host your-app.vercel.app
```
Builds the Android APK (needs the Android SDK; fetches JDK 17 if needed).

```powershell
node scripts\make-zip.mjs
```
Writes `release/EXIT_Complete_Project.zip`.

## Deviations from the blueprint and the master prompt

| Item | Deviation | Why |
|---|---|---|
| "Coinbase Smart Wallet fork" | `ExitAccount` is a new account that follows the Coinbase design (passkey owners by index, webauthn-sol verification, v0.6) instead of a patched fork | Coinbase's MultiOwnable lets any owner add owners instantly. Role-gated, timelocked keys needed different ownership logic; patching it would have left dead code paths |
| Bundler + paymaster | Self-relay: zero-fee v0.6 ops submitted directly to `EntryPoint.handleOps` by a relayer EOA | Removes third-party API keys and paymaster deposits; works identically on anvil and Base Sepolia. Validation stays ERC-7562-compatible for a future bundler |
| API on Railway/Render | API runs as a Vercel function in the same project (same origin), with an optional Dockerfile for Render/Railway | You asked for a Vercel-deployable ZIP; same-origin keeps cookies `SameSite=Strict` |
| One DB engine | PGlite locally (zero install) and Postgres via `DATABASE_URL` in hosting; the same SQL and migrations | Vercel has no persistent disk; local run needs no Docker |
| 3 tables (+ optional intents) | 5 tables + `rate_limits`: `users`, `sessions`, `otp_challenges`, `notifications`, `payment_intents` | Account lookup needs phone → account metadata; rate limits must hold across serverless instances |
| Android APK "required" | Delivered as a **debug-signed** TWA pointing at the default Vercel host | A TWA must point at a deployed HTTPS origin, and no release keystore existed. Rebuild with your host in one command |
| UI from PDF mockups | Recreated as real components; artwork cropped from the original concept boards; no 3D runtime | Lean blueprint: pre-rendered art, no Three.js |
| Exit Portal relay on Base Sepolia | `injected` (the user's wallet) or the opt-in `testnet-key` (a public throwaway test key) | A phone browser has no injected wallet; the test key keeps the portal independent of the API |
| Real device / Windows Hello | Not exercised; a Chromium virtual authenticator was used in E2E | Automated environment |
