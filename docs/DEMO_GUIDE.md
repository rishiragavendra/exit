# Demo guide: KILL THE APP (about 4 minutes)

Run `windows\run.bat`. Use Chrome or Edge on the same PC. Everything below is real local-chain execution with
synthetic phone numbers. On Windows, Chrome/Edge show the system passkey dialog (Windows Hello PIN,
fingerprint or face).

## Story

"Every walletless app gets you *in*. EXIT proves you can get *out*: with a second key that lives on a
different website, a drill that the blockchain records, and a spending limit that only rises after you
prove your exit."

## Steps

1. **Landing** (`http://app.localhost:5173`). Toggle **Obsidian ↔ Lunar**: it switches instantly with no
   reload.
2. **Get started** → your email → **Continue** → enter the 6-digit code from the email → **Verify code**.
   (Local run without SMTP settings: the code is shown on screen.) Then **Add your phone number**: any
   number works in test mode, the code is shown on screen → **Verify number**.
3. **Make it yours** → name *Riya* → **Secure my account** → the Windows Hello / passkey prompt appears.
   The wallet contract is deployed and Home shows **Backup not set up** with a daily limit of ₹2,112.50
   (25 test USDC).
4. **Receive-first:**
   1. On Home, **Get a test payment** → 20 USDC → **Send me a link**. The claim page shows "Asha sent you
      ₹1,690".
   2. **Claim money** → confirm with your passkey → *Added to your wallet*.
   3. Optional: ask for **100 USDC** too. The claim is refused with "Set up backup to receive this". The
      contract enforces the cap and the payment is never split.
5. **Backup access:**
   1. Safety Centre → **Set up backup**. A popup opens on **exit.localhost:5174**, a different website.
   2. **Create backup passkey**, then close the popup.
   3. Back in the app, **Confirm backup** (everyday passkey). The result: *Backup access registered*.
6. **Recovery Drill:**
   1. **Check backup** → **Practise the exit**. The portal popup signs `proveExit()` with the backup
      passkey and submits it through its *own* relay, not the API.
   2. Both windows show **Backup verified**, and the daily limit becomes **250 USDC**. This is read from
      the chain; it is not a button state.
7. **Pay a new number:** Send → `90000 43210` → ₹500 → **Confirm payment**. A payment link is created
   (approve plus escrow deposit, counted against the daily limit).
8. **KILL THE APP:** run **`windows\kill-demo.bat`**. Refresh the app: it is gone, and so is its API.
9. **Exit:**
   1. Open **http://exit.localhost:5174** → **Continue with emergency access** → **Unlock with backup**.
      The balance is read directly from the chain.
   2. **Withdraw funds** → any `0x…` address → **Confirm with backup passkey** → **Withdrawal confirmed**.
10. `windows\stop.bat`, then `windows\run.bat`, brings everything back. Wallets and chain state persist in `.data/`.

## Separate demo: phone-number recovery and cancellation

1. In a second browser profile (or another browser), sign in with the same number → **This is a new
   phone** → **Create a key for this phone**. This starts a 2-minute demo safety delay (48 h in production).
2. In the original window, Safety Centre shows **New phone request**, and payments are paused.
3. Cancel it (**Cancel request**). Alternatively, let it run out and **Complete** it on the new phone:
   the old key is quarantined, the proof resets and the limit drops back to 25.

## What is real vs synthetic

| Real | Synthetic or demo |
|---|---|
| Passkeys and WebAuthn P-256 signatures, on-chain verification | Phone numbers and OTP (shown on screen) |
| ERC-4337 v0.6 UserOperations via `EntryPoint.handleOps` | The local chain (anvil), or Base Sepolia test ETH |
| Contract-enforced limits, proofs, timelocks, escrow | Test USDC (MockUSDC), fixed ₹84.50 display rate |
| Exit Portal on a separate origin with its own route | Demo timings (60 s / 120 s) |

## Automated version

With `windows\run.bat` running:

```powershell
npx playwright test -c tests/playwright.config.ts
```

This drives Edge through the whole story with a virtual authenticator and saves screenshots to
`tests/screenshots/`. Note that it runs `kill-demo` at the end.
