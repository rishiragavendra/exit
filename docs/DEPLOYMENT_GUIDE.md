# Deployment guide (Vercel + Base Sepolia)

The local stack (`windows\run.bat`) needs nothing here. This guide puts EXIT on the internet so phones can use it.

You will create **two Vercel projects from the same repository**:

| Project (suggested name) | Root directory | Serves | Domain used by the prebuilt APK |
|---|---|---|---|
| `exit-proof-wallet` | repository root | main PWA + `/api` Node function | `https://exit-proof-wallet.vercel.app` |
| `exit-proof-backup` | `apps/exit` | independent Exit Portal (static) | `https://exit-proof-backup.vercel.app` |

The two hosts **must differ**: each is a separate passkey relying party, which is what makes the backup
independent.

## 0. Requirements

- A GitHub account and a Vercel account (free tier is fine).
- Node.js 22 locally, with this repository unzipped. Run `windows\setup.bat` once.
- Base Sepolia test ETH from any public Base Sepolia faucet. It is free test ETH, never real money.

## 1. Testnet keys and contracts (one time, on your PC)

```powershell
node scripts/new-testnet-keys.mjs
```

This writes `.env.sepolia.local` (git-ignored) and prints four addresses. Fund the **deployer**, the
**API relayer** and the **portal relayer** with Base Sepolia ETH from a faucet. Then deploy:

```powershell
node scripts/deploy-contracts.mjs --network base-sepolia
```

This deploys MockUSDC, ClaimEscrow, the ExitAccount implementation and the factory, using the canonical
EntryPoint v0.6 at `0x5FF137D4…2789`. It records the addresses in `packages/config/src/deployments.json`
under `"84532"`. Commit that file: it contains public addresses only.

Use `--profile production` for 24h/48h delays. The default demo timings are 60 s for adding a backup
above the cap and 120 s for recovery.

## 2. Push to GitHub

Create a private repository and push the folder. `.env`, `.env.*.local`, keystores and build output are
git-ignored.

## 3. Vercel project A: main app + API

1. Vercel → *Add New → Project* → import the repository. **Root Directory:** repository root.
   **Framework preset:** Other. Build and install commands come from `vercel.json`.
2. *Storage* → *Create Database* → **Neon (Postgres)** → connect to this project. This sets `DATABASE_URL`.
3. *Settings → Environment Variables* (Production):

| Variable | Value |
|---|---|
| `CHAIN_ID` | `84532` |
| `RPC_URL` | `https://sepolia.base.org` (or your own Base Sepolia RPC URL) |
| `VERIFIER_PRIVATE_KEY` | from `.env.sepolia.local` |
| `RELAYER_PRIVATE_KEY` | from `.env.sepolia.local` |
| `SESSION_SECRET` | 64 random characters |
| `APP_ORIGIN` | `https://exit-proof-wallet.vercel.app` |
| `EXIT_ORIGIN` | `https://exit-proof-backup.vercel.app` |
| `DEMO_SENDER` | `true` (the relayer mints test USDC for demo payment links) |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | the Gmail address that sends the codes |
| `SMTP_PASS` | a Google **app password** for that Gmail (16 letters; mark it *Sensitive*) |
| `EMAIL_FROM` | optional, e.g. `EXIT Wallet <you@gmail.com>` |
| `VITE_CHAIN_ID` | `84532` |
| `VITE_EXIT_ORIGIN` | `https://exit-proof-backup.vercel.app` |
| `ANDROID_PACKAGE_ID` | `com.exitproof.wallet` (only if you ship the APK) |
| `ANDROID_CERT_SHA256` | `signingCertSha256` from `release/EXIT_Android.apk.json` |
| `VITE_APK_URL` | optional public URL of the APK to show on `/download` |

4. Deploy. Check `https://exit-proof-wallet.vercel.app/api/health`. It should return `"ok": true`, with
   `contractsDeployed: true`, `verifierMatchesDeployment: true` and `email.delivery: "smtp"`.

**Gmail app password:** sign in to the Gmail account → Google Account → *Security* → turn on
*2-Step Verification* → search *App passwords* → create one named "EXIT" → copy the 16 letters into
`SMTP_PASS`. Gmail sends about 500 emails a day from a personal account. Never commit this password.

## 4. Vercel project B: Exit Portal

1. Import the **same** repository again. **Root Directory:** `apps/exit`. Keep *Include source files
   outside of the Root Directory* enabled. `apps/exit/vercel.json` supplies the commands.
2. Environment variables:

| Variable | Value |
|---|---|
| `VITE_EXIT_CHAIN_ID` | `84532` |
| `VITE_APP_ORIGINS` | `https://exit-proof-wallet.vercel.app` |
| `VITE_EXIT_RELAY` | `testnet-key` (portal pays test gas itself; works on phones) or `injected` (user's browser wallet) |
| `VITE_EXIT_TESTNET_RELAYER_KEY` | the portal relayer key from `.env.sepolia.local` (**public by design**: test ETH only) |
| `VITE_EXIT_RPC_URL` | optional Base Sepolia RPC |

3. Deploy and open `https://exit-proof-backup.vercel.app`. It works with project A switched off. That is
   the point.

## 5. Use it on a phone

- Open `https://exit-proof-wallet.vercel.app` in Chrome (Android) or Safari (iOS). Passkeys are saved to
  Google Password Manager or iCloud Keychain.
- Or install `release/EXIT_Android.apk`, which opens the same site full-screen (see
  [ANDROID_BUILD.md](ANDROID_BUILD.md)). If you used different project names, rebuild it with
  `windows\build-apk.bat --host <your-app>.vercel.app`.

## Alternative API hosting

`apps/api/Dockerfile` runs the same API on Render, Railway or Fly. Set the same variables; use
`DATABASE_URL` or a persistent `DATA_DIR` volume. Keep it **same-origin** with the web app, because
session cookies are `SameSite=Strict`. For example, have the web host proxy `/api/*` to the API's URL
(a Vercel rewrite or your reverse proxy) instead of calling it cross-site.

## Verified vs not verified

- Verified locally: the Vercel Build Output is generated, and the bundled API function was exercised
  through the same `/api/*` → function routing against a real Postgres wire-protocol server
  (`node scripts/verify-vercel-output.mjs`, 8/8 checks).
- **Not verified:** an actual deployment to vercel.com, Neon, or Base Sepolia. Those need your accounts
  and funded keys, which this build did not have.
