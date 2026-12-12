import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Icon, type IconName } from '@exit/ui';
import { PageHead } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import type { Notification } from '../../lib/types';
import { useWallet } from '../../state/wallet';

const ICONS: Record<string, IconName> = { payment: 'arrowDownLeft', backup: 'shieldCheck', alert: 'alert', security: 'lock' };

export function InboxPage() {
  const [items, setItems] = useState<Notification[] | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { refreshNotifications } = useWallet();

  const load = async () => {
    try {
      const r = await api<{ notifications: Notification[]; syncError: string | null }>('/notifications');
      setItems(r.notifications);
      setSyncError(r.syncError);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const markAll = async () => {
    await api('/notifications/read-all', { body: {} });
    await load();
    await refreshNotifications();
  };

  return (
    <div className="narrow">
      <PageHead
        title="Notifications"
        right={
          items?.some((n) => !n.read) ? (
            <Button size="sm" variant="ghost" onClick={markAll}>
              Mark all read
            </Button>
          ) : null
        }
      />
      <div className="stack">
        {syncError ? <Alert tone="warning">{syncError}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!items && !error ? <div className="skeleton" style={{ height: 200 }} /> : null}
        {items?.length === 0 ? <div className="empty">No notifications yet.</div> : null}
        {items?.map((n) => (
          <div key={n.id} className={`alert ${n.kind === 'alert' ? 'alert-danger' : n.kind === 'backup' ? 'alert-success' : ''}`} style={{ opacity: n.read ? 0.75 : 1 }}>
            <Icon name={ICONS[n.kind] ?? 'bell'} />
            <div style={{ flex: 1 }}>
              <div className="spread">
                <b>{n.title}</b>
                {!n.read ? <span className="badge badge-info">New</span> : null}
              </div>
              <div className="muted" style={{ fontSize: 14 }}>{n.body}</div>
              <div className="hint" style={{ marginTop: 4 }}>
                {new Date(n.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                {n.txHash ? (
                  <>
                    {' · '}
                    <Link className="link" to={`/activity/${n.txHash}`}>
                      Details
                    </Link>
                  </>
                ) : null}
                {n.kind === 'alert' ? (
                  <>
                    {' · '}
                    <Link className="link" to="/recovery/status">
                      Review
                    </Link>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
