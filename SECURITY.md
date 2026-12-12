# Security policy

EXIT is a **testnet-only hackathon prototype**. Do not use it with real funds, real identities or real
phone numbers. The contracts are not audited.

- Report issues privately to the EXIT team during Code Relay 5.0, not in public issues.
- Never commit `.env`, `.env.*.local`, keystores (`*.jks`, `*.keystore`) or private keys. They are
  git-ignored and excluded from release ZIPs.
- Foundry's public anvil development keys appear in `scripts/lib/local-keys.mjs` for the local chain only.
  Every script refuses to use them on a public network.

Full analysis: [docs/SECURITY_REPORT.md](docs/SECURITY_REPORT.md) · [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)
