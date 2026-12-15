import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card } from '@exit/ui';
import { createPasskey, formatDuration, prettyPhone, randomBytes } from '@exit/sdk';
import { FlowLayout } from '../../layouts/FlowLayout';
import { api, ApiFailure, errorMessage } from '../../lib/api';
import type { User } from '../../lib/types';
import { useSession } from '../../state/session';
import { returnTo } from '../../state/payment-draft';

export const pendingDevice = {
  set(x: string) {
    localStorage.setItem('exit.pending-device-key', x);
  },
  is(x: string | undefined | null) {
    return !!x && localStorage.getItem('exit.pending-device-key') === x;
  },
  clear() {
    localStorage.removeItem('exit.pending-device-key');
  },
};

/** New phone: create a key here and start the delayed, cancellable on-chain request. */
export function RecoveryStartPage() {
  const navigate = useNavigate();
  const { user, setUser, config } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const delay = config?.deployment.params.recoveryDelay ?? 172800;

  const start = async () => {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const pk = await createPasskey({
        rpId: window.location.hostname,
        rpName: 'EXIT. Exit-Proof Wallet',
        userName: `${user.email ?? prettyPhone(user.phone)} (EXIT)`,
        userDisplayName: `${user.displayName ?? 'EXIT'} · new phone key`,
        userHandle: randomBytes(16),
      });
      const r = await api<{ user: User }>('/recovery/request', { body: { credentialId: pk.credentialId, x: pk.x.toString(), y: pk.y.toString() } });
      pendingDevice.set(pk.x.toString());
      setUser(r.user);
      navigate('/recovery/status', { replace: true });
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) {
        returnTo.set('/recovery');
        navigate('/start');
        return;
      }
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FlowLayout
      back="/welcome-back"
      art="vault"
      footer={
        <Button block onClick={start} loading={busy} icon="fingerprint">
          Create a key for this phone
        </Button>
      }
    >
      <h1>New phone request</h1>
      <p className="lead">Move your wallet to this phone. For your safety this is slow on purpose.</p>
      <Card tight>
        <ol className="steps">
          <li>This phone gets its own new passkey.</li>
          <li>
            A safety delay of <b>{formatDuration(delay)}</b>
            {config?.deployment.params.profile === 'demo' ? ' (demo timing; 48 hours in production)' : ''} starts on chain.
          </li>
          <li>During the delay, payments from old phones are paused, and your old phone or your backup access can cancel the request.</li>
          <li>When it ends, old phone keys are quarantined and this phone takes over. You'll need to check your backup again.</li>
        </ol>
      </Card>
      <Alert tone="warning">
        An email code alone can start this, so we also email you an alert. If it wasn't you, cancel it from your old phone or the Exit Portal. It never lets anyone spend instantly.
      </Alert>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </FlowLayout>
  );
}
