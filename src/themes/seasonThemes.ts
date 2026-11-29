/**
 * Season Calendar theming — Phase 1 of the seasons feature (see the
 * Season Calendar page). Deliberately self-contained to this page for
 * now: colors and motifs live here rather than in a shared/global theme
 * file, because Phase 2 (the app-wide dynamic theme engine covering
 * weekday/weekend + time-of-day, with the Settings Automatic/Manual
 * toggle and the existing Yellow/Dark Red Futuristic look as one of the
 * selectable options) is a separate, later pass. When that lands, this
 * module is the natural seed for the "season" axis of that engine, but
 * nothing here assumes that yet.
 *
 * Everything is code-generated (colors + inline SVG line-art), not
 * sourced image assets — consistent with how Time Gallery's per-year
 * theming and the existing app-wide restyle both already work.
 *
 * Calendar month buckets use the standard meteorological definition
 * (Spring = Mar/Apr/May, etc.) — this is purely how the 3-month sliding
 * calendar groups its columns. It's independent of which season the user
 * personally files a given pick under when they think about it (e.g. a
 * Nov/Dec pick they think of as a "Winter" comfort game still renders
 * under the Autumn/Winter month cells respectively) — the calendar just
 * shows whichever game is assigned to a given month, regardless of label.
 */

export type SeasonKey = "spring" | "summer" | "autumn" | "winter";
/** "circuit" is Phase 2's addition — the Futuristic theme's motif, defined
 * alongside the seasons' in appThemes.ts so every selectable theme (the 4
 * seasons here plus Futuristic) shares one MotifKind type and one
 * SeasonMotifBackground component. */
export type MotifKind = "blossom" | "sun" | "leaves" | "snow" | "circuit";

export interface SeasonTheme {
  key: SeasonKey;
  label: string;
  /** Calendar month numbers (1=Jan..12=Dec), in display order. */
  months: [number, number, number];
  monthLabels: [string, string, string];
  motif: MotifKind;

  /** Full-page backdrop gradient — a full override of the app-wide
   * futuristic palette while this page is open. */
  backdropGradient: string;
  /** Month-cell / card surface color. */
  panelBg: string;
  panelBorder: string;
  /** Primary accent — nav arrows, spanning-card highlight, active state. */
  accent: string;
  accentSoft: string;
  /** Text colors tuned per theme (headings vs. body) since the backdrop
   * brightness varies a lot between e.g. Winter's pale ice and Autumn's
   * deep rust. */
  headingText: string;
  bodyText: string;
  mutedText: string;
}

const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export const SEASON_ORDER: SeasonKey[] = ["spring", "summer", "autumn", "winter"];

export const SEASON_THEMES: Record<SeasonKey, SeasonTheme> = {
  spring: {
    key: "spring",
    label: "Spring",
    months: [3, 4, 5],
    monthLabels: ["March", "April", "May"],
    motif: "blossom",
    backdropGradient: "linear-gradient(160deg, #fdf2f8 0%, #fce7f3 35%, #ecfccb 100%)",
    panelBg: "rgba(255, 255, 255, 0.72)",
    panelBorder: "rgba(190, 24, 93, 0.18)",
    accent: "#db2777",
    accentSoft: "rgba(219, 39, 119, 0.14)",
    headingText: "#831843",
    bodyText: "#4c0519",
    mutedText: "#9d174d",
  },
  summer: {
    key: "summer",
    label: "Summer",
    months: [6, 7, 8],
    monthLabels: ["June", "July", "August"],
    motif: "sun",
    backdropGradient: "linear-gradient(160deg, #fff7ed 0%, #fef3c7 40%, #cffafe 100%)",
    panelBg: "rgba(255, 255, 255, 0.7)",
    panelBorder: "rgba(217, 119, 6, 0.2)",
    accent: "#d97706",
    accentSoft: "rgba(217, 119, 6, 0.14)",
    headingText: "#7c2d12",
    bodyText: "#431407",
    mutedText: "#b45309",
  },
  autumn: {
    key: "autumn",
    label: "Autumn",
    months: [9, 10, 11],
    monthLabels: ["September", "October", "November"],
    motif: "leaves",
    backdropGradient: "linear-gradient(160deg, #431407 0%, #7c2d12 45%, #92400e 100%)",
    panelBg: "rgba(28, 12, 4, 0.55)",
    panelBorder: "rgba(251, 146, 60, 0.25)",
    accent: "#f97316",
    accentSoft: "rgba(249, 115, 22, 0.18)",
    headingText: "#fed7aa",
    bodyText: "#ffedd5",
    mutedText: "#fdba74",
  },
  winter: {
    key: "winter",
    label: "Winter",
    months: [12, 1, 2],
    monthLabels: ["December", "January", "February"],
    motif: "snow",
    backdropGradient: "linear-gradient(160deg, #0f172a 0%, #1e293b 45%, #334155 100%)",
    panelBg: "rgba(15, 23, 42, 0.6)",
    panelBorder: "rgba(186, 230, 253, 0.22)",
    accent: "#38bdf8",
    accentSoft: "rgba(56, 189, 248, 0.16)",
    headingText: "#e0f2fe",
    bodyText: "#f1f5f9",
    mutedText: "#7dd3fc",
  },
};

/** Standard meteorological mapping used purely for the calendar's own
 * 3-month grouping — see the module doc comment above. */
export function getSeasonForMonth(month: number): SeasonKey {
  if (month === 12 || month === 1 || month === 2) return "winter";
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  return "autumn";
}

export function getMonthLabel(month: number): string {
  return MONTH_LABELS[month - 1];
}

export function getNextSeason(key: SeasonKey): SeasonKey {
  const i = SEASON_ORDER.indexOf(key);
  return SEASON_ORDER[(i + 1) % SEASON_ORDER.length];
}

export function getPrevSeason(key: SeasonKey): SeasonKey {
  const i = SEASON_ORDER.indexOf(key);
  return SEASON_ORDER[(i - 1 + SEASON_ORDER.length) % SEASON_ORDER.length];
}

/** Season for "right now" per the system clock — used only as the
 * calendar's initial landing view (opening the page always starts on the
 * current season), never as an app-wide theme switch. That's Phase 2. */
export function getCurrentSeason(): SeasonKey {
  return getSeasonForMonth(new Date().getMonth() + 1);
}
