import type { ReactNode } from 'react';
import { Art } from './Art';

/** The hero balance panel from the concept boards: rupee figure, asset label, actions, shield art. */
export function BalanceCard({
  inr,
  assetLine,
  actions,
  loading,
  footer,
}: {
  inr: string;
  assetLine: ReactNode;
  actions?: ReactNode;
  loading?: boolean;
  footer?: ReactNode;
}) {
  return (
    <section className="card balance-card sheen" aria-label="Available balance">
      <div className="balance-art">
        <Art name="shield" width={118} />
      </div>
      <div className="balance-label">Available balance</div>
      <div className={`balance-amount tabular ${loading ? 'skeleton' : ''}`} aria-live="polite">
        {inr}
      </div>
      <div className="balance-asset">{assetLine}</div>
      {actions ? <div className="balance-actions">{actions}</div> : null}
      {footer ? <div className="balance-footer">{footer}</div> : null}
    </section>
  );
}
