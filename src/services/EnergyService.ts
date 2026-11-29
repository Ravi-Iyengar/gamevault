import { getSetting, setSetting, SETTINGS_KEYS } from "./SettingsService";
import type { PickerGame } from "./DevicePickerService";

/**
 * Energy mapping + ranking for "Can't pick?". The IGDB data has no
 * "how demanding is this" field, so energy is a hand-made keyword table
 * (editable, stored in AppSettings) matched against each game's genres,
 * themes and game modes, then nudged by the user's own signals.
 */

export type EnergyLevel = "low" | "medium" | "high";
export type EnergyChoice = EnergyLevel | "any";
export type NoveltyChoice = "new" | "familiar" | "either";

export interface EnergyTable {
  low: string[];
  medium: string[];
  high: string[];
  /** Game-mode keywords that bump a game up a little (social = livelier). */
  bumpModes: string[];
}

export const DEFAULT_ENERGY_TABLE: EnergyTable = {
  low: ["puzzle", "simulator", "simulation", "visual novel", "point-and-click", "adventure", "turn-based", "board game", "card", "cozy", "educational", "quiz", "trivia", "romance", "drama"],
  medium: ["role-playing", "rpg", "platform", "metroidvania", "open world", "strategy", "real time strategy", "tactical", "stealth", "racing", "sandbox", "survival", "science fiction", "fantasy", "mystery"],
  high: ["shooter", "fighting", "hack and slash", "beat 'em up", "sport", "battle royale", "music", "arcade", "roguelike", "souls", "horror", "action", "warfare", "thriller"],
  bumpModes: ["co-operative", "multiplayer", "split screen", "massively multiplayer", "party"],
};

const LEVEL_VALUE: Record<EnergyLevel, number> = { low: 1, medium: 2, high: 3 };
const TARGET_VALUE: Record<EnergyLevel, number> = { low: 1, medium: 2, high: 3 };

export async function getEnergyTable(): Promise<EnergyTable> {
  const raw = await getSetting(SETTINGS_KEYS.ENERGY_TABLE);
  if (!raw) return DEFAULT_ENERGY_TABLE;
  try {
    const p = JSON.parse(raw) as Partial<EnergyTable>;
    const arr = (x: unknown, d: string[]) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : d);
    return {
      low: arr(p.low, DEFAULT_ENERGY_TABLE.low),
      medium: arr(p.medium, DEFAULT_ENERGY_TABLE.medium),
      high: arr(p.high, DEFAULT_ENERGY_TABLE.high),
      bumpModes: arr(p.bumpModes, DEFAULT_ENERGY_TABLE.bumpModes),
    };
  } catch {
    return DEFAULT_ENERGY_TABLE;
  }
}

export async function saveEnergyTable(t: EnergyTable): Promise<void> {
  await setSetting(SETTINGS_KEYS.ENERGY_TABLE, JSON.stringify(t));
}

const lc = (s: string) => s.trim().toLowerCase();
const matches = (tag: string, keywords: string[]) => keywords.some((k) => lc(k) && lc(tag).includes(lc(k)));

export interface EnergyOptions {
  /** Handheld/on-the-move play skews lighter. */
  handheld?: boolean;
  /** Per-game learned offset (+ = more intense than the table says);
   * filled by the feedback loop in a later phase. */
  offsets?: Map<string, number>;
}

/** Continuous 1 (wind-down) .. 3 (fired up) energy estimate. */
export function gameEnergy(game: PickerGame, table: EnergyTable, opts: EnergyOptions = {}): number {
  const tags = [...game.genres, ...game.themes];
  const vals: number[] = [];
  for (const t of tags) {
    if (matches(t, table.low)) vals.push(LEVEL_VALUE.low);
    if (matches(t, table.medium)) vals.push(LEVEL_VALUE.medium);
    if (matches(t, table.high)) vals.push(LEVEL_VALUE.high);
  }
  let e = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 2;
  if (game.gameModes.some((m) => matches(m, table.bumpModes))) e += 0.3;
  if (game.hltbMainStory != null && game.hltbMainStory > 0 && game.hltbMainStory <= 8) e -= 0.3; // short sessions
  if ((game.comfortScore ?? 0) >= 4) e -= 0.3; // comfort games are low-effort
  if (opts.handheld) e -= 0.2;
  e += opts.offsets?.get(game.id) ?? 0;
  return Math.min(3, Math.max(1, e));
}

