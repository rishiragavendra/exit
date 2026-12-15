import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Icon } from '@exit/ui';
import { randomBytes, signWithPasskey } from '@exit/sdk';
import { FlowLayout } from '../../layouts/FlowLayout';
import { errorMessage } from '../../lib/api';
import { useSession } from '../../state/session';
import { returnTo } from '../../state/payment-draft';
import { deviceMark } from './onboarding';

/** A verified phone number with an existing wallet, on a browser we haven't seen: same passkey or new phone? */
export function WelcomeBackPage() {
  const navigate = useNavigate();
  const { user } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const usePasskey = async () => {
    if (!user?.appCredentialId || !user.account) return;
    setBusy(true);
    setError(null);
    try {
      // A throwaway signature only proves this device can use the everyday passkey. Nothing is submitted.
      await signWithPasskey({ rpId: window.location.hostname, challenge: randomBytes(32), credentialIds: [user.appCredentialId] });
      deviceMark.set(user.account);
      navigate(returnTo.take() ?? '/home', { replace: true });
    } catch (e) {
      setError(`${errorMessage(e)} If your passkey is not on this device, choose "This is a new phone".`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FlowLayout art="key">
      <div className="flow-icon">
        <Icon name="phone" />
      </div>
      <h1 className="center">Welcome back{user?.displayName ? `, ${user.displayName}` : ''}.</h1>
      <p className="lead center">Your account already has a wallet. Is your passkey on this device?</p>
      <div className="access-list">
        <button className="access-row" onClick={usePasskey} disabled={busy}>
          <span className="icon-wrap">
            <Icon name="fingerprint" />
          </span>
          <span>
            <span className="t" style={{ display: 'block' }}>Yes, use my passkey</span>
            <span className="d">Unlock with your device PIN, fingerprint or face</span>
          </span>
          <Icon name="chevronRight" className="icon chev" />
        </button>
        <button className="access-row" onClick={() => navigate('/recovery')}>
          <span className="icon-wrap">
            <Icon name="refresh" />
          </span>
          <span>
            <span className="t" style={{ display: 'block' }}>This is a new phone</span>
            <span className="d">Start a delayed, cancellable new-phone request</span>
          </span>
          <Icon name="chevronRight" className="icon chev" />
        </button>
      </div>
      <p className="hint center" style={{ margin: 0 }}>
        <b>Prefer your PIN?</b> On Windows, choose <b>More choices → PIN</b> in the Windows Security window. On a phone, use your screen-lock PIN or pattern.
      </p>
      {error ? <Alert tone="warning">{error}</Alert> : null}
      <p className="hint center">Lost everything? Your backup access on the Exit Portal still works if you set it up earlier.</p>
      <Button variant="ghost" onClick={() => navigate('/home')}>
        Just look around
      </Button>
    </FlowLayout>
  );
}
