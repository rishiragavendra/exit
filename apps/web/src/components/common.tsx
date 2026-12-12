import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon, StatusBadge } from '@exit/ui';
import { formatDuration, formatInrFromUsdc, formatUsdc } from '@exit/sdk';
import type { ActivityItem } from '../lib/types';
import type { SignPhase } from '../lib/signer';
import { useSession } from '../state/session';

export function PageHead({ title, back, right }: { title: ReactNode; back?: string | true; right?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="page-head">
      {back ? (
        <button className="back-btn" aria-label="Back" onClick={() => (back === true ? navigate(-1) : navigate(back))}>
          <Icon name="arrowLeft" />
        </button>
      ) : null}
      <h1>{title}</h1>
      {right ? <div style={{ marginLeft: 'auto' }}>{right}</div> : null}
    </div>
  );
}

export function Inr({ amount, decimals }: { amount: bigint; decimals?: boolean }) {
  return <span className="tabular">{formatInrFromUsdc(amount, { decimals })}</span>;
}

export function AssetLine({ amount }: { amount: bigint }) {
  return (
    <span className="tabular">
      {formatUsdc(amount)} test USDC
    </span>
  );
}

export function NetworkBadge() {
  const { config } = useSession();
  return (
    <StatusBadge tone="info" icon="layers">
      {config?.chainLabel ?? 'Testnet'}
    </StatusBadge>
  );
}

export function TxRow({ item }: { item: ActivityItem }) {
  const amount = BigInt(item.amount);
  const when = item.timestamp ? new Date(item.timestamp * 1000) : null;
  return (
    <Link className="tx-row" to={`/activity/${item.txHash}`}>
      <span className={`tx-icon ${item.direction === 'out' ? 'out' : ''}`}>
        <Icon name={item.direction === 'in' ? 'arrowDownLeft' : 'arrowUpRight'} />
      </span>
      <span className="tx-main">
        <span className="tx-title" style={{ display: 'block' }}>
          {item.direction === 'in' ? 'Received from ' : 'Sent to '}
          {item.counterpartyLabel}
        </span>
        <span className="tx-sub">{when ? when.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Confirmed'}</span>
      </span>
      <span className={`tx-amt ${item.direction}`}>
        {item.direction === 'in' ? '+ ' : '− '}
        {formatInrFromUsdc(amount)}
      </span>
    </Link>
  );
}

export function Countdown({ until, now }: { until: number; now: number }) {
  const left = Math.max(0, until - now);
  return <span className="countdown">{formatDuration(left)}</span>;
}

const PHASE_TEXT: Record<SignPhase, string> = {
  preparing: 'Preparing…',
  signing: 'Confirm with your fingerprint, face or PIN',
  submitting: 'Sending to the test network…',
  confirming: 'Waiting for the network to confirm…',
};

/** Shown while an operation is in flight. Never shows success; the result screen does that after confirmation. */
export function Processing({ phase, title }: { phase: SignPhase | null; title: string }) {
  return (
    <div className="result" role="status" aria-live="polite">
      <div className="flow-icon anim-pulse">
        <Icon name={phase === 'signing' ? 'fingerprint' : 'clock'} />
      </div>
      <h2>{title}</h2>
      <p className="muted" style={{ margin: 0 }}>{phase ? PHASE_TEXT[phase] : 'Working…'}</p>
      <div className="light-stream" style={{ width: 220 }} />
    </div>
  );
}

export function SuccessMark({ fail = false }: { fail?: boolean }) {
  return (
    <div className={`result-badge anim-pop ${fail ? 'fail' : ''}`}>
      {fail ? (
        <Icon name="x" />
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="check-draw" aria-hidden="true">
          <path d="M5 12.5 10 17.5 19.5 7" />
        </svg>
      )}
    </div>
  );
}

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(onDone, 2400);
    return () => window.clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  return (
    <div className="toast" role="status">
      {message}
    </div>
  );
}

export function useCopy(): [string | null, (text: string, label?: string) => void, () => void] {
  const [msg, setMsg] = useState<string | null>(null);
  return [
    msg,
    (text, label = 'Copied') => {
      void navigator.clipboard?.writeText(text).then(
        () => setMsg(label),
        () => setMsg('Copy failed. Select and copy manually.'),
      );
    },
    () => setMsg(null),
  ];
}

export function ExplorerLink({ hash }: { hash: string }) {
  const { config } = useSession();
  if (!config?.explorerUrl) return <span className="mono">{hash}</span>;
  return (
    <a className="link" href={`${config.explorerUrl}/tx/${hash}`} target="_blank" rel="noreferrer noopener">
      View on block explorer <Icon name="external" size={14} />
    </a>
  );
}
