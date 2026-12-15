import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Icon, StatusBadge } from '@exit/ui';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../state/session';

interface SessionRow {
  id: string;
  current: boolean;
  status: 'active' | 'signed_out' | 'expired';
  method: string;
  device: string;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  endedAt: string | null;
  endedReason: string | null;
}

interface EventRow {
  id: string;
  kind: string;
  device: string;
  ip: string | null;
  phone: string | null;
  detail: string | null;
  at: string;
}

const EVENT_LABEL: Record<string, string> = {
  email_code_sent: 'Sign-in code emailed',
  email_code_failed: 'Wrong email code entered',
  email_verified: 'Email verified',
  signup: 'Account created',
  login: 'Signed in',
  phone_code_sent: 'Phone code requested (test mode)',
  phone_linked: 'Phone number added (test mode)',
  account_merged: 'Email linked to an existing phone account',
  logout: 'Signed out',
  session_revoked: 'Another device signed out',
  sessions_revoked_others: 'All other devices signed out',
  wallet_created: 'Wallet created',
  recovery_requested: 'New phone request started',
};

const WARN = new Set(['email_code_failed', 'recovery_requested']);

function when(iso: string): string {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Settings → Security: active sessions (sign out any device) and the security activity log. */
export function SecurityCard() {
  const navigate = useNavigate();
  const { setUser } = useSession();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, e] = await Promise.all([api<{ sessions: SessionRow[] }>('/auth/sessions'), api<{ events: EventRow[] }>('/auth/events')]);
      setSessions(s.sessions);
      setEvents(e.events);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      const r = await api<{ signedOutHere: boolean }>('/auth/sessions/revoke', { body: { id } });
      if (r.signedOutHere) {
        setUser(null);
        navigate('/', { replace: true });
        return;
      }
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const revokeOthers = async () => {
    setBusy('others');
    setError(null);
    try {
      await api('/auth/sessions/revoke-others', { body: {} });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const active = sessions?.filter((s) => s.status === 'active') ?? [];
  const past = sessions?.filter((s) => s.status !== 'active') ?? [];

  return (
    <Card className="span-2">
      <h2 className="card-title">
        <Icon name="shield" /> Security
      </h2>
      <div className="stack">
        <div className="spread" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <b>Signed-in devices</b>
          {active.length > 1 ? (
            <Button variant="secondary" size="sm" onClick={revokeOthers} loading={busy === 'others'}>
              Sign out all other devices
            </Button>
          ) : null}
        </div>
        {sessions === null && !error ? <div className="skeleton" style={{ height: 56 }} /> : null}
        <div className="access-list">
          {active.map((s) => (
            <div key={s.id} className="access-row" style={{ cursor: 'default' }}>
              <span className="icon-wrap">
                <Icon name={/Android|iOS/.test(s.device) ? 'phone' : 'layers'} />
              </span>
              <span style={{ minWidth: 0 }}>
                <span className="t" style={{ display: 'block' }}>
                  {s.device} {s.current ? <StatusBadge tone="success">This device</StatusBadge> : null}
                </span>
                <span className="d">
                  Signed in {when(s.createdAt)} · active {when(s.lastSeenAt)}
                  {s.ip ? ` · IP ${s.ip}` : ''}
                </span>
              </span>
              <Button variant="ghost" size="sm" onClick={() => revoke(s.id)} loading={busy === s.id} style={{ marginLeft: 'auto', justifySelf: 'end' }}>
                Sign out
              </Button>
            </div>
          ))}
        </div>
        {past.length ? (
          <details className="advanced">
            <summary>Earlier sessions ({past.length})</summary>
            <div className="tx-list" style={{ marginTop: 8 }}>
              {past.map((s) => (
                <div key={s.id} className="spread" style={{ fontSize: 13, padding: '6px 0' }}>
                  <span>
                    {s.device}
                    {s.ip ? ` · ${s.ip}` : ''}
                  </span>
                  <span className="muted">
                    {s.status === 'expired' ? 'Expired' : s.endedReason === 'revoked' ? 'Signed out remotely' : 'Signed out'} · {when(s.endedAt ?? s.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </details>
        ) : null}

        <b style={{ marginTop: 8 }}>Security activity</b>
        {events === null && !error ? <div className="skeleton" style={{ height: 80 }} /> : null}
        {events && events.length === 0 ? <p className="muted" style={{ margin: 0 }}>No activity yet.</p> : null}
        <div className="tx-list">
          {(showAll ? events : events?.slice(0, 6))?.map((e) => (
            <div key={e.id} className="spread" style={{ fontSize: 14, padding: '8px 0', gap: 12 }}>
              <span style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <Icon name={WARN.has(e.kind) ? 'alert' : 'check'} size={16} />
                <span>
                  <span style={{ display: 'block', fontWeight: 600 }}>
                    {EVENT_LABEL[e.kind] ?? e.kind}
                    {e.phone ? ` · ${e.phone}` : ''}
                  </span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {e.device}
                    {e.ip ? ` · IP ${e.ip}` : ''}
                  </span>
                </span>
              </span>
              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {when(e.at)}
              </span>
            </div>
          ))}
        </div>
        {events && events.length > 6 ? (
          <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show less' : `Show all ${events.length}`}
          </Button>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </Card>
  );
}
