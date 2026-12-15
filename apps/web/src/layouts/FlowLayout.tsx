import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Art, Icon, Logo, ThemeSwitcher, type ArtName } from '@exit/ui';

const FEATURES = [
  { icon: 'phone' as const, title: 'Easy for anyone', text: 'No seed phrase. Just your email, a phone number and a passkey.' },
  { icon: 'shieldCheck' as const, title: 'Prove your backup', text: 'Rehearse recovery before you ever need it.' },
  { icon: 'logout' as const, title: 'Never get locked in', text: 'Independent emergency access, even if the app is gone.' },
];

/**
 * Focused full-screen steps (onboarding, payments, results). Desktop shows the brand story and
 * theme art on the left; mobile shows only the step. The theme switch is visible on every step.
 */
export function FlowLayout({
  children,
  footer,
  back,
  art = 'hero',
  hideStory = false,
}: {
  children: ReactNode;
  footer?: ReactNode;
  back?: string | true;
  art?: ArtName;
  hideStory?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <div className="flow" style={hideStory ? { gridTemplateColumns: '1fr' } : undefined}>
      {!hideStory ? (
        <section className="flow-story" aria-hidden="false">
          <Link to="/" style={{ textDecoration: 'none', color: 'inherit' }}>
            <Logo size={44} />
          </Link>
          <div>
            <div style={{ fontSize: 22, fontWeight: 750, marginBottom: 8 }}>Exit-Proof Wallet</div>
            <div className="tagline">
              Get money with your phone number. Keep control. <em>And always have a way out.</em>
            </div>
          </div>
          <div className="feature-list">
            {FEATURES.map((f) => (
              <div className="feature" key={f.title}>
                <span className="f-icon">
                  <Icon name={f.icon} />
                </span>
                <div>
                  <div className="f-title">{f.title}</div>
                  <div className="f-text">{f.text}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="story-art">
            <Art name={art} width={300} float />
          </div>
        </section>
      ) : null}
      <section className="flow-panel">
        <div className="flow-top">
          {back ? (
            <button className="back-btn" aria-label="Back" onClick={() => (back === true ? navigate(-1) : navigate(back))}>
              <Icon name="arrowLeft" />
            </button>
          ) : (
            <Logo size={24} />
          )}
          <ThemeSwitcher compact />
        </div>
        <div className="flow-body">{children}</div>
        {footer ? <div className="flow-foot">{footer}</div> : null}
      </section>
    </div>
  );
}
