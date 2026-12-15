import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card } from '@exit/ui';
import { FlowLayout } from '../../layouts/FlowLayout';
import { useSession } from '../../state/session';
import { formatDuration } from '@exit/sdk';

export function HowItWorksPage() {
  const navigate = useNavigate();
  const { config } = useSession();
  const p = config?.deployment.params;
  return (
    <FlowLayout back="/" art="key" footer={<Button block onClick={() => navigate('/start')} iconRight="arrowRight">Get started</Button>}>
      <h1>How EXIT works</h1>
      <ol className="steps">
        <li>Someone sends you test money to your phone number. It waits safely in a payment link, not in anyone's wallet.</li>
        <li>You verify your number with a code and create a passkey (fingerprint, face or PIN). That passkey controls your wallet. EXIT's servers never hold it.</li>
        <li>Small first payments arrive straight away. Your daily limit starts at 25 test USDC.</li>
        <li>From Safety Centre you add backup access: a second passkey on a separate EXIT website, so it does not depend on this app.</li>
        <li>You check your backup once (the Recovery Drill). The network records the proof and your daily limit rises to 250 test USDC.</li>
        <li>If this app ever disappears, open the backup site, unlock with your backup passkey and withdraw.</li>
      </ol>
      <Card tight>
        <div className="stack" style={{ gap: 8, fontSize: 14 }}>
          <div className="spread"><span className="muted">Starter daily limit</span><b>25 test USDC</b></div>
          <div className="spread"><span className="muted">Daily limit after a fresh backup check</span><b>250 test USDC</b></div>
          <div className="spread"><span className="muted">Backup check stays fresh for</span><b>{p ? formatDuration(p.proofTtl) : '90 days'}</b></div>
          <div className="spread"><span className="muted">New-phone request safety delay</span><b>{p ? formatDuration(p.recoveryDelay) : '48h'}{p?.profile === 'demo' ? ' (demo timing)' : ''}</b></div>
        </div>
      </Card>
      <Alert tone="warning" title="Honest limits">
        An email code alone can only start a delayed, cancellable new-phone request. If you lose every device and never set up backup, that request is the only way back, and someone holding your number could use it if nobody cancels. Passkeys synced to the same cloud account can be lost together.
      </Alert>
    </FlowLayout>
  );
}
