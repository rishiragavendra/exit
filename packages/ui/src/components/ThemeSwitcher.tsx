import { Icon } from './Icon';
import { THEMES, useTheme } from './ThemeProvider';

/** Two-option segmented control. Switching never remounts routes or clears form state. */
export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  return (
    <div className="theme-switch" role="group" aria-label="Visual theme">
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={theme === t.id}
          onClick={() => setTheme(t.id)}
          title={t.label}
        >
          <Icon name={t.id === 'obsidian-vault' ? 'moon' : 'sun'} />
          {compact ? <span className="sr-only">{t.label}</span> : <span>{t.short}</span>}
        </button>
      ))}
    </div>
  );
}
