# Threat model

Scope: the testnet prototype as built. Assets are test USDC in accounts and escrow, and control of
accounts. Synthetic identities only.

| # | Threat | Mitigation in code | Residual risk |
|---|---|---|---|
| T1 | Main app or API goes down | The Exit Portal is a static app on another origin. It uses build-time ABIs and addresses, reads the chain directly, and submits through its own route. Tested end-to-end with the app and API stopped | Needs a reachable RPC and a funded submission route (local key, or the user's browser wallet on testnet) |
| T2 | Exit domain disappears | Documented: passkeys are bound to the RP ID, so a mirror on another domain cannot use the credential. The build publishes `integrity-manifest.json` | Losing the exit domain loses that exit path |
| T3 | Both passkeys sync to one cloud account | The UI warns in Safety Centre and during backup setup, and recommends a separate device or security key | Correlated loss is possible |
| T4 | Stolen everyday (APP) key | Daily limit (25, or 250 with fresh proof). Allowed calls only (no approve except to escrow, no arbitrary targets, no native value). Cannot prove exit, cannot remove keys. Exit Key add is timelocked above 25 USDC and cancellable | A thief can spend up to today's remaining limit |
| T5 | Stolen Exit Key | Broad authority by design (it is the emergency exit) | High. Protect it; the drill reveals whether you still hold it |
| T6 | Compromised OTP verifier key | It can only *start* a delayed recovery (cancellable by APP or EXIT keys; payments pause, EXIT keeps working). Claim attestations are bound to (claim, recipient account, deadline) and still require the link secret's `idHash` match, which is checked off-chain | A verifier that also intercepts a claim link could redirect that one claim. If nobody cancels, a fraudulent recovery completes after the delay |
| T7 | Compromised relayer key | The relayer can only submit what accounts validate. It holds test ETH only | It can stop relaying (users fall back to the Exit Portal route) |
| T8 | Replay | UserOp hash includes the EntryPoint and chain ID, and the nonce is managed by the EntryPoint. Recovery attestations include an account nonce and deadline. Claim attestations are single-use via claim status. OTP challenges are single-use (`consumed_at` compare-and-set) | – |
| T9 | Duplicate payments on retry | `payment_intents` unique `intentId`; the same intent never submits twice; nonce-ordered ops | A *new* intent after an uncertain result is the user's choice; the UI shows the confirmed outcome first |
| T10 | Signature malleability or wrong authenticator flags | webauthn-sol low-s check; UV required; SDK normalizes s | – |
| T11 | Claims above the cap before backup | Enforced in `ClaimEscrow.claim` (`BackupRequired`), never split | Direct token transfers to an address cannot be prevented (documented) |
| T12 | XSS / CSRF | React escaping; portal DOM builder uses `textContent` only; strict CSP with hashed inline script; `frame-ancestors 'none'`. Cookies are HttpOnly SameSite=Strict, with a custom header and Origin allow-list | – |
| T13 | Sensitive caching | The service worker caches only the static shell and assets, never `/api` or RPC, and never queues signed transactions. The API sends `cache-control: no-store` | – |
| T14 | Secrets in repo or ZIP | `.env`, keystores and logs are excluded by `.gitignore` and the zip script. `lint.mjs` scans for private keys (only the public anvil dev keys are allowed) | – |
| T15 | Phone enumeration via lookup | Session required; 60/10 min per user; synthetic numbers only | Registered-or-not is visible to signed-in users |
| T16 | Upgrade or admin takeover | No proxy admin, no owner, no pause. Implementation locked. Escrow factory wiring is one-shot | Bugs cannot be patched in place (redeploy) |
| T17 | Chain-time vs wall-clock disagreements | Deadlines and delays are computed from the latest block timestamp in the API | – |

## Not in scope or not claimed

Production security, audits, real-money safety, real SMS/KYC, privacy guarantees beyond "no phone on chain",
mainnet. Automated tests are not a substitute for an independent audit.
