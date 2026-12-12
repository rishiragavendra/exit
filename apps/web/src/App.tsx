import { RouterProvider } from 'react-router-dom';
import { Button, Icon, Logo, ThemeProvider, ThemeSwitcher } from '@exit/ui';
import { SessionProvider, useSession } from './state/session';
import { WalletProvider } from './state/wallet';
import { router } from './router';

function Gate() {
  const { status, retry } = useSession();
  if (status === 'loading') {
    return (
      <div className="api-down" aria-busy="true">
        <div className="center">
          <Logo size={44} />
          <div className="light-stream" style={{ width: 160, margin: '18px auto 0' }} />
        </div>
      </div>
    );
  }
  if (status === 'api-down') return <ApiDown onRetry={retry} />;
  return (
    <WalletProvider>
      <RouterProvider router={router} />
    </WalletProvider>
  );
}

/** When the main service is unreachable, point people at the independent exit instead of a blank page. */
function ApiDown({ onRetry }: { onRetry: () => void }) {
  const exitOrigin = (import.meta.env.VITE_EXIT_ORIGIN as string | undefined) ?? 'http://exit.localhost:5174';
  return (
    <div className="api-down">
      <div className="card narrow stack" style={{ textAlign: 'center' }}>
        <div className="spread">
          <Logo size={28} />
          <ThemeSwitcher compact />
        </div>
        <div className="flow-icon">
          <Icon name="wifiOff" />
        </div>
        <h1 style={{ margin: 0, fontSize: 26 }}>EXIT is unavailable right now</h1>
        <p className="muted" style={{ margin: 0 }}>
          The main app or its service cannot be reached. Your test funds are held by your wallet on the network, not by this app.
        </p>
        <Button onClick={onRetry} icon="refresh" block>
          Try again
        </Button>
        <a className="btn btn-secondary btn-block" href={exitOrigin} rel="noopener">
          <Icon name="key" />
          <span>Use backup access (Exit Portal)</span>
        </a>
        <p className="hint" style={{ margin: 0 }}>
          The Exit Portal is a separate site with its own backup passkey. It works only if you set up backup access earlier.
        </p>
      </div>
    </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <SessionProvider>
        <Gate />
      </SessionProvider>
    </ThemeProvider>
  );
}
