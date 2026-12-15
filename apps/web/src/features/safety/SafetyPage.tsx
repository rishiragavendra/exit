import { Link, useNavigate } from 'react-router-dom';
import { Alert, Art, Button, Card, Icon, StatusBadge } from '@exit/ui';
import { KeyRole, formatDuration, formatInrFromUsdc, formatUsdc } from '@exit/sdk';
import { PageHead } from '../../components/common';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';
import { exitPortalUrl } from '../../lib/exit-portal';
import { SafetySummary, useSafetyState } from './safety';

export function SafetyPage() {
  const navigate = useNavigate();
  const { config, user } = useSession();
  const { status, keys, chainTime } = useWallet();
  const s = useSafetyState();
  const p = config?.deployment.params;
  const appKeys = keys?.filter((k) => k.role === KeyRole.APP && k.active).length ?? 0;
  const quarantined = keys?.filter((k) => k.quarantined).length ?? 0;

  return (
    <>
      <PageHead title="Safety Centre" />
      <div className="home-grid">
        <SafetySummary />
        <Card className="center" style={{ display: 'grid', placeItems: 'center', gap: 10 }}>
          <Art name={s.state === 'verified' ? 'shieldCheck' : 'vault'} width={150} float />
          <div style={{ fontWeight: 750 }}>{s.state === 'verified' ? 'Exit ready' : s.state === 'missing' ? 'One extra layer needed' : 'Rehearse your exit'}</div>
          <div className="hint" style={{ maxWidth: 320 }}>
            Status here is read from your wallet contract on {config?.chainLabel}. It changes only after the network confirms.
          </div>
        </Card>

        <section className="card">
          <h2 className="card-title">
            <Icon name="key" /> Your access
          </h2>
          <div className="access-list">
            <Link className="access-row" to="/safety/keys">
              <span className="icon-wrap">
                <Icon name="phone" />
              </span>
              <span>
                <span className="t" style={{ display: 'block' }}>Everyday keys (this app)</span>
                <span className="d">
                  {appKeys} active{quarantined ? ` · ${quarantined} quarantined` : ''}
                </span>
              </span>
              <Icon name="chevronRight" className="icon chev" />
            </Link>
            {status?.hasExitKey ? (
              <a
                className="access-row"
                href={config && user?.account ? exitPortalUrl(config.exitOrigin, 'unlock', { account: user.account }) : '#'}
                target="_blank"
                rel="noopener"
              >
                <span className="icon-wrap">
                  <Icon name="key" />
                </span>
                <span>
                  <span className="t" style={{ display: 'block' }}>Independent backup access</span>
                  <span className="d">Exit Portal · {config ? new URL(config.exitOrigin).host : ''}</span>
                </span>
                <StatusBadge tone="success">Registered</StatusBadge>
              </a>
            ) : (
              // Setup must run through the in-app flow: it opens the portal as a popup it can hear back from.
              <Link className="access-row" to="/safety/backup">
                <span className="icon-wrap">
                  <Icon name="key" />
                </span>
                <span>
                  <span className="t" style={{ display: 'block' }}>Independent backup access</span>
                  <span className="d">Exit Portal · {config ? new URL(config.exitOrigin).host : ''}</span>
                </span>
                <StatusBadge tone="warning">Missing</StatusBadge>
              </Link>
            )}
          </div>
        </section>

        <section className="card">
          <h2 className="card-title">
            <Icon name="lock" /> Daily limit
          </h2>
          {status ? (
            <div className="stack">
              <div className="spread">
                <span className="muted">Today</span>
                <b className="tabular">
                  {formatInrFromUsdc(status.spentToday)} of {formatInrFromUsdc(status.dailyLimit)}
                </b>
              </div>
              <div className="meter">
                <span style={{ width: `${status.dailyLimit > 0n ? Math.min(100, Number((status.spentToday * 100n) / status.dailyLimit)) : 100}%` }} />
              </div>
              <div className="kv">
                <div>
                  <span className="k">Without a fresh backup check</span>
                  <span className="v">{p ? `${formatUsdc(BigInt(p.starterLimit), 0)} USDC` : '25 USDC'}</span>
                </div>
                <div>
                  <span className="k">With a fresh backup check</span>
                  <span className="v">{p ? `${formatUsdc(BigInt(p.provenLimit), 0)} USDC` : '250 USDC'}</span>
                </div>
                <div>
                  <span className="k">Backup check valid for</span>
                  <span className="v">{p ? formatDuration(p.proofTtl) : '90 days'}</span>
                </div>
                {status.proofFresh ? (
                  <div>
                    <span className="k">Check again before</span>
                    <span className="v">{new Date(status.proofExpiresAt * 1000).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</span>
                  </div>
                ) : null}
              </div>
              <p className="hint" style={{ margin: 0 }}>
                The limit applies to everyday-key payments and payment links. Backup access can always withdraw everything.
              </p>
            </div>
          ) : (
            <div className="skeleton" style={{ height: 120 }} />
          )}
        </section>

        <section className="card">
          <h2 className="card-title">
            <Icon name="refresh" /> New phone requests
          </h2>
          {status?.pendingRecoveryAfter ? (
            <div className="stack">
              <Alert tone="danger" title="A new-phone request is waiting">
                {formatDuration(Math.max(0, status.pendingRecoveryAfter - chainTime))} left. Payments from this phone are paused; backup access still works.
              </Alert>
              <Button variant="danger" onClick={() => navigate('/recovery/status')}>
                Review request
              </Button>
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No pending requests. An email code can only start a {p ? formatDuration(p.recoveryDelay) : '48h'} delayed request
              {p?.profile === 'demo' ? ' (demo timing)' : ''} that your phone or backup can cancel.
            </p>
          )}
        </section>

        <div className="span-2">
          <Alert tone="warning" title="Keep your two keys independent">
            If both passkeys sync to the same cloud account (for example the same Google or Apple account), losing that account can lose both. Where you can, save the backup passkey on a different device or a security key.
          </Alert>
        </div>
      </div>
    </>
  );
}
