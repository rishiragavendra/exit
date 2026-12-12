# Architecture

Three deployable apps, three shared packages, four contracts, one financial source of truth (the chain).

```
 ┌──────────────── Main app (app origin, e.g. app.localhost / exit-proof-wallet.vercel.app) ───────────────┐
 │ React PWA · both themes · APP passkey (rpId = app host) · signs UserOps on device                        │
 │   reads balance / keys / limits / proof / recovery DIRECTLY from chain RPC (viem)                       │
 │   calls /api (same origin) for OTP, sessions, attestations, gas relay, notifications, activity labels   │
 └──────────────┬──────────────────────────────────────────────────────────────────────────┬───────────────┘
                │ same-origin /api                                                          │ popup + postMessage(pubkey)
 ┌──────────────▼───────────────┐                                         ┌─────────────────▼──────────────┐
 │ API (Hono, one process)      │                                         │ Exit Portal (exit origin)       │
 │ synthetic OTP + sessions     │                                         │ vanilla TS · EXIT passkey       │
 │ verifier: EIP-712 claim /    │                                         │ (rpId = exit host) · ABIs and   │
 │   recovery attestations      │                                         │ addresses vendored at build ·   │
 │ relayer: handleOps, factory, │                                         │ NEVER calls the API             │
 │   finalize, demo deposits    │                                         │ own submission route:           │
 │ DB: PGlite (local) / Postgres│                                         │  local relayer key (anvil only) │
 └──────────────┬───────────────┘                                         │  or the user's browser wallet   │
                │ handleOps / reads                                        └─────────────────┬──────────────┘
 ┌──────────────▼──────────────────────────────────────────────────────────────────────────▼──────────────┐
 │ Chain (anvil 31337 locally · Base Sepolia 84532)                                                          │
 │ EntryPoint v0.6 · ExitAccountFactory → EIP-1167 clones of ExitAccount · ClaimEscrow · MockUSDC           │
 └──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Trust boundaries

| Boundary | Authoritative for | Cannot do |
|---|---|---|
| Device authenticator | Private keys, user verification (biometric stays on device) | Nothing without the user's gesture |
| ExitAccount contract | Funds, key roles, daily limits, proof freshness, recovery timelock, quarantine | Upgrade itself (no proxy admin, no owner) |
| ClaimEscrow | Escrowed payments, cap, claim/cancel/refund exclusivity | Release without verifier attestation bound to recipient |
| API verifier key | Attesting "this phone + link secret matches" and "start recovery for this phone's wallet" | Move funds, sign UserOps, finalize recovery early, add keys |
| API relayer key | Paying gas; calling public functions | Anything the account's validation rejects |
| Exit Portal | Nothing; it is a static client | Depend on the API, DB, or app session |

## Key contract rules (ExitAccount)

- **Signature format.** `abi.encode(keyIndex, abi.encode(WebAuthnAuth))`. It is verified with
  base/webauthn-sol v1.0.0 (RIP-7212 precompile first, FreshCryptoLib fallback), with `requireUV = true`.
- **Validation (role gate).** An APP key may call only `executeApp`, `addExitKey`, `cancelRecovery` and
  `cancelPendingExitKey`. An EXIT key may call anything. Validation reads only the account's own storage
  and never `block.timestamp`, so it stays compatible with ERC-7562 bundlers.
- **`executeApp` (execution-time policy).**
  - Allowed calls: `token.transfer`, `token.approve(escrow, …)`, and escrow calls. Native value must be 0.
  - Every outflow (transfer, or approve to escrow) counts against the rolling daily limit.
  - It is paused while a recovery is pending.
- **Limits.**
  - `dailyLimit = pending recovery ? 0 : proofFresh ? 250 : 25` (in test USDC).
  - `proofFresh` means an EXIT key exists, `lastProofAt ≠ 0`, and the proof is younger than `proofTtl` (90 days).
- **Adding the Exit Key.**
  - `addExitKey` is instant while the balance is at or below 25 USDC; otherwise it is timelocked by
    `exitAddDelay`, then `finalizeExitKey` can be called by anyone.
  - Only one EXIT key can exist.
- **Recovery.**
  - `startRecovery(x, y, deadline, verifierSig)` sets up a pending request after `recoveryDelay`.
  - The pending request can be cancelled by an APP or EXIT key.
  - `finalizeRecovery()` can be called by anyone after the delay. It quarantines all APP keys, adds the
    new key and resets the proof.
- **Proof resets.** Any key change (new APP key, key removal, Exit Key added, recovery) resets the proof,
  which drops the limit back to the starter amount.

## Gas: self-relay instead of a paymaster

UserOperations use `maxFeePerGas = maxPriorityFeePerGas = 0`, so the account's required prefund is 0. A
relayer EOA calls `EntryPoint.handleOps([op], beneficiary)` directly and pays the outer transaction's gas.
This is a supported way to submit to the EntryPoint (it is what bundlers do internally), and it removes
paymaster and bundler dependencies.

- The main app uses the API relayer.
- The Exit Portal uses its own route:
  - a separate local key on anvil, or
  - on Base Sepolia, any injected browser wallet that holds test ETH.

## Data

- **Chain:** balances, keys, limits, proof, escrow, recovery. This is the source of truth.
- **DB:** small metadata tables.
  - `users`: phone and account metadata, plus the everyday credential's public key.
  - `sessions`: token hashes.
  - `otp_challenges`: HMAC'd codes.
  - `notifications`: deduplicated chain events.
  - `payment_intents`: idempotency.
  - `rate_limits`.
- Balances are never stored in the database.

## Repository map

See the tree in [README](../README.md). Dependency direction:

- `web` → `ui`, `sdk`, `config`
- `exit` → `sdk`, `config` (plus `ui`, for CSS and artwork only)
- `api` → `sdk`, `config`
- `sdk` → `config`
