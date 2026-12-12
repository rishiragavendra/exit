import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button } from '@exit/ui';
import { isSyntheticPhone, normalizePhone } from '@exit/sdk';
import { FlowLayout } from '../../layouts/FlowLayout';
import { api, errorMessage } from '../../lib/api';
import { otpTicket, type OtpTicket } from './onboarding';

export function PhonePage() {
  const navigate = useNavigate();
  const [digits, setDigits] = useState(() => otpTicket.load()?.phone.slice(3) ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const phone = normalizePhone(digits);
    if (!phone) return setError('Enter a 10-digit mobile number.');
    if (!isSyntheticPhone(phone)) return setError('This prototype only accepts synthetic test numbers: 90000 00000 to 90000 99999.');
    setBusy(true);
    try {
      const r = await api<OtpTicket>('/auth/otp/request', { body: { phone } });
      otpTicket.save({ challengeId: r.challengeId, phone: r.phone, testCode: r.testCode, expiresAt: r.expiresAt });
      navigate('/verify');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FlowLayout
      back="/"
      footer={
        <>
          <Button block type="submit" form="phone-form" loading={busy} iconRight="arrowRight">
            Continue
          </Button>
          <div className="fine">Testnet prototype · synthetic identity only</div>
        </>
      }
    >
      <h1>Let's get started.</h1>
      <p className="lead">Enter your mobile number. We'll send a one-time code.</p>
      <form id="phone-form" onSubmit={submit} className="stack" noValidate>
        <div className="field">
          <label className="field-label" htmlFor="phone">
            Mobile number
          </label>
          <div className="input-group">
            <span className="prefix">+91</span>
            <input
              id="phone"
              className="input tabular"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="90000 00001"
              value={digits}
              aria-invalid={!!error}
              aria-describedby="phone-hint"
              onChange={(e) => setDigits(e.target.value.replace(/[^\d ]/g, '').slice(0, 11))}
              autoFocus
            />
          </div>
          <span className="hint" id="phone-hint">
            Use any test number from 90000 00000 to 90000 99999. No real SMS is sent.
          </span>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </FlowLayout>
  );
}
