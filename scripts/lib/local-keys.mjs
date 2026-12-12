// Anvil's PUBLIC default development keys (from the Foundry docs). They hold value only on a local
// test chain. Every script refuses to use them on any public network.
export const ANVIL_KEYS = {
  deployer: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', // anvil #0
  relayer: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', // anvil #1 (API gas relay)
  exitRelayer: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a', // anvil #2 (Exit Portal's own relay)
  verifier: '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6', // anvil #3 (OTP attestations)
};

export function isWellKnownKey(k) {
  return Object.values(ANVIL_KEYS).some((v) => v.toLowerCase() === String(k ?? '').toLowerCase());
}
