import deployments from './deployments.json';

export type Address = `0x${string}`;

export interface Deployment {
  chainId: number;
  network: string;
  entryPoint: Address;
  token: Address;
  escrow: Address;
  implementation: Address;
  factory: Address;
  verifier: Address;
  params: {
    starterLimit: string;
    provenLimit: string;
    instantExitCap: string;
    starterClaimCap: string;
    proofTtl: number;
    exitAddDelay: number;
    recoveryDelay: number;
    claimTtl: number;
    profile: 'demo' | 'production';
  };
  blockNumber: number;
  deployedAt: string;
}

const table = deployments as unknown as Record<string, Deployment | undefined>;

export function getDeployment(chainId: number): Deployment | undefined {
  return table[String(chainId)];
}

export function requireDeployment(chainId: number): Deployment {
  const d = getDeployment(chainId);
  if (!d) {
    throw new Error(
      `No EXIT contracts are recorded for chain ${chainId}. Run "pnpm deploy:local" (local) or "pnpm deploy:sepolia" (Base Sepolia).`,
    );
  }
  return d;
}

export function allDeployments(): Deployment[] {
  return Object.values(table).filter((d): d is Deployment => !!d);
}
