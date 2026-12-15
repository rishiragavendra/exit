import type { User } from '../../lib/types';
import { returnTo } from '../../state/payment-draft';

/** The email code request in progress (kept per tab so a reload keeps the step). */
export interface EmailTicket {
  challengeId: string;
  email: string;
  delivery: 'smtp' | 'screen' | 'off';
  /** Only when the server has no SMTP (local development): the code to show on screen. */
  devCode?: string;
  expiresAt: string;
}

const KEY = 'exit.email-ticket';

export const emailTicket = {
  save(t: EmailTicket) {
    sessionStorage.setItem(KEY, JSON.stringify(t));
  },
  load(): EmailTicket | null {
    try {
      const raw = sessionStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as EmailTicket) : null;
    } catch {
      return null;
    }
  },
  clear() {
    sessionStorage.removeItem(KEY);
  },
};

/** Remembers which wallet this browser holds an everyday passkey for (UX hint only, not security). */
export const deviceMark = {
  set(account: string) {
    try {
      localStorage.setItem('exit.device-account', account.toLowerCase());
    } catch {
      // ignore
    }
  },
  is(account: string | null | undefined): boolean {
    try {
      return !!account && localStorage.getItem('exit.device-account') === account.toLowerCase();
    } catch {
      return false;
    }
  },
  clear() {
    try {
      localStorage.removeItem('exit.device-account');
    } catch {
      // ignore
    }
  },
};

/** Where a signed-in person goes next: add phone -> create passkey wallet -> (this device?) home : welcome back. */
export function nextStep(user: User): string {
  if (!user.phone) return '/phone';
  if (!user.account) return '/secure';
  if (deviceMark.is(user.account)) return returnTo.take() ?? '/home';
  return '/welcome-back';
}

/** Basic client-side check; the server validates again. */
export function looksLikeEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
}
