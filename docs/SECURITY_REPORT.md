# Security report

Status: **testnet prototype, not audited.** This report covers what was implemented, checked and left
open. Automated testing and self-review are not a substitute for an independent smart-contract audit.

## Review performed

- **Manual review** of all custom code:
  - the 4 contracts;
  - the API (auth, sessions, OTP, attestations, relay filter, rate limits, logging);
  - the SDK signing paths;
  - the web signing flows;
  - Exit Portal DOM rendering and postMessage handling.
- **Contract testing:** 31 Foundry tests, including fuzz tests and escrow invariants (see TEST_REPORT).
- **Dependency audit** (`pnpm audit`):
  - *Shipped code:* initially 2 issues (zod < 4.6.6 memory exhaustion, high; `@hono/node-server`
    `serveStatic` path decoding, moderate, a feature not used here). Both were fixed by upgrading to zod
    4.6.7 and `@hono/node-server` 2.1.11. **`pnpm audit --prod` now reports no known vulnerabilities.**
  - *Dev and build tooling:* critical tinypool was fixed by moving to vitest 4.1.12, and sharp was
    upgraded to 0.35.6.
  - *Residual dev-only advisories:* node-tar, extract-zip (no patched release), glob, minimatch and
    file-type, all pulled in by `@bubblewrap/core`. They only run on the developer machine while
    generating the Android project from Bubblewrap's own template. They are not in the web app, API
    bundle or APK.
- **Secret hygiene.**
  - `.env`, `.env.*.local`, keystores, logs and build output are git-ignored and excluded from the ZIP.
  - `scripts/lint.mjs` fails on any 32-byte key literal other than Foundry's four public anvil development keys.
  - Those anvil keys are refused on public networks by the deploy script.

## Controls implemented

| Area | Control |
|---|---|
| Authorization | Contract-level role gate in `validateUserOp`; execution-time policy in `executeApp`; no admin, upgrade or pause path; implementation locked; one-shot escrow wiring |
| Signatures | WebAuthn with UV required; low-s enforced; nonce, chain and EntryPoint bound via the v0.6 UserOp hash; EIP-712 attestations with nonce or claim binding plus deadline |
| Money math | Integers in token units (6 decimals) everywhere; strict parsers; INR display only, at a disclosed fixed rate |
| Recovery | OTP can only *start* a request; on-chain delay; APP payments paused; EXIT unaffected; APP or EXIT can cancel; finalize quarantines old keys and resets the proof |
| Escrow | No phone on chain (`keccak(phone‖secret)`); secret only in the URL fragment; capped claims require an Exit Key; claim, cancel and refund are mutually exclusive |
| API | zod validation on every input; 64 KB body limit; DB-backed rate limits; HttpOnly SameSite=Strict cookies (`__Host-` over HTTPS); custom-header and Origin CSRF guard; HMAC'd OTP codes with timing-safe compare; step-up OTP (≤ 10 min) for recovery; idempotent relay intents; relay filter (own account, APP selectors, zero fees, capped gas, simulation first); secure headers; `no-store`; redacted JSON logs (phones masked; keys, secrets and attestations removed); generic 500s |
| Web | React escaping; strict CSP with a hashed inline script; `frame-ancestors 'none'`; service worker caches only the static shell (never `/api` or RPC, never queues signed transactions); chain-derived security status only |
| Exit Portal | No API or DB dependency; build-time vendored config plus `integrity-manifest.json`; `textContent`-only DOM; postMessage sent only to configured app origins and only when the opener is present; the unlocked credential is verified locally against the on-chain EXIT key before anything is signed |

## Residual risks (accepted for the prototype)

1. **Verifier key compromise** (API server).
   - It can attest claims for a phone it controls if it also obtains a link secret.
   - It can start fraudulent recoveries; these complete after the delay unless the user cancels.
   - Mitigations: the delay, notifications, and cancellation by the APP or EXIT key.
2. **Stolen Exit Key = full control.** This is by design for an emergency exit.
3. **Correlated passkey loss** through a single synced cloud account. The user is warned.
4. **Relayer availability.**
   - If the API relayer stops, users fall back to the Exit Portal route.
   - On Base Sepolia, the optional portal "testnet-key" route embeds a throwaway test key in the public
     bundle. Its test ETH can be drained by anyone. It has no value, but the route can be denied.
5. **Phone-registration enumeration** for signed-in users (rate limited).
6. **Gas griefing of the relay.** Daily limits are enforced during execution, not validation (which keeps
   validation bundler-compatible). A signed operation that breaks the limit is rejected on chain without
   moving funds, but the relayer still pays its gas. The per-user relay rate limit (40 per hour) bounds this.
7. **Not production security:** no audit, no formal verification, no real KYC/SMS, no monitoring or
   alerting stack, and no key management service (keys sit in environment variables).

## Reporting

See [SECURITY.md](../SECURITY.md).
