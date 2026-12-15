import nodemailer, { type Transporter } from 'nodemailer';
import type { Deps } from '../context';
import { emailDelivery } from '../env';
import { ApiError } from '../errors';

let cached: { key: string; transport: Transporter } | null = null;

function transport(deps: Deps): Transporter {
  const e = deps.env;
  const key = `${e.SMTP_HOST}:${e.SMTP_PORT}:${e.SMTP_USER}`;
  if (cached?.key === key) return cached.transport;
  const t = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_PORT === 465, // 465 = TLS from the start; 587 upgrades with STARTTLS
    requireTLS: e.SMTP_PORT !== 465,
    auth: { user: e.SMTP_USER, pass: e.SMTP_PASS },
    // Certificates are verified. Only the local test inboxes (self-signed) turn this off explicitly.
    tls: { rejectUnauthorized: e.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false' },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  cached = { key, transport: t };
  return t;
}

export function fromAddress(deps: Deps): string {
  return deps.env.EMAIL_FROM || `EXIT Wallet <${deps.env.SMTP_USER}>`;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Sends one email. Throws ApiError(502) when the mail server refuses it; never logs secrets or codes. */
export async function sendMail(deps: Deps, mail: Mail): Promise<void> {
  if (emailDelivery(deps.env) !== 'smtp') throw new ApiError(503, 'email_off', 'Email sending is not configured on this server.');
  try {
    const info = await transport(deps).sendMail({ from: fromAddress(deps), to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
    deps.log.info('email.sent', { to: maskEmail(mail.to), subject: mail.subject, id: String(info.messageId ?? '').slice(0, 80) });
  } catch (e) {
    const err = e as { code?: string; responseCode?: number; message?: string };
    deps.log.warn('email.failed', { to: maskEmail(mail.to), code: err.code, responseCode: err.responseCode, msg: String(err.message ?? e).slice(0, 200) });
    if (err.code === 'EAUTH') throw new ApiError(502, 'email_auth', 'The email server rejected our login. The site owner needs to check the SMTP settings.');
    if (err.responseCode && err.responseCode >= 500 && err.responseCode < 600 && /recipient|mailbox|address/i.test(String(err.message))) {
      throw new ApiError(400, 'email_rejected', 'That email address could not receive mail. Check it and try again.');
    }
    throw new ApiError(502, 'email_failed', 'We could not send the email right now. Please try again in a minute.');
  }
}

/** Best-effort security alert: failures are logged, never shown to the user or allowed to break the action. */
export async function sendAlert(deps: Deps, to: string | null | undefined, mail: Omit<Mail, 'to'>): Promise<void> {
  if (!to || emailDelivery(deps.env) !== 'smtp') return;
  try {
    await sendMail(deps, { ...mail, to });
  } catch {
    // already logged in sendMail
  }
}

export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, user.length - 2)))}@${domain}`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

function layout(title: string, bodyHtml: string, footer: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f3ed;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#14251d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fdfcf8;border:1px solid #e3e0d6;border-radius:16px;padding:32px">
<tr><td style="font-size:22px;font-weight:800;letter-spacing:-0.5px">exit<span style="color:#2fb37a">.</span></td></tr>
<tr><td style="padding-top:20px;font-size:20px;font-weight:700">${esc(title)}</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.55">${bodyHtml}</td></tr>
<tr><td style="padding-top:24px;font-size:12px;line-height:1.5;color:#6b766f">${esc(footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

const FOOTER = 'EXIT. Exit-Proof Wallet: testnet prototype, test funds only. EXIT will never ask you for this code by phone, chat or email reply.';

export function otpEmail(code: string, minutes: number): Omit<Mail, 'to'> {
  return {
    subject: `${code} is your EXIT verification code`,
    text: `Your EXIT verification code is ${code}.\n\nIt expires in ${minutes} minutes and works once. If you did not try to sign in to EXIT, you can ignore this email.\n\n${FOOTER}`,
    html: layout(
      'Your verification code',
      `<p style="margin:0 0 16px">Enter this code to continue signing in to EXIT:</p>
<div style="font-size:34px;font-weight:800;letter-spacing:8px;font-family:Consolas,Menlo,monospace;background:#eef5f0;border-radius:12px;padding:14px 18px;text-align:center">${esc(code)}</div>
<p style="margin:16px 0 0">It expires in ${minutes} minutes and works once. If you did not try to sign in, ignore this email. Nobody can sign in without the code.</p>`,
      FOOTER,
    ),
  };
}

export function alertEmail(title: string, lines: string[], ctx: { ip?: string; device?: string; when?: Date }): Omit<Mail, 'to'> {
  const when = (ctx.when ?? new Date()).toUTCString();
  const meta = [`Time: ${when}`, ctx.device ? `Device: ${ctx.device}` : null, ctx.ip ? `IP address: ${ctx.ip}` : null].filter(Boolean) as string[];
  return {
    subject: `EXIT security alert: ${title}`,
    text: `${title}\n\n${lines.join('\n\n')}\n\n${meta.join('\n')}\n\nIf this was not you, open EXIT's Safety Centre or the Exit Portal straight away.\n\n${FOOTER}`,
    html: layout(
      title,
      `${lines.map((l) => `<p style="margin:0 0 12px">${esc(l)}</p>`).join('')}
<p style="margin:12px 0 0;font-size:13px;color:#4a5750">${meta.map(esc).join('<br>')}</p>
<p style="margin:16px 0 0"><b>Not you?</b> Open EXIT's Safety Centre or the Exit Portal straight away.</p>`,
      FOOTER,
    ),
  };
}

/** "Chrome on Windows" style label from a User-Agent header (best effort, display only). */
export function deviceLabel(ua: string | undefined | null): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unknown OS';
  return `${browser} on ${os}`;
}
