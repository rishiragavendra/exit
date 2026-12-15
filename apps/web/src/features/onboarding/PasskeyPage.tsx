import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Alert, Button, Icon } from '@exit/ui';
import { createPasskey, passkeysSupported, prettyPhone, randomBytes } from '@exit/sdk';
import { FlowLayout } from '../../layouts/FlowLayout';
import { api, errorMessage } from '../../lib/api';
import type { User } from '../../lib/types';
import { useSession } from '../../state/session';
import { returnTo } from '../../state/payment-draft';
import { deviceMark } from './onboarding';

type Phase = 'idle' | 'passkey' | 'creating';

export function PasskeyPage() {
  const navigate = useNavigate();
  const { user, setUser, config } = useSession();
  const [name, setName] = useState(user?.displayName ?? '');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  // Set when this page has created the wallet and is navigating on (e.g. back to a payment link), so the
  // "already has a wallet" guard below does not race that navigation and send people Home instead.
  const [finished, setFinished] = useState(false);

  if (!user) return <Navigate to="/start" replace />;
  if (user.account && !finished) return <Navigate to="/home" replace />;
  if (!user.phone) return <Navigate to="/phone" replace />;

  const secure = async () => {
    setError(null);
    if (!name.trim()) return setError('Tell us what to call you.');
    try {
      setPhase('passkey');
      const pk = await createPasskey({
        rpId: window.location.hostname,
        rpName: 'EXIT. Exit-Proof Wallet',
        userName: `${user.email ?? prettyPhone(user.phone)} (EXIT)`,
        userDisplayName: `${name.trim()} · EXIT everyday key`,
        userHandle: randomBytes(16),
      });
      setPhase('creating');
      const r = await api<{ user: User }>('/wallet', {
        body: { credentialId: pk.credentialId, x: pk.x.toString(), y: pk.y.toString(), displayName: name.trim() },
      });
      if (r.user.account) deviceMark.set(r.user.account);
      setFinished(true);
      setUser(r.user);
      navigate(returnTo.take() ?? '/home?welcome=1', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      setPhase('idle');
    }
  };

  const supported = passkeysSupported();
  return (
    <FlowLayout
      art="vault"
      footer={
        <>
          <Button block onClick={secure} loading={phase !== 'idle'} disabled={!supported}>
            {phase === 'creating' ? 'Creating your wallet…' : 'Secure my account'}
          </Button>
          <div className="fine">Testnet prototype · your fingerprint never leaves this device</div>
        </>
      }
    >
      <div className="flow-icon">
        <Icon name="fingerprint" />
      </div>
      <h1 className="center">Make it yours.</h1>
      <p className="lead center">Use your fingerprint, face or PIN. It creates a passkey on this device that controls your wallet. No seed phrase.</p>
      <div className="field">
        <label className="field-label" htmlFor="name">
          What should we call you?
        </label>
        <input id="name" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Riya" autoComplete="given-name" />
      </div>
      {!supported ? (
        <Alert tone="danger" title="Passkeys are not available here">
          Open EXIT over HTTPS in Chrome, Edge, Safari or Samsung Internet. On a computer, use the app.localhost address that windows\run.bat prints.
        </Alert>
      ) : null}
      {phase === 'creating' ? <Alert tone="info">Creating your wallet on {config?.chainLabel ?? 'the test network'}. This takes a few seconds.</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </FlowLayout>
  );
}
