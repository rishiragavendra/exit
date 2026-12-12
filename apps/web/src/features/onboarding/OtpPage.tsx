import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Alert, Button, Icon } from '@exit/ui';
import { prettyPhone } from '@exit/sdk';
import { FlowLayout } from '../../layouts/FlowLayout';
import { api, errorMessage } from '../../lib/api';
import type { User } from '../../lib/types';
import { useSession } from '../../state/session';
import { returnTo } from '../../state/payment-draft';
import { deviceMark, otpTicket, type OtpTicket } from './onboarding';

export function OtpPage() {
  const navigate = useNavigate();
  const { setUser } = useSession();
  const [ticket, setTicket] = useState<OtpTicket | null>(() => otpTicket.load());
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(15);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setInterval(() => setCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => window.clearInterval(t);
  }, []);

  if (!ticket) return <Navigate to="/start" replace />;

  const verify = async (e?: FormEvent) => {
    e?.preventDefault();
    if (code.length !== 6) return setError('Enter the 6-digit code.');
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ user: User }>('/auth/otp/verify', { body: { challengeId: ticket.challengeId, code } });
      otpTicket.clear();
      setUser(r.user);
      if (!r.user.account) navigate('/secure', { replace: true });
      else if (deviceMark.is(r.user.account)) navigate(returnTo.take() ?? '/home', { replace: true });
      else navigate('/welcome-back', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const r = await api<OtpTicket>('/auth/otp/request', { body: { phone: ticket.phone } });
      const t = { challengeId: r.challengeId, phone: r.phone, testCode: r.testCode, expiresAt: r.expiresAt };
      otpTicket.save(t);
      setTicket(t);
      setCooldown(15);
      setCode('');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <FlowLayout
      back="/start"
      footer={
        <>
          <Button block type="submit" form="otp-form" loading={busy} disabled={code.length !== 6}>
            Verify code
          </Button>
          <Button block variant="ghost" onClick={resend} disabled={cooldown > 0}>
            {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
          </Button>
        </>
      }
    >
      <h1>Confirm it's you.</h1>
      <p className="lead">Enter the six-digit code for {prettyPhone(ticket.phone)}.</p>
      <div className="test-code" aria-live="polite">
        <Icon name="info" />
        <span>
          Test code: <b>{ticket.testCode}</b>
          <br />
          <span className="hint">Synthetic OTP. No SMS is sent in this prototype.</span>
        </span>
      </div>
      <form id="otp-form" onSubmit={verify} className="stack">
        <label className="sr-only" htmlFor="otp">
          Six-digit code
        </label>
        <div className="otp" onClick={() => inputRef.current?.focus()}>
          <input
            ref={inputRef}
            id="otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            autoFocus
            aria-invalid={!!error}
          />
          <div className="otp-boxes" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className={`otp-box ${i === code.length ? 'current' : ''}`}>
                {code[i] ? '•' : ''}
              </div>
            ))}
          </div>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </FlowLayout>
  );
}
