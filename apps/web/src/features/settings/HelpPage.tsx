import { Alert, Card } from '@exit/ui';
import { PageHead } from '../../components/common';

const FAQ = [
  ['Is this real money?', 'No. EXIT runs on a test network with test USDC that has no value. Sign-in uses a real one-time code sent to your email. Phone numbers are in test mode: they are not verified by SMS yet.'],
  ['Who holds my money?', 'Your wallet is a smart contract controlled by your passkeys. EXIT\'s server pays network fees and checks email codes, but it cannot sign payments for you.'],
  ['Can I use my PIN instead of my fingerprint?', 'Yes. Your passkey unlocks with whatever your device uses: PIN, fingerprint or face. On Windows, choose "More choices", then "PIN", in the Windows Security window (set a PIN first in Settings > Accounts > Sign-in options). On a phone, use your screen-lock PIN or pattern. If the window only offers a security key or a phone, the passkey is not saved on this device: use the device that created it, or "This is a new phone".'],
  ['What is backup access?', 'A second passkey on a separate EXIT website (the Exit Portal). It can withdraw everything even if this app or its server is gone.'],
  ['Why is my daily limit low?', 'New wallets start at 25 test USDC per day. After you check your backup once, the network raises it to 250 for 90 days.'],
  ['I lost my phone. What now?', 'If you set up backup access, open the Exit Portal and withdraw or cancel any unwanted request. Otherwise sign in on a new phone and make a new-phone request; it completes after a safety delay unless cancelled.'],
  ['Someone started a new-phone request and it was not me.', 'Open Safety Centre on your phone and cancel it, or cancel it from the Exit Portal with your backup key.'],
  ['What does the fee mean?', 'Network fees are paid by the EXIT demo relay, so you pay ₹0. This is a testnet sponsorship, not a promise for production.'],
] as const;

export function HelpPage() {
  return (
    <div className="narrow">
      <PageHead title="Help & support" />
      <div className="stack">
        {FAQ.map(([q, a]) => (
          <Card tight key={q}>
            <b>{q}</b>
            <p className="muted" style={{ margin: '6px 0 0', fontSize: 14.5 }}>{a}</p>
          </Card>
        ))}
        <Alert tone="info">This is a hackathon prototype. For issues, contact the EXIT team at the event.</Alert>
      </div>
    </div>
  );
}
