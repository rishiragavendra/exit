import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button } from '@exit/ui';
import { FlowLayout } from '../../layouts/FlowLayout';
import { api, errorMessage, signedOutNotice } from '../../lib/api';
import { useSession } from '../../state/session';
import { emailTicket, looksLikeEmail, type EmailTicket } from './onboarding';

/** Step 1 (sign up and sign in): a one-time code is emailed to any address the person enters. */
export function EmailPage() {
  const navigate = useNavigate();
  const { config } = useSession();
  const [email, setEmail] = useState(() => emailTicket.load()?.email ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasSignedOut] = useState(() => signedOutNotice.peek());
  useEffect(() => signedOutNotice.clear(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!looksLikeEmail(email)) return setError('Enter a valid email address, like name@example.com.');
    setBusy(true);
    try {
      const r = await api<EmailTicket>('/auth/email/request', { body: { email: email.trim() } });
      emailTicket.save({ challengeId: r.challengeId, email: r.email, delivery: r.delivery, devCode: r.devCode, expiresAt: r.expiresAt });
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
          <Button block type="submit" form="email-form" loading={busy} iconRight="arrowRight">
            Continue
          </Button>
          <div className="fine">Testnet prototype · test funds only</div>
        </>
      }
    >
      {wasSignedOut ? (
        <Alert tone="info" title="You were signed out">
          Your session ended (it expired or was signed out from another device). Sign in again with your email.
        </Alert>
      ) : null}
      <h1>Let's get started.</h1>
      <p className="lead">Enter your email. We'll send you a one-time code. New here or coming back, it's the same step.</p>
      <form id="email-form" onSubmit={submit} className="stack" noValidate>
        <div className="field">
          <label className="field-label" htmlFor="email">
            Email address
          </label>
          <input
            id="email"
            className="input"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            value={email}
            maxLength={254}
            aria-invalid={!!error}
            aria-describedby="email-hint"
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
          />
          <span className="hint" id="email-hint">
            {config?.emailDelivery === 'screen'
              ? 'Development server: email sending is not configured, so the code will be shown on the next screen.'
              : 'The code arrives in a few seconds. Check spam if you do not see it.'}
          </span>
        </div>
        {config?.emailDelivery === 'off' ? <Alert tone="warning">Email sign-in is not configured on this server yet.</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </FlowLayout>
  );
}
