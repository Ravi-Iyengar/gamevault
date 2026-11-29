import { SEASON_THEMES, getSeasonForMonth, type SeasonKey, type SeasonTheme } from "./seasonThemes";

/**
 * Phase 2 — the app-wide theme engine. Builds on Phase 1's season themes
 * (seasonThemes.ts, still used as-is by the Season Calendar page) rather
 * than replacing them: every value here is either reused directly from
 * SEASON_THEMES or added alongside it in the same shape.
 *
 * Two axes, per the design conversation:
 *
 *  1. WHICH theme is active: one of the 4 seasons, or the existing
 *     Yellow/Dark Red "Futuristic" look — now a first-class selectable
 *     theme (AppTheme) rather than just hardcoded Tailwind classes
 *     scattered across pages.
 *  2. HOW it's chosen: Automatic (always the real current season —
 *     Futuristic is never auto-selected, only reachable by picking it)
 *     or Manual (any one of the 5, fully frozen — see below).
 *
 * Weekday/weekend and time-of-day are modifiers, not separate themes —
 * per the "layer on a season base" decision, they're expressed as a
 * single combined CSS `filter` string applied to the whole app shell
 * (see ThemeContext.tsx) rather than as additional named palettes. This
 * is also why they only apply in Automatic mode: Manual means "freeze on
 * exactly this," so a manually-picked theme's filter is always "none."
 */

export type AppThemeKey = "futuristic" | SeasonKey;

export type AppTheme = SeasonTheme & {
  key: AppThemeKey;
  /**
   * A dark-toned backdrop/panel pair for the app SHELL (App.tsx's aside
   * + main), separate from `backdropGradient`/`panelBg`. Those two were
   * designed for the Season Calendar page specifically, which supplies
   * its own full set of text colors (headingText/bodyText/mutedText)
   * tuned to sit on top of them — including Spring/Summer's deliberately
   * light, high-contrast pastel backdrops.
   *
   * Every OTHER page in the app (Library, Dashboard, Analytics, etc.)
   * was not rewritten for Phase 2 — it still hardcodes light text
   * (text-white, text-gray-200, ...) written against what has always
   * been a dark gray-950 background (GameVault is dark-mode-first, see
   * index.css). Swapping the app shell straight to Spring's near-white
   * gradient would make that hardcoded light text unreadable. shell*
   * exists so every theme still shifts the app's backdrop and accent
   * per season/mode without breaking contrast on pages this phase
   * didn't touch: Autumn, Winter and Futuristic are already dark enough
   * to reuse their Season Calendar values directly; Spring and Summer
   * get dedicated dark variants in the same hue family instead.
   */
  shellGradient: string;
  shellPanelBg: string;
};

const FUTURISTIC_THEME: AppTheme = {
  key: "futuristic",
  label: "Futuristic",
  // months/monthLabels aren't meaningful for Futuristic (it's never an
  // automatic, month-driven pick), but every AppTheme needs them to
  // share SeasonTheme's shape — filled with a placeholder full year
  // marker rather than left undefined, since nothing reads them for
  // this key (SeasonCalendar never resolves "futuristic" as a season).
  months: [0, 0, 0],
  monthLabels: ["", "", ""],
  motif: "circuit",
  // Matches the app's existing gray-950 -> gray-900 -> gray-800
  // background stack (Tailwind's bg-gray-950 etc.) as a subtle gradient
  // rather than a flat fill, so it reads as "a theme" like the seasons
  // do instead of visually flat by comparison.
  backdropGradient: "linear-gradient(160deg, #030712 0%, #0b0f19 55%, #111827 100%)",
  panelBg: "rgba(17, 24, 39, 0.85)",
  panelBorder: "rgba(127, 29, 29, 0.4)",
  accent: "#f59e0b",
  accentSoft: "rgba(245, 158, 11, 0.14)",
  headingText: "#fbbf24",
  bodyText: "#e5e7eb",
  mutedText: "#9ca3af",
  // Already dark — the shell can reuse these as-is.
  shellGradient: "linear-gradient(160deg, #030712 0%, #0b0f19 55%, #111827 100%)",
  shellPanelBg: "rgba(17, 24, 39, 0.85)",
};

