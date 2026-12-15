import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Icon } from '@exit/ui';
import { formatInrFromUsdc, formatUsdc, inrPaiseToUsdc, normalizePhone, parseInrToPaise, prettyPhone } from '@exit/sdk';
import { PageHead } from '../../components/common';
import { clearDraft, setDraft, usePaymentDraft } from '../../state/payment-draft';
import { useWallet } from '../../state/wallet';
import { useSession } from '../../state/session';
import { api } from '../../lib/api';

export function SendPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const draft = usePaymentDraft();
  const { status } = useWallet();
  const { user } = useSession();
  const [error, setError] = useState<string | null>(null);

  // A payment request link (/send?to=…&amount=…&sig=…) fixes the recipient, and the amount when it sets
  // one. The server checks the signature first: a link whose number or amount was edited is not trusted.
  const [requestCheck, setRequestCheck] = useState<'none' | 'checking' | 'ok' | 'altered' | 'unverified'>('none');
  useEffect(() => {
    const to = params.get('to');
    const amount = params.get('amount');
    const sig = params.get('sig');
    if (to && normalizePhone(to)) {
      setRequestCheck('checking');
      setDraft({ phone: '', inr: '', request: null });
      api<{ valid: boolean }>('/wallet/request-link/verify', { body: { to, amount: amount ?? undefined, sig: sig ?? undefined } })
        .then((r) => {
          if (r.valid) {
            const fixedAmount = amount && amount.trim() ? amount : null;
            setDraft({ phone: to, inr: fixedAmount ?? '', request: { phone: to, inr: fixedAmount } });
            setRequestCheck('ok');
          } else {
            // Edited or unsigned link: keep the number visible but editable, and never use its amount.
            setDraft({ phone: to, inr: '', request: null });
            setRequestCheck('altered');
          }
        })
        .catch(() => {
          setDraft({ phone: to, inr: '', request: null });
          setRequestCheck('unverified');
        });
    } else if (amount) {
      setDraft({ inr: amount });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const request = draft.request ?? null;
  const toValue = request ? request.phone : draft.phone;
  const inrValue = request?.inr ?? draft.inr;
  const amountLocked = !!request?.inr;
  const requestPhone = request ? normalizePhone(request.phone) : null;

  let usdc: bigint | null = null;
  let amountError: string | null = null;
  if (inrValue.trim()) {
    try {
      usdc = inrPaiseToUsdc(parseInrToPaise(inrValue));
      if (usdc <= 0n) amountError = 'Enter an amount above zero.';
    } catch (e) {
      amountError = (e as Error).message;
    }
  }
  const remaining = status ? (status.dailyLimit > status.spentToday ? status.dailyLimit - status.spentToday : 0n) : null;

  const next = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const phone = normalizePhone(toValue);
    if (!phone) return setError('Enter the recipient\'s phone number (6 to 15 digits).');
    if (phone === user?.phone) return setError('That is your own number. Use Receive to get money.');
    if (!usdc || amountError) return setError(amountError ?? 'Enter an amount.');
    if (status && usdc > status.balance) return setError('That is more than your balance.');
    if (remaining !== null && usdc > remaining) return setError(`Your daily limit allows ${formatInrFromUsdc(remaining)} more today. Check your backup to raise it.`);
    // Keep the draft exactly as requested before reviewing.
    if (request) setDraft({ phone: request.phone, inr: inrValue });
    navigate('/send/review');
  };

  const declineRequest = () => {
    clearDraft();
    navigate('/home');
  };

  return (
    <div className="narrow">
      <PageHead title="Send money" back="/home" />
      <form className="stack" onSubmit={next} noValidate>
        {requestCheck === 'checking' ? <Alert tone="info">Checking this payment request…</Alert> : null}
        {requestCheck === 'altered' || requestCheck === 'unverified' ? (
          <Alert tone="danger" title={requestCheck === 'altered' ? 'This request link was changed' : 'Could not check this request'}>
            {requestCheck === 'altered'
              ? 'The number or amount in this link is not what was originally requested, so the amount was not filled in. Confirm the amount with the person who asked, or ask them for a new request link.'
              : 'The amount was not filled in because the request could not be verified right now. Confirm it with the person who asked.'}
          </Alert>
        ) : null}
        {request ? (
          <Alert tone="info" title="Payment request">
            {requestPhone ? prettyPhone(requestPhone) : request.phone} asked you to pay
            {amountLocked ? <> <b>₹{request.inr}</b>. The amount is set by the request and can't be changed.</> : ' them. Enter the amount you want to send.'}{' '}
            <button type="button" className="link" onClick={declineRequest}>
              Don't pay this request
            </button>
          </Alert>
        ) : null}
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
              name="recipient-phone"
              autoComplete="off"
              value={toValue}
              readOnly={!!request}
              aria-readonly={!!request}
              onChange={(e) => {
                if (!request) setDraft({ phone: e.target.value.replace(/[^\d +]/g, '').slice(0, 18) });
              }}
            />
            {request ? (
              <span className="prefix" style={{ borderLeft: 0 }} title="Set by the payment request">
                <Icon name="lock" />
              </span>
            ) : null}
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
                value={inrValue}
                readOnly={amountLocked}
                aria-readonly={amountLocked}
                aria-invalid={!!amountError}
                onChange={(e) => {
                  if (!amountLocked) setDraft({ inr: e.target.value.replace(/[^\d.,]/g, '').slice(0, 12) });
                }}
              />
              {amountLocked ? <Icon name="lock" /> : null}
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
        <Button type="submit" block iconRight="arrowRight" disabled={requestCheck === 'checking'}>
          Continue
        </Button>
      </form>
    </div>
  );
}
