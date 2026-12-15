import { useSyncExternalStore } from 'react';

/** Send-money draft. Lives outside the router and theme, so switching themes never clears it. */
export interface PaymentDraft {
  phone: string;
  inr: string;
  note: string;
  /** Opened from someone's payment request link: the recipient (and the amount, if the link set one) are fixed. */
  request?: { phone: string; inr: string | null } | null;
}

const KEY = 'exit.payment-draft';
const empty: PaymentDraft = { phone: '', inr: '', note: '', request: null };
let current: PaymentDraft = load();
const listeners = new Set<() => void>();

function load(): PaymentDraft {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return { ...empty, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return empty;
}

export function setDraft(patch: Partial<PaymentDraft>) {
  current = { ...current, ...patch };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
  listeners.forEach((l) => l());
}

export function clearDraft() {
  current = empty;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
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
