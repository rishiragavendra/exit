import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Art, BalanceCard, Button, Card, Icon, SecurityCard, StatusBadge } from '@exit/ui';
import { formatDuration, formatInrFromUsdc, formatUsdc, rateLabel } from '@exit/sdk';
import { api, errorMessage } from '../../lib/api';
import type { ActivityItem } from '../../lib/types';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';
import { TxRow } from '../../components/common';
import { exitPortalUrl } from '../../lib/exit-portal';
import { SafetySummary } from '../safety/safety';

export function HomePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, config } = useSession();
  const { status, chainTime, unread, error } = useWallet();
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const balance = status?.balance ?? 0n;

  useEffect(() => {
    let cancelled = false;
    api<{ items: ActivityItem[] }>('/activity')
      .then((r) => !cancelled && setActivity(r.items))
      .catch((e) => !cancelled && setActivityError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [status?.balance]);

  const name = user?.displayName ?? 'there';
  return (
    <>
      <header className="topbar">
        <div className="greeting">
          <h1>Hi, {name} 👋</h1>
          <p>Your Exit-Proof Wallet</p>
        </div>
        <div className="topbar-actions">
          <Link className="icon-btn" to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
            <Icon name="bell" />
            {unread > 0 ? <span className="dot" /> : null}
          </Link>
          <Link className="avatar" to="/settings" aria-label="Profile and settings">
            {name.slice(0, 1).toUpperCase()}
          </Link>
        </div>
      </header>

      {params.get('welcome') ? (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="success" title="Your wallet is ready">
            Your passkey controls it. Next, set up backup access in Safety Centre so you always have a way out.
          </Alert>
        </div>
      ) : null}
      {error ? (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="warning">{error}</Alert>
        </div>
      ) : null}

      <div className="home-grid">
        <BalanceCard
          loading={!status}
          inr={status ? formatInrFromUsdc(balance) : '₹0'}
          assetLine={
            <>
              {status ? `${formatUsdc(balance)} test USDC` : 'Loading'} · USDC equivalent · Test wallet{' '}
              <span title={rateLabel()} aria-label={rateLabel()}>
                <Icon name="info" size={14} />
              </span>
            </>
          }
          actions={
            <>
              <Button icon="send" onClick={() => navigate('/send')}>
                Send
              </Button>
              <Button variant="secondary" icon="receive" onClick={() => navigate('/receive')}>
                Receive
              </Button>
            </>
          }
          footer={status ? <LimitLine /> : null}
        />

        <SafetySummary compact />

        <section className="card">
          <div className="section-title">
            <span>Recent activity</span>
            <Link to="/activity">View all</Link>
          </div>
          {activity === null && !activityError ? (
            <div className="stack">
              {[0, 1, 2].map((i) => (
                <div key={i} className="skeleton" style={{ height: 44 }} />
              ))}
            </div>
          ) : activityError ? (
            <Alert tone="warning">{activityError}</Alert>
          ) : activity && activity.length ? (
            <div className="tx-list">
              {activity.slice(0, 4).map((a) => (
                <TxRow key={`${a.txHash}-${a.logIndex}`} item={a} />
              ))}
            </div>
          ) : (
            <EmptyActivity />
          )}
        </section>

        <section className="card">
          <div className="section-title">
            <span>Your access</span>
          </div>
          <div className="access-list">
            <Link className="access-row" to="/safety/keys">
              <span className="icon-wrap">
                <Icon name="phone" />
              </span>
              <span>
                <span className="t" style={{ display: 'block' }}>Primary access</span>
                <span className="d">This app · For everyday payments</span>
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
                  <span className="d">Separate exit site · For recovery &amp; withdrawal</span>
                </span>
                <StatusBadge tone="success">Set up</StatusBadge>
              </a>
            ) : (
              // Setup must run through the in-app flow: it opens the portal as a popup it can hear back from.
              <Link className="access-row" to="/safety/backup">
                <span className="icon-wrap">
                  <Icon name="key" />
                </span>
                <span>
                  <span className="t" style={{ display: 'block' }}>Independent backup access</span>
                  <span className="d">Separate exit site · For recovery &amp; withdrawal</span>
                </span>
                <StatusBadge tone="warning">Not set up</StatusBadge>
              </Link>
            )}
          </div>
          {status?.pendingRecoveryAfter ? (
            <div style={{ marginTop: 12 }}>
              <Alert tone="danger" title="New phone request waiting">
                {formatDuration(Math.max(0, status.pendingRecoveryAfter - chainTime))} left.{' '}
                <Link className="link" to="/recovery/status">
                  Review
                </Link>
              </Alert>
            </div>
          ) : null}
        </section>

        {config?.demoSender && balance === 0n ? <DemoPaymentCard /> : null}
      </div>
    </>
  );
}

function LimitLine() {
  const { status } = useWallet();
  if (!status) return null;
  const limit = status.dailyLimit;
  const spent = status.spentToday;
  const pct = limit > 0n ? Math.min(100, Number((spent * 100n) / limit)) : 100;
  return (
    <div style={{ maxWidth: 420 }}>
      <div className="spread" style={{ fontSize: 13, opacity: 0.85, marginBottom: 6 }}>
        <span>Daily limit</span>
        <span className="tabular">
          {formatInrFromUsdc(spent)} of {formatInrFromUsdc(limit)} used
        </span>
      </div>
      <div className="meter" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function EmptyActivity() {
  return (
    <div className="empty">
      <Art name="gift" width={96} />
      <div>No payments yet. Money you receive by phone number shows up here.</div>
    </div>
  );
}

/** Demo sender: asks "Asha" (the relayer's own test tokens) to send this number a payment link. */
function DemoPaymentCard() {
  const navigate = useNavigate();
  const { user } = useSession();
  const [amount, setAmount] = useState('20');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    if (!user?.phone) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ link: string }>('/claims/demo-send', { body: { phone: user.phone, amount } });
      const u = new URL(r.link);
      navigate(u.pathname + u.hash);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="span-2">
      <div className="spread" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Art name="gift" width={84} />
          <div>
            <div style={{ fontWeight: 750, fontSize: 17 }}>Get a test payment</div>
            <div className="muted" style={{ fontSize: 14, maxWidth: 460 }}>
              Ask the demo sender (Asha) to send test USDC to your number as a payment link. Up to 25 arrives before backup is set up; larger amounts wait for backup.
            </div>
          </div>
        </div>
        <div className="row">
          <select className="input" style={{ width: 150, minHeight: 48 }} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount">
            <option value="20">20 USDC (₹1,690)</option>
            <option value="25">25 USDC (₹2,112)</option>
            <option value="100">100 USDC (₹8,450)</option>
          </select>
          <Button onClick={send} loading={busy} icon="gift">
            Send me a link
          </Button>
        </div>
      </div>
      {error ? <div style={{ marginTop: 12 }}><Alert tone="danger">{error}</Alert></div> : null}
    </Card>
  );
}
