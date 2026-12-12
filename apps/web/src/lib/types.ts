import type { Deployment } from '@exit/config';

export interface PublicConfig {
  chainId: number;
  chainLabel: string;
  rpcUrl: string;
  explorerUrl: string | null;
  appOrigin: string;
  exitOrigin: string;
  demoSender: boolean;
  inrRatePaise: string;
  relayer: string;
  deployment: Deployment;
}

export interface User {
  id: string;
  phone: string;
  displayName: string | null;
  account: `0x${string}` | null;
  appCredentialId: string | null;
  appKey: { x: string; y: string } | null;
  pendingCredentialId: string | null;
  pendingKey: { x: string; y: string } | null;
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  txHash: string | null;
  read: boolean;
  createdAt: string;
}

export interface ActivityItem {
  txHash: `0x${string}`;
  logIndex: number;
  blockNumber: string;
  timestamp: number;
  direction: 'in' | 'out';
  amount: string;
  counterparty: string;
  counterpartyLabel: string;
}
