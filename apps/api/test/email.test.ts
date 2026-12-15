import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChildProcess } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import { Client, makeTestApp, startAnvil } from './harness';
import type { Deps } from '../src/context';

/**
 * The real email path: nodemailer -> SMTP (STARTTLS + AUTH) -> a throwaway local SMTP server that
 * captures the message. Same code that talks to smtp.gmail.com in production.
 */
interface Captured {
  from: string;
  to: string[];
  raw: string;
}

let anvil: ChildProcess;
let rpcUrl: string;
let smtp: SMTPServer;
let smtpPort: number;
const inbox: Captured[] = [];
const logins: { user: string; pass: string }[] = [];
let rejectLogin = false;
const apps: Deps[] = [];

beforeAll(async () => {
  smtp = new SMTPServer({
    secure: false, // STARTTLS on a plain port, like smtp.gmail.com:587
    logger: false,
    onAuth(auth, _session, cb) {
      logins.push({ user: auth.username ?? '', pass: auth.password ?? '' });
      if (rejectLogin) return cb(new Error('535 5.7.8 Username and Password not accepted'));
      cb(null, { user: auth.username });
    },
    onData(stream, session, cb) {
      let raw = '';
      stream.on('data', (d: Buffer) => (raw += d.toString('utf8')));
      stream.on('end', () => {
        inbox.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '', to: session.envelope.rcptTo.map((r) => r.address), raw });
        cb();
      });
    },
  });
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', () => r()));
  smtpPort = (smtp.server.address() as AddressInfo).port;
  const port = 19_545 + Math.floor(Math.random() * 1000);
  ({ proc: anvil, rpcUrl } = await startAnvil(port));
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => smtp.close(() => r()));
  anvil?.kill();
  for (const d of apps) await d.db.close();
});

async function appWith(env: Record<string, string>) {
  const t = await makeTestApp(rpcUrl, { SMTP_TLS_REJECT_UNAUTHORIZED: 'false', ...env });
  apps.push(t.deps);
  return t.app;
}

describe('email OTP over real SMTP', () => {
  it('sends the code by email, never to the screen, and signs in with it', async () => {
    const app = await appWith({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpPort),
      SMTP_USER: 'exit.sender@example.test',
      SMTP_PASS: 'abcd efgh ijkl mnop',
      EMAIL_FROM: 'EXIT Wallet <exit.sender@example.test>',
    });
    const c = new Client(app);
    const health = await c.req('GET', '/api/health');
    expect(health.json.checks.email).toMatchObject({ ok: true, delivery: 'smtp' });

    const r = await c.req('POST', '/api/auth/email/request', { email: 'Anyone@Gmail.com' });
    expect(r.status).toBe(200);
    expect(r.json.delivery).toBe('smtp');
    expect(r.json.devCode).toBeUndefined();

    expect(logins.at(-1)).toEqual({ user: 'exit.sender@example.test', pass: 'abcdefghijklmnop' }); // app-password spaces removed
    const mail = inbox.at(-1)!;
    expect(mail.to).toEqual(['anyone@gmail.com']);
    expect(mail.from).toBe('exit.sender@example.test');
    const code = /(\d{6}) is your EXIT verification code/.exec(mail.raw)?.[1];
    expect(code).toMatch(/^\d{6}$/);

    const v = await c.req('POST', '/api/auth/email/verify', { challengeId: r.json.challengeId, code });
    expect(v.status).toBe(200);
    expect(v.json.user.email).toBe('anyone@gmail.com');
    expect(c.cookie).toMatch(/^exit_session=/);
  });

  it('reports a rejected SMTP login clearly and does not burn the cooldown', async () => {
    const app = await appWith({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort), SMTP_USER: 'exit.sender@example.test', SMTP_PASS: 'wrong-password' });
    rejectLogin = true;
    try {
      const c = new Client(app);
      const r = await c.req('POST', '/api/auth/email/request', { email: 'second@example.test' });
      expect(r.status).toBe(502);
      expect(r.json.error.code).toBe('email_auth');
      const again = await c.req('POST', '/api/auth/email/request', { email: 'second@example.test' });
      expect(again.status).toBe(502); // not 429: the failed send did not start a cooldown
    } finally {
      rejectLogin = false;
    }
  });

  it('refuses email sign-in on a production deployment without SMTP (no codes on screen)', async () => {
    const app = await appWith({ NODE_ENV: 'production' });
    const c = new Client(app);
    const health = await c.req('GET', '/api/health');
    expect(health.status).toBe(503);
    expect(health.json.checks.email).toMatchObject({ ok: false, delivery: 'off' });
    const r = await c.req('POST', '/api/auth/email/request', { email: 'nobody@example.test' });
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe('email_off');
    expect(r.json.devCode).toBeUndefined();
  });
});
