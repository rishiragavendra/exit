import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Art, Button, Card } from '@exit/ui';
import { formatInrFromUsdc, formatUsdc } from '@exit/sdk';
import { PageHead, SuccessMark } from '../../components/common';
import { exitPortalUrl, openExitPortal } from '../../lib/exit-portal';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';

/**
 * The Recovery Drill runs on the Exit Portal (its own origin, its own key, its own submission route).
 * This page only opens it and then watches the chain for the ExitProven result.
 */
export function DrillPage() {
  const navigate = useNavigate();
  const { config, user } = useSession();
  const { status, refresh } = useWallet();
  const [waiting, setWaiting] = useState(false);
  const startProof = useRef<number | null>(null);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => void refresh(), 2000);
    return () => window.clearInterval(t);
  }, [waiting, refresh]);

  useEffect(() => {
    if (waiting && status && startProof.current !== null && status.lastProofAt > startProof.current && status.proofFresh) {
      setWaiting(false);
      setVerified(true);
    }
  }, [waiting, status]);

  if (!config || !user?.account) return null;

  if (status && !status.hasExitKey) {
    return (
      <div className="narrow">
        <PageHead title="Check your backup" back="/safety" />
        <Alert tone="warning" title="Set up backup access first">
          There is no backup key to check yet.
        </Alert>
        <div style={{ marginTop: 16 }}>
          <Button onClick={() => navigate('/safety/backup')} icon="key">
            Set up backup
          </Button>
        </div>
      </div>
    );
  }

  if (verified && status) {
    return (
      <div className="narrow stack" style={{ paddingTop: 24 }}>
        <div className="result">
          <SuccessMark />
          <h2>Backup verified</h2>
          <p className="muted" style={{ margin: 0 }}>
            Your backup key signed a zero-value proof and the network recorded it. No money moved.
          </p>
          <Card tight>
            <div className="spread" style={{ gap: 24 }}>
              <span className="muted">New daily limit</span>
              <b className="tabular">
                {formatInrFromUsdc(status.dailyLimit)} ({formatUsdc(status.dailyLimit, 0)} USDC)
              </b>
            </div>
          </Card>
        </div>
        <Button onClick={() => navigate('/home')}>Done</Button>
      </div>
    );
  }

  const start = () => {
    startProof.current = status?.lastProofAt ?? 0;
    const win = openExitPortal(exitPortalUrl(config.exitOrigin, 'drill', { account: user.account!, origin: window.location.origin }));
    setWaiting(!!win);
  };

  return (
    <div className="narrow">
      <PageHead title="Check your backup" back="/safety" />
      <div className="stack">
        <div className="center">
          <Art name="shieldCheck" width={150} float />
        </div>
        <h2 className="center" style={{ margin: 0, fontSize: 26 }}>
          Make sure your emergency access works.
        </h2>
        <p className="muted center" style={{ margin: 0 }}>
          The Exit Portal asks for your backup passkey and signs a zero-value proof that the network records. It's a fire drill: no money moves.
        </p>
        <Card tight>
          <div className="spread">
            <span className="muted">Daily limit now</span>
            <b className="tabular">{status ? `${formatInrFromUsdc(status.dailyLimit)} (${formatUsdc(status.dailyLimit, 0)} USDC)` : '…'}</b>
          </div>
          <div className="spread" style={{ marginTop: 8 }}>
            <span className="muted">After a fresh check</span>
            <b className="tabular">{formatInrFromUsdc(BigInt(config.deployment.params.provenLimit))} ({formatUsdc(BigInt(config.deployment.params.provenLimit), 0)} USDC)</b>
          </div>
        </Card>
        {waiting ? (
          <Alert tone="info" title="Waiting for the network…">
            Finish the drill in the Exit Portal window. This page updates when the proof is confirmed on chain.
          </Alert>
        ) : null}
        <Button onClick={start} icon="shieldCheck">
          {waiting ? 'Open the Exit Portal again' : 'Practise the exit'}
        </Button>
        <p className="hint center" style={{ margin: 0 }}>
          Pop-up blocked?{' '}
          <a
            className="link"
            href={exitPortalUrl(config.exitOrigin, 'drill', { account: user.account, origin: window.location.origin })}
            target="_blank"
            rel="noopener"
            onClick={() => {
              startProof.current = status?.lastProofAt ?? 0;
              setWaiting(true);
            }}
          >
            Open the Exit Portal
          </a>
        </p>
      </div>
    </div>
  );
}
