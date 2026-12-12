import { NavLink, Outlet, Link } from 'react-router-dom';
import { Icon, Logo, StatusBadge, ThemeSwitcher, type IconName } from '@exit/ui';
import { useSession } from '../state/session';
import { useWallet } from '../state/wallet';

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/home', label: 'Home', icon: 'home' },
  { to: '/send', label: 'Send', icon: 'send' },
  { to: '/receive', label: 'Receive', icon: 'receive' },
  { to: '/safety', label: 'Safety Centre', icon: 'shield' },
  { to: '/activity', label: 'Activity', icon: 'activity' },
];

export function DashboardLayout() {
  const { config } = useSession();
  const { unread } = useWallet();
  return (
    <div className="dash">
      <aside className="sidebar" aria-label="Main navigation">
        <div className="logo-wrap">
          <Link to="/home" style={{ textDecoration: 'none', color: 'inherit' }}>
            <Logo size={30} />
          </Link>
        </div>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Icon name={n.icon} />
            {n.label}
          </NavLink>
        ))}
        <NavLink to="/notifications" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
          <Icon name="bell" />
          Notifications
          {unread > 0 ? <span className="count">{unread}</span> : null}
        </NavLink>
        <div className="spacer" />
        <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
          <Icon name="settings" />
          Settings
        </NavLink>
        <NavLink to="/help" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
          <Icon name="help" />
          Help
        </NavLink>
        <div className="sidebar-foot">
          <ThemeSwitcher />
          <StatusBadge tone="neutral" icon="layers">
            {config?.chainLabel ?? 'Testnet'} · test funds only
          </StatusBadge>
        </div>
      </aside>
      <main className="main" id="main">
        <div className="main-inner">
          <div className="mobile-theme">
            <Logo size={22} />
            <ThemeSwitcher compact />
          </div>
          <Outlet />
        </div>
      </main>
      <nav className="bottom-nav" aria-label="Main navigation">
        <NavLink to="/home" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="home" />
          Home
        </NavLink>
        <NavLink to="/activity" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="activity" />
          Activity
        </NavLink>
        <NavLink to="/send" className={({ isActive }) => `send-fab ${isActive ? 'active' : ''}`}>
          <span className="fab">
            <Icon name="send" />
          </span>
          Send
        </NavLink>
        <NavLink to="/safety" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="shield" />
          Safety
        </NavLink>
        <NavLink to="/settings" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="settings" />
          Settings
        </NavLink>
      </nav>
    </div>
  );
}
