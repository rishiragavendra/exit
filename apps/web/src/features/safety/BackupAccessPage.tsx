import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Art, Button, Card, Icon } from '@exit/ui';
import { encodeAddExitKey, encodeCancelPendingExitKey, formatDuration, type UserOpOutcome } from '@exit/sdk';
import { Countdown, PageHead, Processing, SuccessMark } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import { exitPortalUrl, openExitPortal, waitForExitKey, type ExitKeyMessage } from '../../lib/exit-portal';
import { useAppSigner, type SignPhase } from '../../lib/signer';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';
import { returnTo } from '../../state/payment-draft';

type Step = 'intro' | 'portal' | 'confirm' | 'result';

export function BackupAccessPage() {
  const navigate = useNavigate();
  const { config, user } = useSession();
  const { status, refresh, chainTime } = useWallet();
  const sign = useAppSigner();
  const [step, setStep] = useState<Step>('intro');
  const [key, setKey] = useState<ExitKeyMessage | null>(null);
  const [phase, setPhase] = useState<SignPhase | null>(null);
  const [outcome, setOutcome] = useState<UserOpOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!config || !user?.account) return null;
  const account = user.account;

  const openPortal = async () => {
    setError(null);
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const url = exitPortalUrl(config.exitOrigin, 'register', { account, origin: window.location.origin });
    const win = openExitPortal(url);
    if (!win) {
      setError('Your browser blocked the backup window. Allow pop-ups for this site, or open the Exit Portal link below.');
      return;
    }
    setStep('portal');
    try {
      const msg = await waitForExitKey(config.exitOrigin, account, ac.signal);
      if (user.appKey && msg.x === user.appKey.x && msg.y === user.appKey.y) {
        setError('That is your everyday key. The backup must be a separate passkey created on the Exit Portal.');
        setStep('intro');
        return;
      }
      setKey(msg);
      setStep('confirm');
    } catch {
      // aborted
    }
  };

  const confirm = async () => {
    if (!key) return;
    setError(null);
    try {
      const r = await sign(encodeAddExitKey(BigInt(key.x), BigInt(key.y)), setPhase);
      setOutcome(r);
      setStep('result');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPhase(null);
    }
  };

  const finalize = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/recovery/finalize', { body: { which: 'exit-key' } });
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cancelPending = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await sign(encodeCancelPendingExitKey());
      if (r.status !== 'success') setError(r.reason ?? 'Could not cancel.');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (phase) {
    return (
      <div className="narrow" style={{ paddingTop: 40 }}>
        <Processing phase={phase} title="Registering backup access" />
      </div>
    );
  }

  // Already set up (from chain).
  if (status?.hasExitKey && step !== 'result') {
    const next = returnTo.peek();
    return (
      <div className="narrow">
        <PageHead title="Backup access" back="/safety" />
        <div className="stack">
          <div className="dual-key linked" aria-hidden="true">
            <span className="ring" />
            <span className="ring" />
          </div>
          <Alert tone="success" title="Backup access is registered on chain">
            Your backup passkey lives on {new URL(config.exitOrigin).host}. {status.proofFresh ? 'It was checked recently.' : 'Check it once to raise your daily limit.'}
          </Alert>
          {next ? (
            <Button onClick={() => navigate(returnTo.take() ?? '/home')} iconRight="arrowRight">
              Continue
            </Button>
          ) : null}
          <Button variant={next ? 'secondary' : 'primary'} icon="shieldCheck" onClick={() => navigate('/safety/drill')}>
            Check your backup
          </Button>
        </div>
      </div>
    );
  }

  // Timelocked addition (balance above the instant cap).
  if (status && !status.hasExitKey && status.pendingExitAfter) {
    const ready = chainTime >= status.pendingExitAfter;
    return (
      <div className="narrow">
        <PageHead title="Backup access" back="/safety" />
        <Card>
          <div className="stack center">
            <Icon name="clock" size={36} />
            <div style={{ fontWeight: 750, fontSize: 18 }}>Backup registration waiting</div>
            {ready ? <div className="countdown">Ready</div> : <Countdown until={status.pendingExitAfter} now={chainTime} />}
            <p className="muted" style={{ margin: 0 }}>
              Because your wallet holds more than the starter amount, a new backup key activates only after a safety delay
              {config.deployment.params.profile === 'demo' ? ` (${formatDuration(config.deployment.params.exitAddDelay)} demo timing)` : ''}. If you did not ask for this, cancel it.
            </p>
            <Button onClick={finalize} disabled={!ready} loading={busy}>
              Activate backup
            </Button>
            <Button variant="danger" onClick={cancelPending} disabled={busy}>
              Cancel this registration
            </Button>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Card>
      </div>
    );
  }

  if (step === 'result' && outcome) {
    const ok = outcome.status === 'success';
    return (
      <div className="narrow stack" style={{ paddingTop: 24 }}>
        <div className="result">
          <SuccessMark fail={!ok} />
          <h2>{ok ? (status?.hasExitKey ? 'Backup access registered' : 'Backup registration started') : 'Backup not registered'}</h2>
          {ok ? (
            <p className="muted" style={{ margin: 0 }}>
              {status?.hasExitKey ? 'Your wallet now has an independent way out. Check it once to prove it works.' : 'It activates after the safety delay.'}
            </p>
          ) : (
            <Alert tone="danger">{outcome.reason}</Alert>
          )}
        </div>
        <Button onClick={() => (status?.hasExitKey ? navigate('/safety/drill') : setStep('intro'))} icon="shieldCheck">
          {status?.hasExitKey ? 'Check your backup now' : 'View status'}
        </Button>
        {returnTo.peek() ? (
          <Button variant="secondary" onClick={() => navigate(returnTo.take() ?? '/home')}>
            Continue where I left off
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="narrow">
      <PageHead title="Backup access" back="/safety" />
      <div className="stack">
        <div className="center">
          <Art name="key" width={170} float />
        </div>
        <h2 style={{ margin: 0, textAlign: 'center', fontSize: 26 }}>One extra layer.</h2>
        <p className="muted center" style={{ margin: 0 }}>
          Access your money even if this app is gone. Your backup is a second passkey on a separate EXIT website that works without this app or its servers.
        </p>
        <ol className="steps">
          <li>We open the independent Exit Portal ({new URL(config.exitOrigin).host}) in a new window.</li>
          <li>Create your backup passkey there. Ideally save it to a different device or account.</li>
          <li>Come back and confirm here with your everyday fingerprint, face or PIN.</li>
        </ol>
        {step === 'portal' ? (
          <Alert tone="info" title="Waiting for the Exit Portal…">
            Finish creating the backup passkey in the other window. Nothing is registered until you confirm here.
          </Alert>
        ) : null}
        {step === 'confirm' && key ? (
          <Card tight>
            <div className="stack">
              <div className="dual-key linked" aria-hidden="true">
                <span className="ring" />
                <span className="ring" />
              </div>
              <div className="center" style={{ fontWeight: 750 }}>Backup passkey created on the Exit Portal</div>
              <div className="hint center">Confirm to register it with your wallet on {config.chainLabel}.</div>
              <Button onClick={confirm} icon="fingerprint">
                Confirm backup
              </Button>
            </div>
          </Card>
        ) : (
          <Button onClick={openPortal} icon="external">
            {step === 'portal' ? 'Open the Exit Portal again' : 'Set up backup'}
          </Button>
        )}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <p className="hint center" style={{ margin: 0 }}>
          Pop-up blocked?{' '}
          <a className="link" href={exitPortalUrl(config.exitOrigin, 'register', { account, origin: window.location.origin })} target="_blank" rel="opener">
            Open the Exit Portal
          </a>
        </p>
      </div>
    </div>
  );
}
