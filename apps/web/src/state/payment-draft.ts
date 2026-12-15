import { useSyncExternalStore } from 'react';

/**
 * Send-money draft. Lives outside the router and theme, so switching themes or going Send -> Review ->
 * Send never clears it. Memory only: a page refresh starts a fresh, empty form. (A request link keeps
 * its recipient and amount in the URL, so it fills in again after a refresh.)
 */
export interface PaymentDraft {
  phone: string;
  inr: string;
  note: string;
  /** Opened from someone's payment request link: the recipient (and the amount, if the link set one) are fixed. */
  request?: { phone: string; inr: string | null } | null;
}

const empty: PaymentDraft = { phone: '', inr: '', note: '', request: null };
let current: PaymentDraft = empty;
const listeners = new Set<() => void>();

// Older builds kept the draft in sessionStorage; drop any leftover so it cannot come back.
try {
  sessionStorage.removeItem('exit.payment-draft');
} catch {
  // ignore
}

export function setDraft(patch: Partial<PaymentDraft>) {
  current = { ...current, ...patch };
  listeners.forEach((l) => l());
}

export function clearDraft() {
  current = empty;
  listeners.forEach((l) => l());
}

export function usePaymentDraft(): PaymentDraft {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

/** Remembers where to go after onboarding (e.g. a claim link). */
export const returnTo = {
  set(path: string) {
    try {
      sessionStorage.setItem('exit.return-to', path);
    } catch {
      // ignore
    }
  },
  take(): string | null {
    try {
      const v = sessionStorage.getItem('exit.return-to');
      sessionStorage.removeItem('exit.return-to');
      return v && v.startsWith('/') && !v.startsWith('//') ? v : null;
    } catch {
      return null;
    }
  },
  peek(): string | null {
    try {
      return sessionStorage.getItem('exit.return-to');
    } catch {
      return null;
    }
  },
};
