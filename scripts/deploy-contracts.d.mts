import type { Deployment } from '@exit/config';

export function deployAll(opts: {
  network: 'local' | 'base-sepolia';
  rpcUrl: string;
  deployerKey: `0x${string}`;
  verifierAddress: `0x${string}`;
  profile?: 'demo' | 'production';
  force?: boolean;
  write?: boolean;
  log?: (msg: string) => void;
}): Promise<Deployment>;

export function predictLocalAddresses(): `0x${string}`[];
