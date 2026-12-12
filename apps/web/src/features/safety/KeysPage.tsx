import { Alert, Card, Icon, StatusBadge } from '@exit/ui';
import { KeyRole } from '@exit/sdk';
import { PageHead } from '../../components/common';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';

/** Registered credential inventory, read from the account contract. */
export function KeysPage() {
  const { user } = useSession();
  const { keys } = useWallet();
  return (
    <div className="narrow">
      <PageHead title="Your keys" back="/safety" />
      <div className="stack">
        {!keys ? <div className="skeleton" style={{ height: 160 }} /> : null}
        {keys?.map((k) => {
          const thisDevice = user?.appKey && k.x.toString() === user.appKey.x && k.y.toString() === user.appKey.y;
          const role = k.role === KeyRole.EXIT ? 'Backup access (Exit Portal)' : 'Everyday key (this app)';
          return (
            <Card tight key={k.index}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <span className="icon-wrap" style={{ display: 'grid', placeItems: 'center', width: 40, height: 40, borderRadius: 12, background: 'var(--elevated)', color: 'var(--accent)' }}>
                  <Icon name={k.role === KeyRole.EXIT ? 'key' : 'phone'} />
                </span>
                <div style={{ flex: 1 }}>
                  <div className="spread">
                    <b>{role}</b>
                    {k.quarantined ? (
                      <StatusBadge tone="danger">Quarantined</StatusBadge>
                    ) : k.active ? (
                      <StatusBadge tone="success">Active</StatusBadge>
                    ) : (
                      <StatusBadge tone="neutral">Removed</StatusBadge>
                    )}
                  </div>
                  <div className="hint">
                    Added {new Date(k.addedAt * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    {thisDevice ? ' · this device' : ''}
                  </div>
                  <details className="advanced">
                    <summary>Public key</summary>
                    <div className="mono">x: 0x{k.x.toString(16).padStart(64, '0')}</div>
                    <div className="mono">y: 0x{k.y.toString(16).padStart(64, '0')}</div>
                  </details>
                </div>
              </div>
            </Card>
          );
        })}
        <Alert tone="info">
          Keys are passkeys: the private part never leaves the device or password manager that created it. Quarantined keys were replaced by a new-phone request and can no longer sign.
        </Alert>
      </div>
    </div>
  );
}
