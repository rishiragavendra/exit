import { useEffect, useState } from 'react';
import { Alert, Button, Card, Icon } from '@exit/ui';
import { FlowLayout } from '../../layouts/FlowLayout';
import { canInstall, onInstallAvailable, promptInstall } from '../../pwa';

const APK_URL = import.meta.env.VITE_APK_URL as string | undefined;
const APK_LABEL = (import.meta.env.VITE_APK_LABEL as string | undefined) ?? 'debug build';

export function DownloadPage() {
  const [installable, setInstallable] = useState(canInstall());
  const [installed, setInstalled] = useState(false);
  useEffect(() => onInstallAvailable(() => setInstallable(true)), []);
  const standalone = typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches;
  return (
    <FlowLayout back="/" art="vault">
      <h1>Get EXIT on your phone</h1>
      <p className="lead">EXIT is one app: the same screens, themes and wallet on the web, as an installed app, and on Android.</p>
      <Card>
        <div className="stack">
          <div className="row">
            <Icon name="download" />
            <b>Install from your browser</b>
          </div>
          {standalone ? (
            <Alert tone="success">You are already using the installed app.</Alert>
          ) : installable ? (
            <Button
              onClick={async () => setInstalled(await promptInstall())}
              icon="plus"
            >
              {installed ? 'Installed' : 'Install EXIT'}
            </Button>
          ) : (
            <p className="hint" style={{ margin: 0 }}>
              On Android Chrome open the browser menu and choose "Install app" or "Add to Home screen". On iPhone use Share, then "Add to Home Screen".
            </p>
          )}
        </div>
      </Card>
      <Card>
        <div className="stack">
          <div className="row">
            <Icon name="phone" />
            <b>Android app (APK)</b>
          </div>
          {APK_URL ? (
            <>
              <a className="btn btn-secondary" href={APK_URL} download>
                <Icon name="download" />
                <span>Download APK ({APK_LABEL})</span>
              </a>
              <p className="hint" style={{ margin: 0 }}>
                The Android app opens this same website in a full-screen Trusted Web Activity, so your passkeys, wallet and themes are identical. You may need to allow installs from your browser.
              </p>
            </>
          ) : (
            <p className="hint" style={{ margin: 0 }}>
              No verified Android build is published for this deployment yet. Use the browser install above. Developers: run windows\build-apk.bat with this site's address.
            </p>
          )}
        </div>
      </Card>
    </FlowLayout>
  );
}
