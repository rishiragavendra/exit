# API reference

All routes live under `/api` and return JSON. Errors use `{ "error": { "code", "message", "details"? }, "requestId" }`.

**Writes** (POST) must include the `x-exit-client: web` header. If the browser sends an `Origin`, it must be
`APP_ORIGIN` or one of the `EXTRA_ORIGINS`.

**Sessions** use an HttpOnly, SameSite=Strict cookie: `__Host-exit_session` over HTTPS, `exit_session` locally.

**Every response** carries `cache-control: no-store`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | – | DB, RPC, contracts deployed, verifier matches deployment, relayer balance. 503 if unhealthy |
| GET | `/api/config` | – | Public runtime config: chain, RPC, deployment, origins, demo flags |
| POST | `/api/auth/otp/request` | – | `{phone}` → `{challengeId, expiresAt, phone, testCode, delivery:"synthetic"}`. Synthetic numbers only (+91 90000 xxxxx). 15 s resend cooldown; 6 per phone and 40 per IP per 10 min |
| POST | `/api/auth/otp/verify` | – | `{challengeId, code}` → `{user}` + session cookie. 5 attempts; single use; 5 min expiry |
| GET | `/api/auth/me` | – | `{user}` or `{user:null}` |
| POST | `/api/auth/profile` | session | `{displayName}` |
| POST | `/api/auth/logout` | – | Clears the session |
| POST | `/api/wallet` | session | `{credentialId, x, y, displayName?}`. Creates the account via the factory (idempotent per key). Returns 409 if the phone already has a different wallet |
| POST | `/api/wallet/sync` | wallet | After a recovery finalizes, promotes the pending key to the recorded everyday key |
| POST | `/api/wallet/recipients/lookup` | session | `{phone}` → `{registered, account, displayName, masked, isSelf}` |
| GET | `/api/claims/:claimId/meta` | – | `{senderLabel}` |
| POST | `/api/claims/attest` | wallet | `{claimId, linkSecret}`. Checks `keccak(phone‖secret) == idHash` on chain and that the claim is open and unexpired. Returns an EIP-712 `ClaimRelease(claimId, recipient, deadline)` |
| POST | `/api/claims/demo-send` | – | `{phone, amount}`. The demo sender deposits test USDC for a synthetic number and returns the claim link. Disabled if `DEMO_SENDER=false` |
| POST | `/api/sponsor/userop` | wallet | `{intentId, userOp}`. Relays an APP-signed v0.6 op (own account only, APP selectors only, zero fees, capped gas). Simulates first. Idempotent per `intentId` |
| GET | `/api/sponsor/userop/:intentId` | wallet | Submission status |
| POST | `/api/recovery/request` | wallet + OTP ≤ 10 min | `{credentialId, x, y}`. The verifier signs `Recovery(account, x, y, nonce, deadline)` and the relayer calls `startRecovery` |
| POST | `/api/recovery/finalize` | wallet | `{which: "recovery" \| "exit-key"}`. Pays gas for the public finalize call after the delay, measured in chain time |
| GET | `/api/notifications` | session | Syncs new chain events into notifications, then lists them |
| POST | `/api/notifications/read-all` | session | – |
| GET | `/api/activity` | session | Token movements with human labels (names payment-link senders and recipients) |

**What the API can never do:** sign for a user, bypass an account's limits or roles, finalize a recovery
early, or move escrowed funds without the recipient account calling `claim` itself.
