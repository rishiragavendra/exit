<div align="center">

# E X I T .

### The wallet designed to survive its own shutdown.

**Your money. Always yours.**

A passkey-powered, exit-first payment wallet built around one principle:<br>
users should be able to demonstrate independent access to their funds before trusting a platform with more of them.

[![Explore EXIT](https://img.shields.io/badge/EXPLORE-EXIT-111827?style=for-the-badge&logo=vercel&logoColor=white)](https://exit-proof-wallet.vercel.app)
[![Demo guide](https://img.shields.io/badge/DEMO-KILL%20THE%20APP-047857?style=for-the-badge)](docs/DEMO_GUIDE.md)
[![Architecture](https://img.shields.io/badge/READ-THE%20ARCHITECTURE-334155?style=for-the-badge)](docs/ARCHITECTURE.md)

![ERC-4337](https://img.shields.io/badge/ERC--4337-Account%20Abstraction-627EEA?style=flat-square&logo=ethereum&logoColor=white)
![WebAuthn](https://img.shields.io/badge/WebAuthn-Passkeys-111827?style=flat-square)
![Base Sepolia](https://img.shields.io/badge/Base-Sepolia-0052FF?style=flat-square)
[![License](https://img.shields.io/badge/License-MIT-16A34A?style=flat-square)](LICENSE)
![Status](https://img.shields.io/badge/Status-Testnet%20Prototype-F59E0B?style=flat-square)



[Why EXIT?](#why-exit) · [How it works](#how-it-works) · [Architecture](#architecture) · [Run locally](#run-locally) · [Security](#security--trust-model) · [Documentation](#documentation)

</div>

---

> [!IMPORTANT]
> EXIT is a research and hackathon prototype for a local blockchain or testnet. It uses synthetic phone identities and valueless test USDC. Do not deposit real assets. The smart contracts have not undergone an independent security audit. The hosted link is the project's published deployment address; full hosted functionality depends on the testnet configuration.

## Why EXIT?

Getting started with Web3 should not require learning seed phrases, gas fees, or browser wallet extensions. But making onboarding easier is only half the problem: what happens if the service that made it easy disappears?

EXIT treats recoverability as a property to exercise, rather than a promise to accept. The main app handles familiar payment interactions. A second application, backed by a distinct passkey, gives the user an alternative route to the blockchain when the main service is unavailable.

| Design question | EXIT's approach |
| --- | --- |
| How can a newcomer start? | Phone-based demo onboarding and a device passkey. |
| How can the user prepare for an outage? | Register a dedicated backup credential on a different web origin. |
| How can that backup be verified? | Execute an actual on-chain recovery rehearsal. |
| What if the app or its API stops responding? | Use the independent portal and its own transaction submission path. |
| What if the phone identity is compromised? | Delay account recovery and allow existing credentials to intervene. |

The key idea is **proof before increased spending authority**: a successful recovery rehearsal changes what the smart account permits, not merely what the interface displays.

## How it works

```mermaid
flowchart LR
    A[Phone + app passkey] --> B[Smart account]
    B --> C[Starter spending limit]
    C --> D[Register independent exit passkey]
    D --> E[On-chain recovery drill]
    E --> F[ExitProven event]
    F --> G[Higher spending limit]
    G --> H[Proof expires or keys change]
    H --> C
```

<table>
<tr><td><b>01 · Everyday access</b></td><td><b>02 · Independent exit</b></td></tr>
<tr><td>Use a platform authenticator to approve routine payments through an ERC-4337 smart account.</td><td>A separately registered credential can authorize emergency withdrawals through another client.</td></tr>
<tr><td><b>03 · Recovery rehearsal</b></td><td><b>04 · Contract-level policy</b></td></tr>
<tr><td>The backup credential exercises <code>proveExit()</code> without transferring funds.</td><td>Smart account validation and execution rules control the permitted actions and spending allowance.</td></tr>
<tr><td><b>05 · Receive before setup is complete</b></td><td><b>06 · Delayed phone recovery</b></td></tr>
<tr><td>Escrow-backed payment links support limited initial claims; larger claims require backup registration.</td><td>Phone verification can initiate recovery, but cannot directly sign a withdrawal. Existing credentials can cancel a pending request.</td></tr>
</table>

### Recovery as an on-chain state transition

| Account condition | Everyday spending allowance |
| --- | ---: |
| No current recovery proof | 25 test USDC / day |
| Valid backup proof | 250 test USDC / day |
| Proof expires or a key changes | 25 test USDC / day |
| Recovery pending | Paused |

A valid proof lasts **90 days**. Backup registration and a current proof are distinct conditions: registering the backup enables the escrow claim path where required, while a successful drill increases the everyday spending allowance. The emergency credential retains broader authority than the everyday credential.

## The defining demo — Kill the App

> **A wallet's exit should not depend on its front door staying open.**

The demonstration deliberately stops the primary frontend and backend, leaving the chain and Exit Portal running.

```mermaid
sequenceDiagram
    actor U as User
    participant A as Main app + API
    participant C as Smart contracts
    participant E as Exit Portal
    U->>A: Onboard and claim test funds
    U->>E: Register backup passkey
    E-->>A: Backup public key
    A->>C: Register exit credential
    U->>E: Authorize recovery rehearsal
    E->>C: Submit proveExit()
    C-->>E: ExitProven
    Note over A: Stop main app and API
    U->>E: Authenticate with backup
    E->>C: Submit emergency withdrawal
    C-->>E: Transaction confirmed
```

| Stage | What to demonstrate |
| --- | --- |
| Onboard | Create an account using a synthetic phone number and a passkey. |
| Receive | Claim a test payment into the smart account. |
| Prepare | Register the backup through Safety Centre and complete the rehearsal. |
| Disrupt | Run `windows\kill-demo.bat` to stop the primary app and API. |
| Exit | Open the separate portal, authenticate and withdraw to a controlled test address. |
| Verify | Inspect the successful withdrawal on the chain. |

[**Open the full demonstration guide →**](docs/DEMO_GUIDE.md)

The test is intentionally scoped: it simulates failure of the primary service, not loss of the blockchain, the backup credential or all network access.

## Architecture

```mermaid
flowchart TB
    U[User + device authenticators]
    U --> W[Main React PWA]
    U --> X[Independent Exit Portal]
    W -->|Same-origin API| A[Hono API]
    A --> D[(PGlite / PostgreSQL)]
    W -->|RPC reads| R[Chain RPC]
    A -->|Relay transactions| R
    X -->|Direct reads and separate submission| R
    W -.->|Backup registration popup| X
    subgraph Chain[Anvil or Base Sepolia]
        EP[EntryPoint v0.6]
        F[ExitAccountFactory]
        SA[ExitAccount]
        CE[ClaimEscrow]
        T[MockUSDC]
        F --> SA
        EP --> SA
        SA --> CE
        SA --> T
        CE --> T
    end
    R --> Chain
```

The blockchain owns the authoritative account and payment state. The database supports application workflows; it is not a ledger of user balances. The backup portal avoids the primary API and its session system, using its own submission mechanism. This separation is central to the outage demonstration.

[Architecture details](docs/ARCHITECTURE.md) · [API reference](docs/API_REFERENCE.md)

## Technology stack

<div align="center">

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Solidity](https://img.shields.io/badge/Solidity-363636?style=for-the-badge&logo=solidity&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-F69220?style=for-the-badge&logo=pnpm&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=for-the-badge&logo=playwright&logoColor=white)

</div>

| Layer | Implementation |
| --- | --- |
| Main experience | React, Vite, TypeScript, PWA |
| Emergency client | Vanilla TypeScript, separate origin |
| Authentication | WebAuthn, P-256 passkeys |
| Blockchain | Solidity, ERC-4337, EntryPoint v0.6, viem |
| Development network | Foundry / Anvil |
| Public test network | Base Sepolia |
| API and storage | Hono, Node.js, PGlite / PostgreSQL |
| Tooling | pnpm workspaces, Foundry tests, Vitest, Playwright |
| Mobile packaging | Android Trusted Web Activity via Bubblewrap |
| Hosting target | Two Vercel projects |

## Repository layout

```text
exit/
├── apps/
│   ├── web/                 # Main wallet PWA
│   ├── exit/                # Independent emergency portal
│   ├── api/                 # Auth, attestations and relay service
│   └── android-twa/         # Android (Trusted Web Activity) packaging
├── packages/
│   ├── sdk/                 # Passkeys and blockchain interactions
│   ├── ui/                  # Themes and shared visual system
│   └── config/              # Chain configuration and contract interfaces
├── contracts/               # Smart contracts and Foundry tests
├── scripts/                 # Setup, build, deploy and demo scripts
├── tests/                   # Browser and end-to-end verification
├── docs/                    # Engineering and security documentation
└── windows/                 # Double-click launchers
    ├── run.bat              # Start local stack
    ├── kill-demo.bat        # Simulate primary service outage
    ├── test.bat             # Run test suites
    └── stop.bat             # Stop local stack (also setup, doctor, build-web, build-apk)
```

## Run locally

**Requirements:** Windows 11, Node.js 22 LTS, Chrome or Edge. The bootstrap script provisions the pinned project dependencies and local blockchain tooling.

```bat
git clone https://github.com/rishiragavendra/exit.git
cd exit
windows\run.bat
```

The initial setup prepares the environment, starts Anvil, deploys contracts and launches the three application services.

| Service | Local address |
| --- | --- |
| Main wallet | <http://app.localhost:5173> |
| Exit Portal | <http://exit.localhost:5174> |
| API health | <http://127.0.0.1:8787/api/health> |
| Chain RPC | `http://127.0.0.1:8545` |

**Demo identity:** `90000 00001`. The OTP is displayed in the interface; no real SMS is sent.

```bat
windows\doctor.bat       REM Check the local environment
windows\test.bat         REM Run automated tests
windows\kill-demo.bat    REM Stop the primary app and API only
windows\stop.bat         REM Shut down the full local stack
```

> [!NOTE]
> Passkeys require a secure browser context and are tied to their relying-party ID. For testing from other phones, use the documented HTTPS deployment with distinct wallet and backup hosts. Simply replacing localhost with a hotspot IP does not guarantee authentication or independent backup access. Keep Anvil and demo signing keys off untrusted networks.

## Test evidence

The repository's test report records the following results from **12 December 2026**. These are documented build-machine results, not a live CI claim.

<div align="center">

[![Contracts](https://img.shields.io/badge/Contracts-31%2F31-16A34A?style=for-the-badge)](docs/TEST_REPORT.md)
[![SDK](https://img.shields.io/badge/SDK-9%2F9-16A34A?style=for-the-badge)](docs/TEST_REPORT.md)
[![API](https://img.shields.io/badge/API-12%2F12-16A34A?style=for-the-badge)](docs/TEST_REPORT.md)
[![Browser](https://img.shields.io/badge/Browser-2%2F2-16A34A?style=for-the-badge)](docs/TEST_REPORT.md)

</div>

| Verification area | Recorded outcome |
| --- | --- |
| Smart contract tests | 31 passed; includes unit, fuzz and invariant coverage |
| SDK tests | 9 passed |
| API integration | 12 passed |
| Browser E2E | 2 passed using virtual WebAuthn |
| Vercel output smoke checks | 8 passed |
| Production build and type checking | Passed locally |

**Total: 54 automated tests across contracts, SDK, API and browser suites, plus 8 deployment-output checks.**

The complete report includes reproduction instructions, raw logs and issues discovered during development. Real-device authentication and hosted infrastructure were outside the scope of that recorded test run.

[Full test report](docs/TEST_REPORT.md) · [Build report](docs/BUILD_REPORT.md)

## Security & trust model

EXIT separates normal transaction authority, emergency authority, identity attestation and gas submission.

| Boundary | Security property / remaining risk |
| --- | --- |
| Everyday credential | Restricted actions and capped spending; theft still threatens the available allowance. |
| Emergency credential | Broad control is intentional; its compromise can expose the entire balance. |
| Identity verifier | Attests claims and initiates recovery; a compromised verifier can abuse recovery if nobody cancels it. |
| Relay service | Submits operations and pays gas; it cannot override account validation. |
| Backup client | Avoids the primary service, but still needs its own origin, reachable RPC and funded submission route. |
| Credential storage | Separate passkeys are not necessarily separate failure domains if both share one cloud account. |

Use independent credential storage where possible. Treat claim-link secrets as confidential. Keep real keys out of source control, and never reuse public demo credentials for mainnet.

This is not an audited or production-ready wallet. See the [threat model](docs/THREAT_MODEL.md), [security report](docs/SECURITY_REPORT.md) and [disclosure policy](SECURITY.md) for the documented trust assumptions and limitations.

## Deployment

The public deployment design uses two distinct HTTPS hosts, one for the main PWA and API and one for emergency access. The repository's guide covers configuration, Base Sepolia contract deployment, database setup and the portal's test-gas submission options.

| Target | Guide |
| --- | --- |
| Main app + API and independent Exit Portal | [Vercel deployment](docs/DEPLOYMENT_GUIDE.md) |
| Android packaging | [Android TWA build](docs/ANDROID_BUILD.md) |

Fund only dedicated testnet deployment and relayer accounts with test ETH. The Android TWA is a wrapper around the hosted PWA; building an APK does not make the backend or testnet dependencies offline-capable.

## Documentation

| Resource | Purpose |
| --- | --- |
| [Demo guide](docs/DEMO_GUIDE.md) | Reproduce the complete user journey and outage simulation |
| [Architecture](docs/ARCHITECTURE.md) | System boundaries and smart account design |
| [API reference](docs/API_REFERENCE.md) | Backend interfaces |
| [Threat model](docs/THREAT_MODEL.md) | Attack scenarios and residual risks |
| [Security report](docs/SECURITY_REPORT.md) | Security analysis |
| [Test report](docs/TEST_REPORT.md) | Test outcomes, logs and reproducibility |
| [Build report](docs/BUILD_REPORT.md) | Build and packaging evidence |
| [Design system](docs/DESIGN_SYSTEM.md) | Obsidian Vault and Lunar Finance themes |
| [Deployment guide](docs/DEPLOYMENT_GUIDE.md) | Testnet and hosting configuration |
| [Android build](docs/ANDROID_BUILD.md) | Mobile packaging instructions |

## License & contributions

EXIT's own code is released under the [MIT License](LICENSE). Vendored third-party libraries retain their respective licenses. For improvements, open a GitHub issue or pull request. Report security concerns according to [SECURITY.md](SECURITY.md).

Built by the EXIT team for Code Relay 5.0. See the [repository contributors](https://github.com/rishiragavendra/exit/graphs/contributors) for commit history and attribution.

---

<div align="center">

### Don't just get in. Prove you can get out.

**E X I T .** · Invisible complexity. Visible trust. Independent control.

[Explore the project](https://exit-proof-wallet.vercel.app) · [Read the code](https://github.com/rishiragavendra/exit)

</div>
