import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Alert, Button, Icon } from '@exit/ui';
import { FlowLayout } from '../../layouts/FlowLayout';
import { api, errorMessage } from '../../lib/api';
import type { User } from '../../lib/types';
import { useSession } from '../../state/session';
import { emailTicket, nextStep, type EmailTicket } from './onboarding';

const RESEND_SEC = 30;

/** Step 2: the six-digit code from the email. */
export function OtpPage() {
  const navigate = useNavigate();
  const { setUser } = useSession();
  const [ticket, setTicket] = useState<EmailTicket | null>(() => emailTicket.load());
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_SEC);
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
      const r = await api<{ user: User }>('/auth/email/verify', { body: { challengeId: ticket.challengeId, code } });
      emailTicket.clear();
      setUser(r.user);
      navigate(nextStep(r.user), { replace: true });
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
    setInfo(null);
    try {
      const r = await api<EmailTicket>('/auth/email/request', { body: { email: ticket.email } });
      const t: EmailTicket = { challengeId: r.challengeId, email: r.email, delivery: r.delivery, devCode: r.devCode, expiresAt: r.expiresAt };
      emailTicket.save(t);
      setTicket(t);
      setCooldown(RESEND_SEC);
      setCode('');
      setInfo('A new code is on its way. Use the newest email.');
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
      <p className="lead">
        Enter the six-digit code we emailed to <b>{ticket.email}</b>.{' '}
        <button
          type="button"
          className="link"
          onClick={() => {
            emailTicket.clear();
            navigate('/start');
          }}
        >
          Change email
        </button>
      </p>
      {ticket.delivery === 'screen' && ticket.devCode ? (
        <div className="test-code" aria-live="polite">
          <Icon name="info" />
          <span>
            Development code: <b>{ticket.devCode}</b>
            <br />
            <span className="hint">This server has no email settings, so the code is shown here. Real deployments email it.</span>
          </span>
        </div>
      ) : (
        <div className="test-code" aria-live="polite">
          <Icon name="mail" />
          <span>
            Code sent to {ticket.email}
            <br />
            <span className="hint">It expires in 5 minutes. Not there? Check spam or promotions.</span>
          </span>
        </div>
      )}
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
        {info ? <Alert tone="info">{info}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </FlowLayout>
  );
}