export const APP_THEMES: Record<AppThemeKey, AppTheme> = {
  futuristic: FUTURISTIC_THEME,
  spring: {
    ...SEASON_THEMES.spring,
    key: "spring",
    // Dark plum-to-moss, same blossom-pink/green family as the bright
    // Season Calendar version, dark enough for existing white/gray-200
    // page text to stay legible.
    shellGradient: "linear-gradient(160deg, #1a0b12 0%, #1f1420 55%, #14201a 100%)",
    shellPanelBg: "rgba(31, 20, 32, 0.82)",
  },
  summer: {
    ...SEASON_THEMES.summer,
    key: "summer",
    // Dark amber-to-teal, same warm/aquatic family as the bright version.
    shellGradient: "linear-gradient(160deg, #1a1206 0%, #241a08 50%, #062024 100%)",
    shellPanelBg: "rgba(28, 22, 10, 0.82)",
  },
  autumn: {
    ...SEASON_THEMES.autumn,
    key: "autumn",
    // Autumn's own backdrop is already dark rust/brown — reuse directly.
    shellGradient: SEASON_THEMES.autumn.backdropGradient,
    shellPanelBg: SEASON_THEMES.autumn.panelBg,
  },
  winter: {
    ...SEASON_THEMES.winter,
    key: "winter",
    // Winter's own backdrop is already dark navy/slate — reuse directly.
    shellGradient: SEASON_THEMES.winter.backdropGradient,
    shellPanelBg: SEASON_THEMES.winter.panelBg,
  },
};

export const MANUAL_THEME_OPTIONS: AppThemeKey[] = ["futuristic", "spring", "summer", "autumn", "winter"];

/** What Automatic mode resolves to right now — always a season, driven
 * purely by the real calendar month. */
export function getAutomaticThemeKey(now: Date = new Date()): AppThemeKey {
  return getSeasonForMonth(now.getMonth() + 1);
}

export type TimeOfDay = "dawn" | "day" | "evening" | "night";

/** Simple 4-bucket local-clock split. Boundaries are deliberately round
 * numbers rather than tied to actual sunrise/sunset (which would need a
 * location the app doesn't have) — this is meant to read as "roughly
 * what time it feels like," not an astronomically accurate day/night
 * cycle. */
export function getTimeOfDay(now: Date = new Date()): TimeOfDay {
  const hour = now.getHours();
  if (hour >= 5 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 18) return "day";
  if (hour >= 18 && hour < 22) return "evening";
  return "night";
}

export type WeekdayKind = "weekday" | "weekend";

export function getWeekdayKind(now: Date = new Date()): WeekdayKind {
  const day = now.getDay(); // 0=Sunday .. 6=Saturday
  return day === 0 || day === 6 ? "weekend" : "weekday";
}

/**
 * A CSS `filter` fragment per time-of-day bucket — brightness plus a
 * touch of warmth/coolness — applied to the whole themed app shell
 * rather than recolored per-element, so it works uniformly over
 * anything rendered underneath (including pages that were never
 * individually re-themed for Phase 2 — see ThemeContext.tsx's doc
 * comment on scope). "day" is intentionally a no-op: it's the baseline
 * every theme's colors were actually designed against.
 */
const TIME_OF_DAY_FILTERS: Record<TimeOfDay, string> = {
  dawn: "brightness(0.96) saturate(1.1) hue-rotate(6deg)",
  day: "",
  evening: "brightness(0.92) saturate(1.05) hue-rotate(-4deg) sepia(0.08)",
  night: "brightness(0.8) saturate(0.95) hue-rotate(-6deg)",
};

/** A smaller extra nudge layered on top of the time-of-day filter for
 * weekends — meant to read as "a little livelier," not a full second
 * palette. Weekday is a no-op for the same reason "day" is above. */
const WEEKDAY_KIND_FILTERS: Record<WeekdayKind, string> = {
  weekday: "",
  weekend: "saturate(1.12) hue-rotate(5deg)",
};

/** Combines both modifiers into one CSS filter string (or "" for none,
 * never "none" — an empty string is what the style prop expects to mean
 * "no filter applied," while the literal string "none" is also valid
 * CSS but needlessly different from the unset case elsewhere in this
 * codebase's inline styles). */
export function getAutomaticFilter(now: Date = new Date()): string {
  const parts = [TIME_OF_DAY_FILTERS[getTimeOfDay(now)], WEEKDAY_KIND_FILTERS[getWeekdayKind(now)]].filter(Boolean);
  return parts.join(" ");
}
