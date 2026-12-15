# Test report

All results below come from real runs on the build machine (Windows 11, Node 22.21, Foundry 1.10.1,
Microsoft Edge via Playwright 1.56.1) on 12 Dec 2026. Raw logs are in [`docs/test-logs/`](test-logs/).
Re-run everything with `windows\test.bat`; add `--e2e` while `windows\run.bat` is running.

| Suite | Command | Result | Log |
|---|---|---|---|
| Contracts: unit, fuzz (256 runs) and invariants (64×32) | `forge test` (in `contracts/`) | **31 / 31 passed** | `contracts-forge-test.log` |
| SDK unit | `vitest run` (packages/sdk) | **9 / 9 passed** | `sdk-unit.log` |
| API integration against a fresh anvil chain | `vitest run` (apps/api) | **12 / 12 passed** | `api-integration.log` |
| Strict TypeScript, 6 packages, plus secret scan | `node scripts/lint.mjs` | **pass** | `lint-typecheck.log` |
| Production builds (main PWA + Vercel function, Exit Portal) | `node scripts/build-vercel.mjs web` / `exit` | **pass** | `build-vercel-*.log` |
| Vercel output smoke test (bundled function over the Postgres wire protocol) | `node scripts/verify-vercel-output.mjs` | **8 / 8 checks** | `verify-vercel-output.log` |
| Browser E2E (Edge, virtual WebAuthn authenticator) | `npx playwright test -c tests/playwright.config.ts` | **2 / 2 passed** | `e2e-browser.log` |
| APK structure | `apksigner verify`, `aapt2 dump badging` | **valid v2 signature, package `com.exitproof.wallet`** | see BUILD_REPORT |
| **Clean-room ZIP check** | Unzip `EXIT_Complete_Project.zip` into an empty folder, then `setup.mjs`, `forge test`, `windows\run.bat`, `/api/health`, and the Playwright suite | **setup ok · 31/31 contracts · health ok · 2/2 E2E** | this file |

## What the tests prove

**Contracts** (`contracts/test`). Every test drives the real EntryPoint v0.6 with real P-256 WebAuthn
signatures (Foundry `signP256`).

- **Role gating.**
  - An APP key cannot call `execute`, `proveExit`, arbitrary targets, or `approve` to anything other than the escrow.
  - User verification is required.
  - A wrong key is rejected.
- **Limits and proof.**
  - Starter limit of 25/day, with rollover the next day.
  - The drill moves no funds and raises the limit to 250.
  - The proof expires exactly at its TTL.
  - Any key change resets the proof.
  - Fuzz: an APP key never exceeds the daily limit.
- **Exit Key.**
  - Added instantly at or below the cap; timelocked above it.
  - The pending add is cancellable.
  - Only one Exit Key is allowed.
  - The Exit Key can withdraw everything.
- **Recovery.**
  - Pauses APP payments while the EXIT key keeps working.
  - Can be cancelled.
  - Attestation forgery, replay and expiry are rejected.
  - Finalizing quarantines old APP keys and resets the proof; the new key works.
- **Escrow.**
  - A small claim succeeds before backup; a large claim waits for backup and is never split.
  - The attestation is bound to the claim and the recipient.
  - Only factory accounts can claim.
  - Claim, cancel and refund are mutually exclusive; refund works only after expiry; claim IDs cannot be duplicated.
  - APP deposits count against the limit.
  - Factory wiring happens once.
  - Fuzz: the cap holds.
  - Invariants: escrow balance equals total open claims, value is conserved, each claim pays out at most once.

**API integration** (`apps/api/test/api.test.ts`). A fresh anvil chain and fresh contract deployment, with
software P-256 keys producing browser-format WebAuthn assertions:

1. Health checks pass.
2. OTP lifecycle: only synthetic numbers, cooldown, attempt counter, single use, session cookie.
3. CSRF and auth guards.
4. Wallet creation is idempotent, and a duplicate wallet for the same phone is refused.
5. A receive-first 20 USDC claim; a wrong link secret is refused; a second claim is refused.
6. A 100 USDC claim fails on chain (`BackupRequired`) before backup.
7. The relay refuses EXIT-key operations and foreign accounts; intents are idempotent.
8. The daily limit is enforced on chain, with a plain-language reason.
9. The Exit Key is added via the relay; the Recovery Drill is submitted **without the API**; the limit becomes 250.
10. The large claim succeeds; notifications and activity labels are correct.
11. Recovery: request, payments paused, cancel, request again, time travel, finalize, quarantine,
    sync, then the new key pays.
12. **KILL THE APP:** the Exit Key withdraws the full balance through an independent relayer.

**Browser E2E** (`tests/e2e`):

- `01-mobile-a11y`: a 390×844 touch viewport with reduced motion.
  - No horizontal overflow; bottom navigation instead of the sidebar; theme switch on the dashboard.
  - Keyboard focus works; animations are disabled under reduced motion.
  - Every visible control has an accessible name.
- `02-kill-the-app`: the full demo through real UI clicks.
  - Theme switch without reload; theme switching preserves phone and OTP input.
  - Passkey creation on `app.localhost`.
  - A ₹1,690 claim.
  - Backup passkey created in a popup on **`exit.localhost`** (a different relying party, asserted).
  - `addExitKey` confirmation, then the drill in the portal popup, after which the app sees "Backup
    verified" and 250 USDC.
  - A ₹500 payment link to a new number.
  - `kill-demo` stops the app and API.
  - A fresh tab on the Exit Portal: unlock with the backup passkey, withdraw, then "Withdrawal confirmed".

## Bugs found by the tests and fixed during the build

- viem caches `getBlockNumber()` for about 4 s, so notification sync skipped fresh blocks. Uncached reads
  are now used everywhere.
- solady's ERC-20 `Transfer` event names its field `amount`, not `value`, so incoming-payment
  notifications and activity were empty. Fixed.
- PGlite did not bind the array parameter in `ANY($1)` the way I expected. Explicit placeholders are now used.
- After a successful payment the result screen showed a blank amount because the draft had been
  cleared. The sent amount is now kept.
- ₹500 → USDC rounded down, so the result showed ₹499.99. Conversion now rounds up by at most 1
  micro-USDC so the typed rupee amount round-trips exactly (unit-tested).
- There was no theme switch on the mobile dashboard. Added.
- Visual fixes: badge wrapping, sidebar overflow, and a hero crop that included text.

## Not tested here (needs your accounts or hardware)

- Deployment on vercel.com, Neon and Base Sepolia (no accounts or funded keys available to this build).
- A physical Android or iOS device, the TWA runtime, and real platform authenticators (Windows Hello was
  not exercised; the virtual authenticator was).
- A public ERC-4337 bundler (the design is bundler-compatible, but EXIT self-relays `handleOps`).
- Visual regression is judged by side-by-side screenshots (`tests/screenshots/`), not pixel diffs.
