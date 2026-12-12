/**
 * The Exit Portal runs on its own origin with its own passkey. The main app only opens it and listens
 * for the public key it reports after registration; everything security-relevant is then confirmed
 * on chain, never trusted from the message alone.
 */
export function exitPortalUrl(exitOrigin: string, route: 'register' | 'drill' | 'unlock' | 'withdraw', params: Record<string, string> = {}): string {
  const q = new URLSearchParams(params).toString();
  return `${exitOrigin.replace(/\/$/, '')}/#/${route}${q ? `?${q}` : ''}`;
}

export function openExitPortal(url: string): Window | null {
  return window.open(url, 'exit-portal', 'popup,width=480,height=820');
}

export interface ExitKeyMessage {
  type: 'exit:key-registered';
  account: string;
  x: string;
  y: string;
  credentialId: string;
}

export function waitForExitKey(exitOrigin: string, account: string, signal: AbortSignal): Promise<ExitKeyMessage> {
  const origin = new URL(exitOrigin).origin;
  return new Promise((resolve, reject) => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== origin) return;
      const d = ev.data as Partial<ExitKeyMessage> | null;
      if (!d || d.type !== 'exit:key-registered') return;
      if (typeof d.account !== 'string' || d.account.toLowerCase() !== account.toLowerCase()) return;
      if (!/^\d{1,78}$/.test(String(d.x)) || !/^\d{1,78}$/.test(String(d.y))) return;
      cleanup();
      resolve(d as ExitKeyMessage);
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('aborted', 'AbortError'));
    };
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      signal.removeEventListener('abort', onAbort);
    };
    window.addEventListener('message', onMessage);
    signal.addEventListener('abort', onAbort);
  });
}
