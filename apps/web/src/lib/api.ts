const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api';

/** Fired when the server reports that this browser's session is no longer valid. */
export const SIGNED_OUT_EVENT = 'exit:signed-out';

/** One-time notice for the sign-in page after a session ended on its own. */
export const signedOutNotice = {
  set() {
    try {
      sessionStorage.setItem('exit.signed-out', '1');
    } catch {
      // ignore
    }
  },
  peek(): boolean {
    try {
      return sessionStorage.getItem('exit.signed-out') === '1';
    } catch {
      return false;
    }
  },
  clear() {
    try {
      sessionStorage.removeItem('exit.signed-out');
    } catch {
      // ignore
    }
  },
};

export class ApiFailure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}

export async function api<T>(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'x-exit-client': 'web',
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiFailure(0, 'offline', "Can't reach EXIT right now. Check your connection. Your money stays safe on the network.");
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) {
    // The session ended (expired, signed out here or from another device): tell the app so it shows the
    // signed-out state instead of a page that still looks signed in. Step-up checks use another code.
    if (res.status === 401 && (json?.error?.code ?? 'unauthorized') === 'unauthorized' && path !== '/auth/logout') {
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    }
    throw new ApiFailure(res.status, json?.error?.code ?? 'error', json?.error?.message ?? 'Something went wrong. Please try again.', json?.error?.details);
  }
  return json as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return 'Something went wrong. Please try again.';
}
