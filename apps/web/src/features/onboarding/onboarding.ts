export interface OtpTicket {
  challengeId: string;
  phone: string;
  testCode: string;
  expiresAt: string;
}

const KEY = 'exit.otp-ticket';

export const otpTicket = {
  save(t: OtpTicket) {
    sessionStorage.setItem(KEY, JSON.stringify(t));
  },
  load(): OtpTicket | null {
    try {
      const raw = sessionStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as OtpTicket) : null;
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
