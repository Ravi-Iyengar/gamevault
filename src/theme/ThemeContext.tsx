import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getSetting, setSetting, SETTINGS_KEYS } from "../services/SettingsService";
import {
  APP_THEMES,
  MANUAL_THEME_OPTIONS,
  getAutomaticFilter,
  getAutomaticThemeKey,
  type AppTheme,
  type AppThemeKey,
} from "../themes/appThemes";

export type ThemeMode = "automatic" | "manual";

interface ThemeContextValue {
  mode: ThemeMode;
  /** The resolved theme to actually render right now — either the
   * current season (Automatic) or the frozen pick (Manual). */
  theme: AppTheme;
  /** CSS filter string for weekday/weekend + time-of-day, or "" —
   * always "" in Manual mode (see appThemes.ts's module doc comment on
   * why Manual means fully frozen). Apply this to the app shell's root
   * element. */
  filter: string;
  manualKey: AppThemeKey;
  loading: boolean;
  setMode: (mode: ThemeMode) => Promise<void>;
  setManualKey: (key: AppThemeKey) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * App-wide theme state (Phase 2). Deliberately scoped: this drives the
 * app shell in App.tsx (sidebar, backdrop, filter) and is available to
 * any page via useTheme() going forward, but Phase 2 did NOT rewrite
 * every existing page's hardcoded Tailwind classes (Library, Analytics,
 * etc. still use their original gray/red/amber palette directly) — that
 * would be a much larger, riskier rewrite than what was scoped. The CSS
 * filter modifier (weekday/weekend + time-of-day) is what makes those
 * untouched pages still visibly shift day to day, since a filter applies
 * to everything under it regardless of the colors those pages hardcode.
 * The Season Calendar page (Phase 1) is intentionally independent of
 * this — it always shows the real current season you're browsing to,
 * not whatever the app-wide theme is set to.
 *
 * Re-resolves automatically every 5 minutes so a long-running session
 * still transitions through time-of-day buckets (dawn -> day -> evening
 * -> night) without needing a restart — cheap to recompute (pure
 * function over the clock, no I/O) so a short interval is fine.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("automatic");
  const [manualKey, setManualKeyState] = useState<AppThemeKey>("futuristic");
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([getSetting(SETTINGS_KEYS.THEME_MODE), getSetting(SETTINGS_KEYS.THEME_MANUAL_KEY)])
      .then(([storedMode, storedKey]) => {
        if (storedMode === "manual" || storedMode === "automatic") setModeState(storedMode);
        if (storedKey && MANUAL_THEME_OPTIONS.includes(storedKey as AppThemeKey)) {
          setManualKeyState(storedKey as AppThemeKey);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 5 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  async function setMode(next: ThemeMode) {
    setModeState(next);
    await setSetting(SETTINGS_KEYS.THEME_MODE, next);
  }

  async function setManualKey(key: AppThemeKey) {
    setManualKeyState(key);
    await setSetting(SETTINGS_KEYS.THEME_MANUAL_KEY, key);
  }

  const resolvedKey: AppThemeKey = mode === "manual" ? manualKey : getAutomaticThemeKey(now);
  const theme = APP_THEMES[resolvedKey];
  const filter = mode === "manual" ? "" : getAutomaticFilter(now);

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, theme, filter, manualKey, loading, setMode, setManualKey }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, theme, filter, manualKey, loading]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within a ThemeProvider");
  return ctx;
}
