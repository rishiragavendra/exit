import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type ThemeName = 'obsidian-vault' | 'lunar-finance';
export const THEMES: { id: ThemeName; label: string; short: string }[] = [
  { id: 'obsidian-vault', label: 'Obsidian Vault', short: 'Obsidian' },
  { id: 'lunar-finance', label: 'Lunar Finance', short: 'Lunar' },
];

const STORAGE_KEY = 'exit.theme';
const META_COLORS: Record<ThemeName, string> = { 'obsidian-vault': '#080B0D', 'lunar-finance': '#F4F3ED' };

interface ThemeCtx {
  theme: ThemeName;
  setTheme: (t: ThemeName) => void;
  toggle: () => void;
}

const Ctx = createContext<ThemeCtx | null>(null);

export function readStoredTheme(): ThemeName {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'obsidian-vault' || v === 'lunar-finance') return v;
  } catch {
    // storage blocked
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) return 'lunar-finance';
  return 'obsidian-vault';
}

/** Applies a theme to <html> without touching React state elsewhere (no remount, no state reset). */
export function applyTheme(t: ThemeName, animate: boolean) {
  const root = document.documentElement;
  if (animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 520);
  }
  root.dataset.theme = t;
  root.style.colorScheme = t === 'lunar-finance' ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', META_COLORS[t]);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>(() => readStoredTheme());

  useEffect(() => {
    applyTheme(theme, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setTheme = useCallback((t: ThemeName) => {
    setThemeState(t);
    applyTheme(t, true);
    try {
      localStorage.setItem(STORAGE_KEY, t);
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme, toggle: () => setTheme(theme === 'obsidian-vault' ? 'lunar-finance' : 'obsidian-vault') }),
    [theme, setTheme],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside ThemeProvider');
  return v;
}
