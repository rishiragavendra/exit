import type { ReactNode } from 'react';
import { Icon } from './Icon';

/** Safety Centre summary card. `state` must come from confirmed chain data, never from a click. */
export function SecurityCard({
  state,
  title,
  detail,
  action,
  children,
}: {
  state: 'verified' | 'unverified' | 'missing' | 'alert' | 'loading';
  title: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const icon = state === 'verified' ? 'check' : state === 'alert' ? 'alert' : state === 'missing' ? 'key' : 'shield';
  return (
    <section className={`card security-card security-${state}`} aria-label="Safety Centre">
      <h2 className="card-title">
        <Icon name="shieldCheck" /> Safety Centre
      </h2>
      <div className={`security-status security-status-${state}`}>
        <span className={`security-icon ${state === 'verified' ? 'status-ok-icon' : ''}`}>
          <Icon name={icon} />
        </span>
        <div>
          <div className="security-title">{title}</div>
          {detail ? <div className="security-detail">{detail}</div> : null}
        </div>
      </div>
      {action ? <div className="security-action">{action}</div> : null}
      {children}
    </section>
  );
}