export function energyLabel(e: number): string {
  return e < 1.67 ? "easy-going" : e < 2.34 ? "steady" : "high-energy";
}

/** Genre/theme chips from the current pool, most common first. */
export function buildChips(pool: PickerGame[], limit = 12): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const g of pool) for (const t of new Set([...g.genres, ...g.themes])) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export interface Mood {
  energy: EnergyChoice;
  chips: string[];
  novelty: NoveltyChoice;
}

export interface Pick {
  game: PickerGame;
  score: number;
  energy: number;
  why: string[];
}

const isFamiliar = (g: PickerGame) => g.isPlaying || (g.comfortScore ?? 0) >= 4 || g.totalHours > 0;
const isNew = (g: PickerGame) => g.isBacklog && !g.isPlaying && g.totalHours === 0;
const hasChip = (g: PickerGame, chips: string[]) => chips.some((c) => g.genres.includes(c) || g.themes.includes(c));

/** Narrows by chips / novelty only when enough games survive (>= 3),
 * otherwise the preference just boosts rather than hard-filtering, so a
 * narrow answer can never leave you with an empty result. */
export function rankPicks(
  pool: PickerGame[],
  mood: Mood,
  table: EnergyTable,
  opts: EnergyOptions & { exclude?: Set<string>; jitter?: number } = {}
): Pick[] {
  let cands = pool.filter((g) => !opts.exclude?.has(g.id));
  const MIN = 3;
  if (mood.chips.length) {
    const f = cands.filter((g) => hasChip(g, mood.chips));
    if (f.length >= MIN) cands = f;
  }
  if (mood.novelty !== "either") {
    const f = cands.filter(mood.novelty === "new" ? isNew : isFamiliar);
    if (f.length >= MIN) cands = f;
  }
  const maxDesire = Math.max(1, ...cands.map((g) => g.desireToPlay));
  const maxRec = Math.max(1e-9, ...cands.map((g) => g.recommendationScore ?? 0));
  const minDesire = Math.min(...cands.map((g) => g.desireToPlay), maxDesire);
  const jitter = opts.jitter ?? 0;

  const picks = cands.map((g) => {
    const e = gameEnergy(g, table, opts);
    const why: string[] = [];
    let score = 0;
    if (mood.energy !== "any") {
      const fit = 1 - Math.abs(e - TARGET_VALUE[mood.energy]) / 2;
      score += 3 * fit;
      if (fit >= 0.75) why.push(`${energyLabel(e)} fit`);
    }
    if (mood.chips.length && hasChip(g, mood.chips)) {
      score += 2;
      why.push(`${mood.chips.find((c) => g.genres.includes(c) || g.themes.includes(c))}`);
    }
    if (mood.novelty === "new" && isNew(g)) { score += 1.5; why.push("unplayed"); }
    if (mood.novelty === "familiar" && isFamiliar(g)) {
      score += 1.5;
      why.push(g.isPlaying ? "already playing" : (g.comfortScore ?? 0) >= 4 ? "comfort game" : "played before");
    }
    const desire = g.desireToPlay / maxDesire;
    const rec = (g.recommendationScore ?? 0) / maxRec;
    score += desire + rec;
    if (desire >= 0.8 && g.desireToPlay > minDesire) why.push("you really want to play it");
    else if (rec >= 0.8 && (g.recommendationScore ?? 0) > 0) why.push("model likes it");
    if (jitter) score += (Math.random() - 0.5) * 2 * jitter;
    return { game: g, score, energy: e, why };
  });
  return picks.sort((a, b) => b.score - a.score);
}
