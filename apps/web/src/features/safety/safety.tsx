import { Link, useNavigate } from 'react-router-dom';
import { Button, SecurityCard } from '@exit/ui';
import { formatDuration, formatInrFromUsdc } from '@exit/sdk';
import { useWallet } from '../../state/wallet';

export type SafetyState = 'loading' | 'missing' | 'pending-exit' | 'unverified' | 'expired' | 'verified' | 'recovery';

/** Derives the Safety Centre state purely from confirmed chain state. */
export function useSafetyState(): { state: SafetyState; title: string; detail: string } {
  const { status, chainTime } = useWallet();
  if (!status) return { state: 'loading', title: 'Checking your wallet…', detail: 'Reading from the test network' };
  if (status.pendingRecoveryAfter) {
    const left = Math.max(0, status.pendingRecoveryAfter - chainTime);
    return { state: 'recovery', title: 'New phone request waiting', detail: left > 0 ? `${formatDuration(left)} left. Payments are paused.` : 'Delay ended. It can be completed now.' };
  }
  if (!status.hasExitKey && status.pendingExitAfter) {
    const left = Math.max(0, status.pendingExitAfter - chainTime);
    return { state: 'pending-exit', title: 'Backup registration waiting', detail: left > 0 ? `Activates in ${formatDuration(left)} (safety delay)` : 'Ready to activate' };
  }
  if (!status.hasExitKey) return { state: 'missing', title: 'Backup not set up', detail: 'No independent way out yet. Daily limit stays at the starter amount.' };
  if (status.proofFresh) {
    const ago = Math.max(0, chainTime - status.lastProofAt);
    return { state: 'verified', title: 'Backup verified', detail: `Last checked ${ago < 60 ? 'just now' : `${formatDuration(ago)} ago`}` };
  }
  if (status.lastProofAt === 0) return { state: 'unverified', title: 'Backup registered, not checked', detail: 'Run the Recovery Drill once to prove it works.' };
  return { state: 'expired', title: 'Backup check expired', detail: 'Check your backup again to restore the higher limit.' };
}

export function SafetySummary({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate();
  const { status } = useWallet();
  const s = useSafetyState();
  const cardState =
    s.state === 'verified' ? 'verified' : s.state === 'recovery' ? 'alert' : s.state === 'loading' ? 'loading' : s.state === 'missing' ? 'missing' : 'unverified';
  const action =
    s.state === 'missing' ? (
      <Button onClick={() => navigate('/safety/backup')} icon="key">
        Set up backup
      </Button>
    ) : s.state === 'pending-exit' ? (
      <Button variant="secondary" onClick={() => navigate('/safety/backup')}>
        View backup status
      </Button>
    ) : s.state === 'recovery' ? (
      <Button variant="danger" onClick={() => navigate('/recovery/status')}>
        Review request
      </Button>
    ) : s.state === 'loading' ? null : (
      <Button variant={s.state === 'verified' ? 'secondary' : 'primary'} onClick={() => navigate('/safety/drill')} icon="shieldCheck">
        Check backup
      </Button>
    );
  return (
    <SecurityCard state={cardState} title={s.title} detail={s.detail} action={action}>
      {status && !compact ? null : status ? (
        <div className="spread" style={{ marginTop: 14, fontSize: 13.5 }}>
          <span className="muted">Daily limit</span>
          <b className="tabular">
            {formatInrFromUsdc(status.dailyLimit)} <span className="muted" style={{ fontWeight: 600 }}>({(Number(status.dailyLimit) / 1e6).toFixed(0)} USDC)</span>
          </b>
        </div>
      ) : null}
      {compact ? (
        <div style={{ marginTop: 10, textAlign: 'right' }}>
          <Link className="link" to="/safety">
            Open Safety Centre
          </Link>
        </div>
      ) : null}
    </SecurityCard>
  );
}
