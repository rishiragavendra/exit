import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { readAccountStatus, readKeys, type AccountKey, type AccountStatus } from '@exit/sdk';
import { api } from '../lib/api';
import { useSession } from './session';

interface WalletCtx {
  status: AccountStatus | null;
  keys: AccountKey[] | null;
  chainTime: number;
  error: string | null;
  unread: number;
  refresh: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
}

const Ctx = createContext<WalletCtx | null>(null);

/**
 * Wallet state comes from the chain (balance, keys, limits, proof, recovery) via direct RPC reads.
 * Nothing security-related is inferred from UI actions or the API.
 */
export function WalletProvider({ children }: { children: ReactNode }) {
  const { user, config, publicClient } = useSession();
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [keys, setKeys] = useState<AccountKey[] | null>(null);
  const [chainTime, setChainTime] = useState(() => Math.floor(Date.now() / 1000));
  const [error, setError] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const account = user?.account ?? null;
  const inflight = useRef(false);

  const refresh = useCallback(async () => {
    if (!account || !config || !publicClient || inflight.current) return;
    inflight.current = true;
    try {
      const [s, k, block] = await Promise.all([
        readAccountStatus(publicClient, account, config.deployment.token),
        readKeys(publicClient, account).catch(() => null),
        publicClient.getBlock({ blockTag: 'latest' }),
      ]);
      setStatus(s);
      if (k) setKeys(k);
      setChainTime(Number(block.timestamp));
      setError(null);
    } catch {
      setError('Could not read your wallet from the test network. Retrying…');
    } finally {
      inflight.current = false;
    }
  }, [account, config, publicClient]);

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const r = await api<{ unread: number }>('/notifications');
      setUnread(r.unread);
    } catch {
      // keep last value
    }
  }, [user]);

  useEffect(() => {
    setStatus(null);
    setKeys(null);
    if (!account) return;
    void refresh();
    void refreshNotifications();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 6000);
    const n = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshNotifications();
    }, 30000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(n);
    };
  }, [account, refresh, refreshNotifications]);

  // Local clock between polls so countdowns move smoothly.
  useEffect(() => {
    const t = window.setInterval(() => setChainTime((c) => c + 1), 1000);
    return () => window.clearInterval(t);
  }, []);

  const value = useMemo(() => ({ status, keys, chainTime, error, unread, refresh, refreshNotifications }), [status, keys, chainTime, error, unread, refresh, refreshNotifications]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWallet outside WalletProvider');
  return v;
}
