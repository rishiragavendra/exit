import { Link, useNavigate } from 'react-router-dom';
import { Art, Button, Card, Icon, Logo, StatusBadge, ThemeSwitcher, useTheme } from '@exit/ui';
import { useSession } from '../../state/session';

export function LandingPage() {
  const navigate = useNavigate();
  const { user, config } = useSession();
  const { theme } = useTheme();
  return (
    <div className="landing">
      <header className="landing-nav">
        <Logo size={30} />
        <nav aria-label="Site">
          <Link className="btn btn-ghost btn-sm hide-sm" to="/how">
            How EXIT works
          </Link>
          <Link className="btn btn-ghost btn-sm hide-sm" to="/download">
            Get the app
          </Link>
          <ThemeSwitcher />
        </nav>
      </header>

      <section className="landing-hero">
        <div className="anim-rise">
          <StatusBadge tone="info" icon="shieldCheck">
            Exit-Proof Wallet · {theme === 'obsidian-vault' ? 'Obsidian Vault' : 'Lunar Finance'}
          </StatusBadge>
          <h1>
            Your money.
            <br />
            Always <span>yours.</span>
          </h1>
          <p className="sub">
            Get money with your phone number and a fingerprint. No seed phrase. And a second, independent way out that you can
            prove works, even if this app disappears.
          </p>
          <div className="cta-row">
            <Button iconRight="arrowRight" onClick={() => navigate(user ? '/secure' : '/start')}>
              Get started
            </Button>
            <Button variant="secondary" onClick={() => navigate('/how')}>
              How EXIT works
            </Button>
          </div>
          <p className="hint" style={{ marginTop: 18 }}>
            Testnet prototype on {config?.chainLabel ?? 'a test network'}. Test USDC has no value; phone numbers are in test mode.
          </p>
        </div>
        <div className="hero-visual anim-rise-2">
          <div className="glow" />
          <Art name="hero" width={420} float label="EXIT security object" />
        </div>
      </section>

      <section className="landing-strip" aria-label="Why EXIT">
        <Card className="anim-rise-2">
          <div className="feature">
            <span className="f-icon">
              <Icon name="bolt" />
            </span>
            <div>
              <div className="f-title">Easy for anyone</div>
              <div className="f-text">Sign up with a phone number and your device's fingerprint, face or PIN. No seed phrase, no gas.</div>
            </div>
          </div>
        </Card>
        <Card className="anim-rise-3">
          <div className="feature">
            <span className="f-icon">
              <Icon name="shieldCheck" />
            </span>
            <div>
              <div className="f-title">Prove your backup</div>
              <div className="f-text">A one-minute Recovery Drill signs a real zero-value proof on chain. Proven backups unlock a higher daily limit.</div>
            </div>
          </div>
        </Card>
        <Card className="anim-rise-3">
          <div className="feature">
            <span className="f-icon">
              <Icon name="logout" />
            </span>
            <div>
              <div className="f-title">Never get locked in</div>
              <div className="f-text">Your backup key lives on a separate website. Withdraw from there even if this app and its server are gone.</div>
            </div>
          </div>
        </Card>
      </section>

      <footer className="landing-foot">
        <span>
          <Logo size={16} /> Invisible complexity. Visible trust. Independent control.
        </span>
        <span>
          <Link className="link" to="/how">
            How it works
          </Link>{' '}
          ·{' '}
          <a className="link" href={config?.exitOrigin ?? '#'} rel="noopener">
            Exit Portal
          </a>{' '}
          ·{' '}
          <Link className="link" to="/download">
            Android &amp; install
          </Link>
        </span>
      </footer>
    </div>
  );
}
