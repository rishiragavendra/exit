import { encodePacked, isHex, keccak256, type Address, type Hex, type PublicClient } from 'viem';
import { claimEscrowAbi } from '@exit/config';
import { randomHex32 } from './bytes';

export enum ClaimStatus {
  NONE = 0,
  OPEN = 1,
  CLAIMED = 2,
  CANCELLED = 3,
  REFUNDED = 4,
}

export interface ClaimInfo {
  claimId: Hex;
  sender: Address;
  expiry: number;
  status: ClaimStatus;
  recipient: Address;
  amount: bigint;
  idHash: Hex;
}

/** keccak256(abi.encodePacked(phoneE164, linkSecret)). The phone number never goes on chain. */
export function computeIdHash(phoneE164: string, linkSecret: Hex): Hex {
  return keccak256(encodePacked(['string', 'bytes32'], [phoneE164, linkSecret]));
}

export function newClaimId(): Hex {
  return randomHex32();
}

export function newLinkSecret(): Hex {
  return randomHex32();
}

/** The secret travels in the URL fragment, which browsers never send to servers. */
export function buildClaimLink(appOrigin: string, claimId: Hex, linkSecret: Hex): string {
  return `${appOrigin.replace(/\/$/, '')}/claim/${claimId}#k=${linkSecret.slice(2)}`;
}

export function parseClaimFragment(hash: string): Hex | null {
  const m = /k=([0-9a-fA-F]{64})/.exec(hash);
  return m ? (`0x${m[1]}` as Hex) : null;
}

export function isClaimId(v: string): v is Hex {
  return isHex(v) && v.length === 66;
}

export async function readClaim(client: PublicClient, escrow: Address, claimId: Hex): Promise<ClaimInfo> {
  const c = (await client.readContract({ address: escrow, abi: claimEscrowAbi, functionName: 'getClaim', args: [claimId] })) as {
    sender: Address;
    expiry: bigint;
    status: number;
    recipient: Address;
    amount: bigint;
    idHash: Hex;
  };
  return {
    claimId,
    sender: c.sender,
    expiry: Number(c.expiry),
    status: c.status as ClaimStatus,
    recipient: c.recipient,
    amount: c.amount,
    idHash: c.idHash,
  };
}
