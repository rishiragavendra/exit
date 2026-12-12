import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PublicClient } from 'viem';
import { makePublicClient } from '@exit/sdk';
import { api, ApiFailure } from '../lib/api';
import type { PublicConfig, User } from '../lib/types';

type Status = 'loading' | 'ready' | 'api-down';

interface SessionCtx {
  status: Status;
  config: PublicConfig | null;
  user: User | null;
  publicClient: PublicClient | null;
  setUser: (u: User | null) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
}

const Ctx = createContext<SessionCtx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cfg, me] = await Promise.all([api<PublicConfig>('/config'), api<{ user: User | null }>('/auth/me')]);
        if (cancelled) return;
        setConfig(cfg);
        setUser(me.user);
        setStatus('ready');
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiFailure && (e.status === 0 || e.status >= 500)) setStatus('api-down');
        else setStatus('api-down');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const publicClient = useMemo(() => (config ? makePublicClient(config.chainId, config.rpcUrl) : null), [config]);

  const refresh = useCallback(async () => {
    const me = await api<{ user: User | null }>('/auth/me');
    setUser(me.user);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST', body: {} });
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ status, config, user, publicClient, setUser, refresh, signOut, retry: () => {
      setStatus('loading');
      setAttempt((a) => a + 1);
    } }),
    [status, config, user, publicClient, refresh, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

/** For screens that only render once config is loaded. */
export function useReadySession() {
  const s = useSession();
  if (!s.config || !s.publicClient) throw new Error('session not ready');
  return s as SessionCtx & { config: PublicConfig; publicClient: PublicClient };
}
