import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Icon, StatusBadge, ThemeSwitcher, useTheme } from '@exit/ui';
import { formatDuration, prettyPhone, rateLabel } from '@exit/sdk';
import { PageHead, Toast, useCopy } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import type { User } from '../../lib/types';
import { useSession } from '../../state/session';
import { exitPortalUrl } from '../../lib/exit-portal';
import { SecurityCard } from './SecurityCard';

export function SettingsPage() {
  const navigate = useNavigate();
  const { user, config, setUser, signOut } = useSession();
  const { theme } = useTheme();
  const [name, setName] = useState(user?.displayName ?? '');
  const [editing, setEditing] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, copy, clear] = useCopy();
  if (!user || !config) return null;
  const d = config.deployment;

  const saveName = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) return;
    setError(null);
    setSavingName(true);
    try {
      const r = await api<{ user: User }>('/auth/profile', { body: { displayName: name.trim() } });
      setUser(r.user);
      setName(r.user.displayName ?? '');
      setSaved('Name saved');
      setEditing(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingName(false);
    }
  };
  const cancelEdit = () => {
    setName(user.displayName ?? '');
    setError(null);
    setEditing(false);
  };

  return (
    <>
      <PageHead title="Settings" />
      <div className="home-grid">
        <Card>
          <h2 className="card-title">
            <Icon name="user" /> Profile
          </h2>
          <div className="stack">
            {editing ? (
              <form className="field" onSubmit={saveName}>
                <label className="field-label" htmlFor="dn">
                  Name
                </label>
                <input
                  id="dn"
                  className="input"
                  value={name}
                  maxLength={40}
                  autoFocus
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') cancelEdit();
                  }}
                />
                <div className="row" style={{ gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                  <Button type="submit" loading={savingName} disabled={!name.trim() || name.trim() === (user.displayName ?? '')}>
                    Save
                  </Button>
                  <Button type="button" variant="ghost" onClick={cancelEdit} disabled={savingName}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="muted">Name</span>
                <span className="row" style={{ gap: 10, minWidth: 0 }}>
                  <b style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{user.displayName ?? 'Not set'}</b>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon="edit"
                    aria-label="Edit name"
                    onClick={() => {
                      setName(user.displayName ?? '');
                      setEditing(true);
                    }}
                  >
                    Edit
                  </Button>
                </span>
              </div>
            )}
            <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="muted">Email (sign-in &amp; alerts)</span>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <b>{user.email ?? 'Not added'}</b> {user.emailVerified ? <StatusBadge tone="success">Verified</StatusBadge> : null}
              </span>
            </div>
            <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="muted">Phone (pay me on)</span>
              <span>
                <b className="tabular">{prettyPhone(user.phone)}</b> <StatusBadge tone="warning">Test mode</StatusBadge>
              </span>
            </div>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Card>
        <Card>
          <h2 className="card-title">
            <Icon name={theme === 'obsidian-vault' ? 'moon' : 'sun'} /> Appearance
          </h2>
          <div className="stack">
            <ThemeSwitcher />
            <p className="hint" style={{ margin: 0 }}>
              Obsidian Vault and Lunar Finance are the same app. Switching never signs anything, resets forms or changes security settings.
            </p>
          </div>
        </Card>
        <Card>
          <h2 className="card-title">
            <Icon name="bell" /> Notifications &amp; help
          </h2>
          <div className="access-list">
            <Link className="access-row" to="/notifications">
              <span className="icon-wrap"><Icon name="bell" /></span>
              <span className="t">Notification history</span>
              <Icon name="chevronRight" className="icon chev" />
            </Link>
            <Link className="access-row" to="/help">
              <span className="icon-wrap"><Icon name="help" /></span>
              <span className="t">Help &amp; support</span>
              <Icon name="chevronRight" className="icon chev" />
            </Link>
            <Link className="access-row" to="/download">
              <span className="icon-wrap"><Icon name="download" /></span>
              <span className="t">Install app / Android</span>
              <Icon name="chevronRight" className="icon chev" />
            </Link>
            <a className="access-row" href={exitPortalUrl(config.exitOrigin, 'unlock', { account: user.account ?? '' })} target="_blank" rel="noopener">
              <span className="icon-wrap"><Icon name="key" /></span>
              <span className="t">Open the Exit Portal</span>
              <Icon name="external" className="icon chev" />
            </a>
          </div>
        </Card>
        <Card>
          <h2 className="card-title">
            <Icon name="info" /> About EXIT
          </h2>
          <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
            EXIT. Exit-Proof Wallet is a testnet prototype for Code Relay 5.0 (Web3 PS3). Test USDC has no value. Sign-in uses real email codes; phone numbers are in test mode (no SMS). Not audited. No real money.
          </p>
          <details className="advanced">
            <summary>Advanced wallet information</summary>
            <div className="kv" style={{ marginTop: 10, fontSize: 13 }}>
              <div>
                <span className="k">Wallet</span>
                <button className="link mono" onClick={() => copy(user.account ?? '', 'Address copied')}>{user.account}</button>
              </div>
              <div><span className="k">Network</span><span className="v">{config.chainLabel} ({config.chainId})</span></div>
              <div><span className="k">EntryPoint (v0.6)</span><span className="v mono">{d.entryPoint}</span></div>
              <div><span className="k">Account factory</span><span className="v mono">{d.factory}</span></div>
              <div><span className="k">Escrow</span><span className="v mono">{d.escrow}</span></div>
              <div><span className="k">Test token</span><span className="v mono">{d.token}</span></div>
              <div><span className="k">Timings</span><span className="v">{d.params.profile} · recovery {formatDuration(d.params.recoveryDelay)} · proof {formatDuration(d.params.proofTtl)}</span></div>
              <div><span className="k">Rate</span><span className="v">{rateLabel()}</span></div>
            </div>
          </details>
        </Card>
        <SecurityCard />
        <div className="span-2">
          <Button
            variant="danger"
            icon="logout"
            onClick={async () => {
              await signOut();
              navigate('/', { replace: true });
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
      <Toast message={msg ?? saved} onDone={() => { clear(); setSaved(null); }} />
    </>
  );
}
