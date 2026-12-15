import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Icon } from '@exit/ui';
import { formatInrFromUsdc, formatUsdc, inrPaiseToUsdc, normalizePhone, parseInrToPaise } from '@exit/sdk';
import { PageHead } from '../../components/common';
import { setDraft, usePaymentDraft } from '../../state/payment-draft';
import { useWallet } from '../../state/wallet';
import { useSession } from '../../state/session';

export function SendPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const draft = usePaymentDraft();
  const { status } = useWallet();
  const { user } = useSession();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const to = params.get('to');
    const amount = params.get('amount');
    if (to || amount) setDraft({ phone: to ?? draft.phone, inr: amount ?? draft.inr });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  let usdc: bigint | null = null;
  let amountError: string | null = null;
  if (draft.inr.trim()) {
    try {
      usdc = inrPaiseToUsdc(parseInrToPaise(draft.inr));
      if (usdc <= 0n) amountError = 'Enter an amount above zero.';
    } catch (e) {
      amountError = (e as Error).message;
    }
  }
  const remaining = status ? (status.dailyLimit > status.spentToday ? status.dailyLimit - status.spentToday : 0n) : null;

  const next = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const phone = normalizePhone(draft.phone);
    if (!phone) return setError('Enter the recipient\'s phone number (6 to 15 digits).');
    if (phone === user?.phone) return setError('That is your own number. Use Receive to get money.');
    if (!usdc || amountError) return setError(amountError ?? 'Enter an amount.');
    if (status && usdc > status.balance) return setError('That is more than your balance.');
    if (remaining !== null && usdc > remaining) return setError(`Your daily limit allows ${formatInrFromUsdc(remaining)} more today. Check your backup to raise it.`);
    navigate('/send/review');
  };

  return (
    <div className="narrow">
      <PageHead title="Send money" back="/home" />
      <form className="stack" onSubmit={next} noValidate>
        <div className="field">
          <label className="field-label" htmlFor="to">
            To
          </label>
          <div className="input-group">
            <span className="prefix">
              <Icon name="user" />
            </span>
            <span className="prefix" style={{ borderRight: 0, paddingRight: 0 }}>+91</span>
            <input
              id="to"
              className="input tabular"
              inputMode="numeric"
              placeholder="98765 43210"
              autoComplete="tel-national"
              value={draft.phone}
              onChange={(e) => setDraft({ phone: e.target.value.replace(/[^\d +]/g, '').slice(0, 14) })}
            />
          </div>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="amount">
            Amount
          </label>
          <div className="amount-box">
            <div className="amount-input">
              <span aria-hidden="true">₹</span>
              <input
                id="amount"
                inputMode="decimal"
                placeholder="0"
                value={draft.inr}
                aria-invalid={!!amountError}
                onChange={(e) => setDraft({ inr: e.target.value.replace(/[^\d.,]/g, '').slice(0, 12) })}
              />
            </div>
            <div className="sub tabular">
              {usdc && !amountError ? `≈ ${formatUsdc(usdc)} USDC (test)` : 'USDC equivalent · Test wallet'}
            </div>
          </div>
          {amountError ? <span className="error-text">{amountError}</span> : null}
        </div>
        <Card tight>
          <div className="spread" style={{ fontSize: 14 }}>
            <span className="row" style={{ gap: 8 }}>
              <Icon name="bolt" /> Fee: ₹0 (sponsored demo)
            </span>
            {remaining !== null ? <span className="muted tabular">You can send {formatInrFromUsdc(remaining)} more today</span> : null}
          </div>
        </Card>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button type="submit" block iconRight="arrowRight">
          Continue
        </Button>
      </form>
    </div>
  );
}
