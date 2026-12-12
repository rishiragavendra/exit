import { decodeErrorResult, type Hex } from 'viem';
import { claimEscrowAbi, exitAccountAbi, mockUsdcAbi, ONE_USDC } from '@exit/config';

const FRIENDLY: Record<string, (args: readonly unknown[]) => string> = {
  DailyLimitExceeded: (a) => {
    const remaining = a[1] as bigint;
    return `This is above your daily limit. You can send up to ${(Number(remaining) / Number(ONE_USDC)).toFixed(2)} test USDC more today.`;
  },
  RecoveryPending: () => 'Payments are paused while a new-phone request is pending. Cancel it in Safety Centre, or use backup access.',
  NotAllowed: () => 'Your everyday key is not allowed to make this kind of payment.',
  BackupRequired: () => 'This payment is larger than the starter amount. Set up backup access first, then claim it.',
  NotOpen: () => 'This payment has already been claimed, cancelled or refunded.',
  ClaimExpired: () => 'This payment link has expired. The sender can get a refund.',
  NotExpired: () => 'This payment can only be refunded after it expires.',
  DeadlinePassed: () => 'The approval for this claim expired. Please try again.',
  BadAttestation: () => 'The verification for this action was not accepted. Please verify your number again.',
  NotExitAccount: () => 'Only EXIT wallets can claim this payment.',
  ExitKeyExists: () => 'Backup access is already set up.',
  NoPendingRecovery: () => 'There is no pending new-phone request.',
  NoPendingExitKey: () => 'There is no pending backup registration.',
  TooEarly: () => 'This can only be completed after the safety delay ends.',
  InvalidKey: () => 'That key is not valid for this wallet.',
  Expired: () => 'This request expired. Please start again.',
  NotSender: () => 'Only the sender can cancel this payment.',
  ClaimExists: () => 'A payment with this reference already exists.',
  InsufficientBalance: () => 'Not enough test USDC in the wallet for this payment.',
  TransferFailed: () => 'The token transfer failed. Check your balance.',
  TransferFromFailed: () => 'The payment could not be taken from the sender. Check the balance.',
};

const ABIS = [exitAccountAbi, claimEscrowAbi, mockUsdcAbi];

/** Turns revert data from an account/escrow/token call into plain language. */
export function friendlyRevert(data: Hex | undefined | null): string {
  if (!data || data === '0x') return 'The network rejected this operation.';
  for (const abi of ABIS) {
    try {
      const decoded = decodeErrorResult({ abi, data });
      const f = FRIENDLY[decoded.errorName];
      return f ? f(decoded.args ?? []) : `The network rejected this operation (${decoded.errorName}).`;
    } catch {
      // try next ABI
    }
  }
  return 'The network rejected this operation.';
}

/** Maps EntryPoint FailedOp reasons (AAxx) to plain language. */
export function friendlyFailedOp(reason: string): string {
  if (reason.startsWith('AA24') || reason.startsWith('AA23')) {
    return 'The signature was not accepted for this action. Your key may not be allowed to do this, or it was removed.';
  }
  if (reason.startsWith('AA25')) return 'This request was already used. Please try again.';
  if (reason.startsWith('AA21') || reason.startsWith('AA31')) return 'Network fees could not be covered.';
  if (reason.startsWith('AA1')) return 'The wallet is not set up yet.';
  return `The network rejected this operation (${reason}).`;
}

export function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
