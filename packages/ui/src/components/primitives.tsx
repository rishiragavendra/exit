import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export function Button({
  variant = 'primary',
  size,
  block,
  loading,
  icon,
  iconRight,
  children,
  className = '',
  disabled,
  ...rest
}: {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm';
  block?: boolean;
  loading?: boolean;
  icon?: IconName;
  iconRight?: IconName;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`btn btn-${variant} ${size === 'sm' ? 'btn-sm' : ''} ${block ? 'btn-block' : ''} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      <span>{children}</span>
      {iconRight && !loading ? <Icon name={iconRight} /> : null}
    </button>
  );
}

export function Card({ children, className = '', tight, ...rest }: { tight?: boolean } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`card ${tight ? 'card-tight' : ''} ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function StatusBadge({ tone, children, icon }: { tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral'; children: ReactNode; icon?: IconName }) {
  return (
    <span className={`badge ${tone === 'neutral' ? '' : `badge-${tone}`}`}>
      {icon ? <Icon name={icon} size={14} /> : null}
      {children}
    </span>
  );
}

export function Alert({ tone = 'info', icon, title, children }: { tone?: 'info' | 'warning' | 'danger' | 'success'; icon?: IconName; title?: ReactNode; children?: ReactNode }) {
  const i: IconName = icon ?? (tone === 'danger' ? 'alert' : tone === 'warning' ? 'alert' : tone === 'success' ? 'check' : 'info');
  return (
    <div className={`alert ${tone === 'info' ? '' : `alert-${tone}`}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={i} />
      <div>
        {title ? <div style={{ fontWeight: 700 }}>{title}</div> : null}
        {children ? <div className={title ? 'muted' : undefined} style={title ? { fontSize: 14 } : undefined}>{children}</div> : null}
      </div>
    </div>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo" style={{ fontSize: size, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1 }} aria-label="exit.">
      exit<span className="brand-dot">.</span>
    </span>
  );
}
