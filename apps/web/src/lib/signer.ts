import { useCallback } from 'react';
import type { Hex } from 'viem';
import {
  buildUserOp,
  encodeAccountSignature,
  findKeyIndex,
  getUserOpHash,
  hexToChallenge,
  readKeys,
  serializeUserOp,
  signWithPasskey,
  waitForUserOp,
  type UserOpOutcome,
} from '@exit/sdk';
import { api } from './api';
import { useSession } from '../state/session';

export type SignPhase = 'preparing' | 'signing' | 'submitting' | 'confirming';

export class SignError extends Error {}

/**
 * Signs a wallet operation with this device's everyday (APP) passkey and relays it through the API,
 * then waits for the chain to confirm what actually happened. The API cannot sign for the user.
 */
export function useAppSigner() {
  const { config, user, publicClient } = useSession();

  return useCallback(
    async (callData: Hex, onPhase?: (p: SignPhase) => void, opts: { usePendingKey?: boolean } = {}): Promise<UserOpOutcome> => {
      if (!config || !user?.account || !publicClient) throw new SignError('Sign in first.');
      const key = opts.usePendingKey ? user.pendingKey : user.appKey;
      const credentialId = opts.usePendingKey ? user.pendingCredentialId : user.appCredentialId;
      if (!key || !credentialId) throw new SignError('This device has no key for your wallet yet.');
      onPhase?.('preparing');
      const keys = await readKeys(publicClient, user.account);
      const index = findKeyIndex(keys, BigInt(key.x), BigInt(key.y));
      if (index === null) {
        throw new SignError('Your everyday key is not active on this wallet (it may have been replaced by a new-phone request). Use backup access or sign in again.');
      }
      const op = await buildUserOp(publicClient, config.deployment.entryPoint, user.account, callData);
      const hash = getUserOpHash(op, config.deployment.entryPoint, config.chainId);
      onPhase?.('signing');
      const assertion = await signWithPasskey({ rpId: window.location.hostname, challenge: hexToChallenge(hash), credentialIds: [credentialId] });
      op.signature = encodeAccountSignature(BigInt(index), assertion.auth);
      onPhase?.('submitting');
      const intentId = crypto.randomUUID();
      const sub = await api<{ txHash: Hex }>('/sponsor/userop', { body: { intentId, userOp: serializeUserOp(op) } });
      onPhase?.('confirming');
      return waitForUserOp(publicClient, sub.txHash);
    },
    [config, user, publicClient],
  );
}
