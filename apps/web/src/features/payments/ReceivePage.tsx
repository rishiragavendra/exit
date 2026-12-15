import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Alert, Button, Card, Icon } from '@exit/ui';
import { parseInrToPaise, prettyPhone } from '@exit/sdk';
import { PageHead, Toast, useCopy } from '../../components/common';
import { useSession } from '../../state/session';
import { api, errorMessage } from '../../lib/api';
import { publicAppOrigin } from '../../lib/public-origin';
import { shareOrCopy } from './payments';

export function ReceivePage() {
  const { user, config } = useSession();
  const [qr, setQr] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [msg, copy, clear] = useCopy();
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  // Wide screens show the address and QR next to the request card instead of leaving half the page empty.
  const [wide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1101px)').matches);

  useEffect(() => {
    if (!user?.account) return;
    QRCode.toDataURL(user.account, { margin: 1, width: 400, color: { dark: '#14251d', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [user?.account]);

  if (!user?.account) return null;
  let amountOk = true;
  try {
    if (amount) parseInrToPaise(amount);
  } catch {
    amountOk = false;
  }
  // +91 numbers go as national digits (the Send form shows +91); others keep their + country code.
  const toParam = user.phone?.startsWith('+91') ? user.phone.slice(3) : (user.phone ?? '');
  const requestLink = `${publicAppOrigin(config)}/send?to=${encodeURIComponent(toParam)}${amount && amountOk ? `&amount=${encodeURIComponent(amount)}` : ''}`;

  return (
    <div style={{ maxWidth: 1040, marginInline: 'auto' }}>
      <PageHead title="Receive money" back="/home" />
      <div className="split">
        <div className="stack">
          <Card>
            <div className="stack center">
              <div className="muted" style={{ fontWeight: 700 }}>People can pay your number</div>
              <div style={{ fontSize: 28, fontWeight: 800 }} className="tabular">
                {prettyPhone(user.phone)}
              </div>
              <div className="hint">EXIT users send straight to your wallet. Anyone else's payment arrives as a link you claim.</div>
            </div>
          </Card>
          <Card>
            <div className="stack">
              <div style={{ fontWeight: 750 }}>Request a payment</div>
              <div className="amount-box">
                <div className="amount-input">
                  <span aria-hidden="true">₹</span>
                  <input inputMode="decimal" placeholder="Amount (optional)" aria-label="Amount to request" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} style={{ fontSize: 28 }} />
                </div>
              </div>
              {!amountOk ? <span className="error-text">Enter an amount like 1,500</span> : null}
              <Button
                icon="share"
                onClick={async () => {
                  // The server signs the number + amount, so the link cannot be edited to ask for more.
                  let signed: string;
                  try {
                    const s = await api<{ sig: string }>('/wallet/request-link', { body: { amount: amount && amountOk ? amount : undefined } });
                    signed = `${requestLink}&sig=${encodeURIComponent(s.sig)}`;
                  } catch (err) {
                    setShareMsg(errorMessage(err));
                    return;
                  }
                  const r = await shareOrCopy(signed, 'Pay me on EXIT');
                  setShareMsg(r === 'copied' ? 'Request link copied' : r === 'shared' ? 'Shared' : 'Copy failed');
                }}
                disabled={!amountOk}
              >
                Share request link
              </Button>
            </div>
          </Card>
        </div>
        <details className="advanced card card-tight" open={wide}>
          <summary>Advanced: wallet address (testnet)</summary>
          <div className="stack" style={{ marginTop: 12 }}>
            {qr ? (
              <div className="qr">
                <img src={qr} alt="QR code of your wallet address" />
              </div>
            ) : null}
            <div className="mono center">{user.account}</div>
            <Button variant="secondary" icon="copy" onClick={() => copy(user.account!, 'Address copied')}>
              Copy address
            </Button>
            <Alert tone="warning">
              Only send test USDC on {config?.chainLabel}. Tokens sent directly to this address skip the payment-link safety checks.
            </Alert>
          </div>
        </details>
      </div>
      <Toast message={msg ?? shareMsg} onDone={() => { clear(); setShareMsg(null); }} />
      <span className="sr-only">
        <Icon name="qr" />
      </span>
    </div>
  );
}
