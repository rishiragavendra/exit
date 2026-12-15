# Technical spikes (hour-0 gates)

The blueprint asked for pass/fail evidence on the risky integration before building UI. Each spike was
turned into an automated test rather than left as a throwaway script:

| Spike | Question | Evidence (pass) |
|---|---|---|
| entrypoint-v06 | Does a v0.6 account with zero-fee ops work via a direct `handleOps`? | `contracts/test/ExitTestBase.sol` (`_submit`), all 31 Foundry tests |
| passkey-userop | Do browser-format WebAuthn P-256 assertions verify in `ExitAccount` via webauthn-sol? | `apps/api/test/harness.ts` (`SoftPasskey`), plus the E2E with the Chromium virtual authenticator |
| two-origin | Do `app.localhost` and `exit.localhost` give independent passkeys (different RP IDs)? | `tests/e2e/02-kill-the-app.spec.ts` asserts `rpId` `app.localhost` vs `exit.localhost` |
| sponsor-check | Can the relayer pay gas without a paymaster? | API test "only relays everyday-key operations…" plus the account prefund of 0 |
| independent-submit | Can the Exit Key act with the main API down? | API test "KILL THE APP…" and the E2E after `kill-demo` |

Base Sepolia provider compatibility (canonical EntryPoint v0.6, RIP-7212 precompile) still needs a
funded testnet run: `node scripts/deploy-contracts.mjs --network base-sepolia`.
