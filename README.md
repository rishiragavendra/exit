# EXIT. Exit-Proof Wallet

**Your money. Always yours.** · *Don't just get in. Prove you can get out.*
Invisible complexity. Visible trust. Independent control.

EXIT is a beginner-friendly payment wallet (Code Relay 5.0, Web3 PS3, walletless onboarding) built on
ERC-4337 passkey smart accounts. You sign up with a phone number and your fingerprint, face or PIN. Then:

- **Independent Exit Key.** A second passkey on a *separate website* (the Exit Portal) that can withdraw
  everything even if this app and its server are gone.
- **Recovery Drill.** The Exit Key signs a real zero-value `proveExit()` operation and the contract emits
  `ExitProven`. The drill is rehearsed for real, not just written down as advice.
- **Proof-gated limits.** Everyday spending is capped at 25 test USDC/day until a fresh proof exists,
  then 250/day for 90 days. This is enforced by the contract, not the UI.
- **Phone = brake, not key.** A phone OTP can only start a delayed, cancellable new-phone request. When it
  completes, old keys are quarantined and the proof resets.
- **Receive-first claims.** People can pay a phone number into escrow; first claims up to 25 test USDC
  arrive before backup exists, and larger ones wait for backup (never split).

> Testnet / local chain only. Test USDC has no value. Sign-in uses a real one-time code sent to your
> email; phone numbers are in test mode (any number, no SMS).
> Not audited. No real money, KYC, UPI or bank settlement.

## Quick start (Windows 11)

1. Install **Node.js 22 LTS** (https://nodejs.org). Chrome or Edge recommended.
2. Unzip, then double-click **`run.bat`**.
   First run: it installs locked dependencies, creates `.env`, downloads Foundry's `anvil` into `.tools/`
   (official release, checksum verified), starts a local chain, deploys the contracts, the API, the app
   and the Exit Portal.
3. Open **http://app.localhost:5173** → *Get started* → your email → the code (shown on screen locally
   unless you fill the `SMTP_*` settings in `.env`) → any phone number (test mode) → create your passkey → *Get a test payment* → claim → *Safety Centre* → *Set up backup* →
   *Check backup*.
4. **Kill the app:** run `kill-demo.bat` (stops only the app + API), open **http://exit.localhost:5174**,
   *Continue with emergency access* → *Withdraw funds*.

`stop.bat` stops everything this project started. `doctor.bat` checks your setup. `test.bat` runs the
test suites. Full walkthrough: [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md).

## What's in the box

```
apps/web     React + Vite PWA, both themes (Obsidian Vault / Lunar Finance)      → Vercel
apps/exit    Independent Exit Portal (vanilla TS, own origin, never calls the API) → separate Vercel project
apps/api     One Hono service: synthetic OTP, sessions, attestations, gas relay   → Vercel function / Node
packages/sdk     passkeys, WebAuthn→contract encoding, v0.6 UserOps, relay, formatting
packages/ui      design tokens, both themes, components, original artwork (WebP)
packages/config  chains, deployed addresses, ABIs, policy parameters
contracts/   ExitAccount, ExitAccountFactory, ClaimEscrow, MockUSDC + Foundry tests
android-twa/ Trusted Web Activity packaging (Bubblewrap) → release/EXIT_Android.apk
scripts/     run/stop/doctor/setup, deploy, Vercel + APK builds, kill-demo, zip
tests/e2e    Playwright "KILL THE APP" browser test (virtual WebAuthn authenticator)
docs/        architecture, API, threat model, design system, reports, guides
```

## Deploy

- **Vercel (web + API in one project, Exit Portal in another):** [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)
- **Android APK (TWA of the deployed PWA):** [docs/ANDROID_BUILD.md](docs/ANDROID_BUILD.md)

## Reports

[Security](docs/SECURITY_REPORT.md) · [Tests](docs/TEST_REPORT.md) · [Build](docs/BUILD_REPORT.md) ·
[Architecture](docs/ARCHITECTURE.md) · [API](docs/API_REFERENCE.md) · [Threat model](docs/THREAT_MODEL.md) ·
[Design system](docs/DESIGN_SYSTEM.md)

## Honest limits

- Prototype; contracts are tested but **not audited**.
- The API's verifier key can attest claims and start (not complete) recoveries; see the threat model.
- Passkeys synced to one cloud account can be lost together; the app tells users to keep the backup separate.
- Base Sepolia needs your own funded testnet keys (deploy + relay). Real phone devices were not tested here.
