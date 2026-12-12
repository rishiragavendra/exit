import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Icon } from '@exit/ui';
import { encodeCancelRecovery, findKeyIndex } from '@exit/sdk';
import { Countdown, PageHead } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import type { User } from '../../lib/types';
import { useAppSigner } from '../../lib/signer';
import { exitPortalUrl } from '../../lib/exit-portal';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';
import { deviceMark } from '../onboarding/onboarding';
import { pendingDevice } from './RecoveryStartPage';

export function RecoveryStatusPage() {
  const navigate = useNavigate();
  const { user, setUser, config } = useSession();
  const { status, keys, chainTime, refresh } = useWallet();
  const sign = useAppSigner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const isNewDevice = pendingDevice.is(user?.pendingKey?.x);
  const currentKeyActive = !!(user?.appKey && keys && findKeyIndex(keys, BigInt(user.appKey.x), BigInt(user.appKey.y)) !== null);
  const holdsCurrentKey = currentKeyActive && deviceMark.is(user?.account) && !isNewDevice;

  // After finalization the pending key becomes the recorded key.
  useEffect(() => {
    if (!status || status.pendingRecoveryAfter || !user?.pendingKey || !keys) return;
    if (findKeyIndex(keys, BigInt(user.pendingKey.x), BigInt(user.pendingKey.y)) !== null) {
      void api<{ user: User }>('/wallet/sync', { body: {} }).then((r) => {
        setUser(r.user);
        if (isNewDevice && r.user.account) {
          deviceMark.set(r.user.account);
          pendingDevice.clear();
        }
      });
    }
  }, [status, user, keys, setUser, isNewDevice]);

  if (!config || !user?.account) return null;

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await sign(encodeCancelRecovery());
      if (r.status === 'success') setDone('Request cancelled. Payments are active again.');
      else setError(r.reason ?? 'Could not cancel.');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const finalize = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/recovery/finalize', { body: { which: 'recovery' } });
      await refresh();
      const r = await api<{ user: User }>('/wallet/sync', { body: {} });
      setUser(r.user);
      if (isNewDevice) {
        deviceMark.set(user.account!);
        pendingDevice.clear();
      }
      setDone('This phone now controls your wallet. Old phone keys are quarantined. Check your backup again to restore the higher limit.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const pending = status?.pendingRecoveryAfter ?? 0;
  const ready = pending > 0 && chainTime >= pending;

  return (
    <div className="narrow">
      <PageHead title="New phone request" back="/safety" />
      <div className="stack">
        {done ? <Alert tone="success">{done}</Alert> : null}
        {!pending ? (
          <Card>
            <div className="stack center">
              <Icon name="shieldCheck" size={36} />
              <b>No new-phone request is waiting.</b>
              <Button onClick={() => navigate('/safety')}>Back to Safety Centre</Button>
            </div>
          </Card>
        ) : (
          <Card>
            <div className="stack center">
              <div className="muted">A recovery request is waiting.</div>
              <div className="hint">Time remaining</div>
              {ready ? <div className="countdown">Ready</div> : <Countdown until={pending} now={chainTime} />}
              <div className="hint">Existing backup access stays active. Payments from old phone keys are paused.</div>
              {isNewDevice ? (
                <>
                  <Button onClick={finalize} disabled={!ready} loading={busy}>
                    {ready ? 'Complete the move to this phone' : 'Waiting for the safety delay'}
                  </Button>
                  <p className="hint" style={{ margin: 0 }}>This is the phone that asked. Come back when the timer ends.</p>
                </>
              ) : (
                <>
                  <Button variant="danger" onClick={cancel} loading={busy} disabled={!holdsCurrentKey}>
                    Cancel request
                  </Button>
                  {!holdsCurrentKey ? (
                    <p className="hint" style={{ margin: 0 }}>
                      Cancel from your current phone, or from the{' '}
                      <a className="link" href={exitPortalUrl(config.exitOrigin, 'unlock', { account: user.account })} target="_blank" rel="noopener">
                        Exit Portal
                      </a>{' '}
                      with your backup key.
                    </p>
                  ) : null}
                  {ready ? (
                    <Button variant="secondary" onClick={finalize} loading={busy}>
                      It was me: complete it
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </Card>
        )}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </div>
  );
}
