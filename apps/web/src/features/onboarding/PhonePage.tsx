import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Alert, Button, Icon, StatusBadge } from '@exit/ui';
import { normalizePhone, prettyPhone } from '@exit/sdk';
import { FlowLayout } from '../../layouts/FlowLayout';
import { api, errorMessage } from '../../lib/api';
import type { User } from '../../lib/types';
import { useSession } from '../../state/session';
import { nextStep } from './onboarding';

interface PhoneTicket {
  challengeId: string;
  phone: string;
  testCode: string;
}

/**
 * Step 3, after email: the phone number people pay you on.
 * TEST MODE: any number is accepted and no SMS is sent; the code is shown here.
 */
export function PhonePage() {
  const navigate = useNavigate();
  const { user, setUser } = useSession();
  const [digits, setDigits] = useState('');
  const [ticket, setTicket] = useState<PhoneTicket | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  if (!user) return <Navigate to="/start" replace />;
  if (user.phone && !ticket) return <Navigate to={nextStep(user)} replace />;

  const request = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const phone = normalizePhone(digits);
    if (!phone) return setError('Enter a phone number with 6 to 15 digits.');
    setBusy(true);
    try {
      const r = await api<PhoneTicket>('/auth/phone/request', { body: { phone } });
      setTicket({ challengeId: r.challengeId, phone: r.phone, testCode: r.testCode });
      setCode('');
      window.setTimeout(() => codeRef.current?.focus(), 50);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    if (code.length !== 6) return setError('Enter the 6-digit code.');
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ user: User; merged: boolean }>('/auth/phone/verify', { body: { challengeId: ticket.challengeId, code } });
      setUser(r.user);
      navigate(nextStep(r.user), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <FlowLayout
      footer={
        <>
          {ticket ? (
            <>
              <Button block type="submit" form="phone-code-form" loading={busy} disabled={code.length !== 6}>
                Verify number
              </Button>
              <Button
                block
                variant="ghost"
                onClick={() => {
                  setTicket(null);
                  setError(null);
                }}
              >
                Use a different number
              </Button>
            </>
          ) : (
            <Button block type="submit" form="phone-form" loading={busy} iconRight="arrowRight">
              Continue
            </Button>
          )}
          <div className="fine">Signed in as {user.email}</div>
        </>
      }
    >
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <h1 style={{ margin: 0 }}>Add your phone number.</h1>
      </div>
      <p className="lead">People will pay you by this number. Your email stays your sign-in and security contact.</p>
      <Alert tone="info" title="Testing phase">
        Phone numbers are not verified by SMS yet. Any number works, and the code is shown on screen. <StatusBadge tone="warning">Test mode</StatusBadge>
      </Alert>
      {!ticket ? (
        <form id="phone-form" onSubmit={request} className="stack" noValidate>
          <div className="field">
            <label className="field-label" htmlFor="phone">
              Mobile number
            </label>
            <div className="input-group">
              <span className="prefix">+91</span>
              <input
                id="phone"
                className="input tabular"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="98765 43210"
                value={digits}
                aria-invalid={!!error}
                aria-describedby="phone-hint"
                onChange={(e) => setDigits(e.target.value.replace(/[^\d +]/g, '').slice(0, 18))}
                autoFocus
              />
            </div>
            <span className="hint" id="phone-hint">
              Any number with 6 to 15 digits. +91 is assumed; type + first for another country code.
            </span>
          </div>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </form>
      ) : (
        <form id="phone-code-form" onSubmit={verify} className="stack" noValidate>
          <div className="test-code" aria-live="polite">
            <Icon name="info" />
            <span>
              Test code for {prettyPhone(ticket.phone)}: <b>{ticket.testCode}</b>
              <br />
              <span className="hint">Testing phase: no SMS is sent.</span>
            </span>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="phone-otp">
              Six-digit code
            </label>
            <input
              ref={codeRef}
              id="phone-otp"
              className="input tabular"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              aria-invalid={!!error}
            />
          </div>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </form>
      )}
    </FlowLayout>
  );
}
