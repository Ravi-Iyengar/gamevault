import type { DbClient } from "../database/database";
import { getSetting, setSetting, SETTINGS_KEYS } from "./SettingsService";

/**
 * Powers the Roadmap page — a deliberately casual "what should I play
 * this week" planner, not a strict deadline tracker. You pick 1-3 games,
 * say how many hours/week you've got (changeable anytime), rank them by
 * priority, and it divides up your week between them and gives a rough
 * "done in about N weeks" per game. Nothing here is a commitment; it's
 * just live math over whatever you've actually logged.
 *
 * "Auto-tracking": remainingHours is computed fresh from your actual
 * logged hours (Playthroughs/UserGames) every time this is loaded, so
 * progress you log elsewhere in the app is reflected here automatically
 * — there's no separate "roadmap progress" to keep in sync by hand.
 */

export const MAX_ROADMAP_GAMES = 3;

/** Of the weekly hours budget, the largest share any single game can be
 * given in one pass before leftovers flow to the next priority — keeps a
 * priority-1 game from swallowing the whole week when more than one game
 * is selected. Only matters with 2+ games; a single game gets however
 * much of the budget it actually needs, uncapped. */
const PER_GAME_CAP_FRACTION = 0.6;

const DEFAULT_WEEKLY_HOURS = 5;

export async function getRoadmapWeeklyHours(): Promise<number> {
  const raw = await getSetting(SETTINGS_KEYS.ROADMAP_WEEKLY_HOURS);
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_WEEKLY_HOURS;
}

export async function setRoadmapWeeklyHours(hours: number): Promise<void> {
  await setSetting(SETTINGS_KEYS.ROADMAP_WEEKLY_HOURS, String(Math.max(0, hours)));
}

export interface RoadmapEntry {
  gameId: string;
  title: string;
  coverArtUrl: string | null;
  priority: number; // 1 = highest
  /** Your own manual estimate, if you've set one — takes priority over
   * everything else in resolveEstimatedHours. */
  estimatedHoursOverride: number | null;
  /** Your own tracked estimate from the personal-spreadsheet importer. */
  hltbMainStory: number | null;
  /** IGDB's crowd-sourced "normal" completion time. */
  timeToBeatNormally: number | null;
  /** override ?? hltbMainStory ?? timeToBeatNormally ?? null — null means
   * there's genuinely no estimate anywhere and the UI needs to ask for
   * one before this game can be included in the weekly split. */
  estimatedHours: number | null;
  /** Hours already logged toward this game — same MAX(playthrough-summed,
   * UserGames.TotalHours) rule GameService uses elsewhere, so this
   * matches what the rest of the app already shows for "hours played". */
  hoursPlayed: number;
  /** max(0, estimatedHours - hoursPlayed), or null if estimatedHours is
   * null (nothing to compute from yet). */
  remainingHours: number | null;
}

export function resolveEstimatedHours(
  override: number | null,
  hltbMainStory: number | null,
  timeToBeatNormally: number | null
): number | null {
  return override ?? hltbMainStory ?? timeToBeatNormally ?? null;
}

export async function getRoadmapEntries(db: DbClient): Promise<RoadmapEntry[]> {
  const rows = await db.select<{
    GameId: string;
    Priority: number;
    EstimatedHoursOverride: number | null;
    Title: string;
    CoverArtUrl: string | null;
    HLTBMainStory: number | null;
    TimeToBeatNormally: number | null;
    UserGamesTotalHours: number | null;
    PlaythroughsTotalHours: number | null;
  }>(`
    SELECT
      re.GameId,
      re.Priority,
      re.EstimatedHoursOverride,
      g.Title,
      g.CoverArtUrl,
      g.HLTBMainStory,
      g.TimeToBeatNormally,
      ug.TotalHours AS UserGamesTotalHours,
      pt.TotalHoursPlayed AS PlaythroughsTotalHours
    FROM RoadmapEntries re
    JOIN Games g ON g.Id = re.GameId
    LEFT JOIN UserGames ug ON ug.GameId = re.GameId
    LEFT JOIN (
      SELECT GameId, COALESCE(SUM(HoursPlayed), 0) AS TotalHoursPlayed
      FROM Playthroughs
      GROUP BY GameId
    ) pt ON pt.GameId = re.GameId
    ORDER BY re.Priority ASC
  `);

  return rows.map((r) => {
    const hoursPlayed = Math.max(r.UserGamesTotalHours ?? 0, r.PlaythroughsTotalHours ?? 0);
    const estimatedHours = resolveEstimatedHours(r.EstimatedHoursOverride, r.HLTBMainStory, r.TimeToBeatNormally);
    return {
      gameId: r.GameId,
      title: r.Title,
      coverArtUrl: r.CoverArtUrl,
      priority: r.Priority,
      estimatedHoursOverride: r.EstimatedHoursOverride,
      hltbMainStory: r.HLTBMainStory,
      timeToBeatNormally: r.TimeToBeatNormally,
      estimatedHours,
      hoursPlayed,
      remainingHours: estimatedHours == null ? null : Math.max(0, estimatedHours - hoursPlayed),
    };
  });
}

/** Adds a game at the lowest (last) priority. Returns false without
 * writing anything if the game's already on the roadmap or it's already
 * full (MAX_ROADMAP_GAMES) — the caller's job to surface that. */
export async function addRoadmapEntry(db: DbClient, gameId: string): Promise<boolean> {
  const existing = await db.select<{ GameId: string; Priority: number }>(
    `SELECT GameId, Priority FROM RoadmapEntries ORDER BY Priority ASC`
  );
  if (existing.some((e) => e.GameId === gameId)) return false;
  if (existing.length >= MAX_ROADMAP_GAMES) return false;

  const nextPriority = existing.length === 0 ? 1 : Math.max(...existing.map((e) => e.Priority)) + 1;
  await db.execute(`INSERT INTO RoadmapEntries (GameId, Priority, EstimatedHoursOverride, AddedAt) VALUES (?, ?, NULL, ?)`, [
    gameId,
    nextPriority,
    new Date().toISOString(),
  ]);
  return true;
}

/** Removes a game and compacts the remaining priorities down to 1..N (no
 * gaps), so a removed rank-1 game promotes the rest rather than leaving a
 * hole at the top. */
export async function removeRoadmapEntry(db: DbClient, gameId: string): Promise<void> {
  await db.execute(`DELETE FROM RoadmapEntries WHERE GameId = ?`, [gameId]);
  const remaining = await db.select<{ GameId: string; Priority: number }>(
    `SELECT GameId, Priority FROM RoadmapEntries ORDER BY Priority ASC`
  );
  for (let i = 0; i < remaining.length; i++) {
    const wantPriority = i + 1;
    if (remaining[i].Priority !== wantPriority) {
      await db.execute(`UPDATE RoadmapEntries SET Priority = ? WHERE GameId = ?`, [wantPriority, remaining[i].GameId]);
    }
  }
}

/** Rewrites priorities to match the given order (index 0 = highest
 * priority) — used by the up/down reorder controls, which pass the
 * already-reordered full list of game ids rather than a single swap. */
export async function reorderRoadmapEntries(db: DbClient, orderedGameIds: string[]): Promise<void> {
  for (let i = 0; i < orderedGameIds.length; i++) {
    await db.execute(`UPDATE RoadmapEntries SET Priority = ? WHERE GameId = ?`, [i + 1, orderedGameIds[i]]);
  }
}

export async function setRoadmapEstimateOverride(db: DbClient, gameId: string, hours: number | null): Promise<void> {
  await db.execute(`UPDATE RoadmapEntries SET EstimatedHoursOverride = ? WHERE GameId = ?`, [hours, gameId]);
}

// --- Pure planning math (no DB access) — kept separate and dependency-free
// so it can be unit-tested directly and reused by both the "this week"
// view and the multi-week simulation below. ---

export interface WeeklyAllocation {
  gameId: string;
  hours: number;
}

/**
 * One week's split of `weeklyHours` across `games` (only those with a
 * positive remainingHours — already-finished entries get nothing),
 * honoring priority order: higher priority (lower rank number) games are
 * offered their capped share first, then any leftover flows to the next
 * priority, uncapped, until the budget or everyone's need is exhausted.
 * A single active game is never capped — it can use the whole budget.
 */
export function computeWeeklyAllocation(
  games: { gameId: string; priority: number; remainingHours: number }[],
  weeklyHours: number
): { allocations: WeeklyAllocation[]; leftoverHours: number } {
  const active = games.filter((g) => g.remainingHours > 0).sort((a, b) => a.priority - b.priority);
  const allocated = new Map<string, number>(active.map((g) => [g.gameId, 0]));
  let remainingBudget = weeklyHours;

  // Pass 1: each game gets its capped share (uncapped if it's the only
  // active game, or if it's the last in priority order — there's no one
  // left to protect by capping it).
  active.forEach((g, i) => {
    const isOnlyOrLast = active.length === 1 || i === active.length - 1;
    const cap = isOnlyOrLast ? remainingBudget : weeklyHours * PER_GAME_CAP_FRACTION;
    const give = Math.max(0, Math.min(cap, remainingBudget, g.remainingHours));
    allocated.set(g.gameId, give);
    remainingBudget -= give;
  });

  // Pass 2: leftover budget (a higher-priority game needed less than its
  // cap) flows to whoever still has unmet need, in priority order.
  if (remainingBudget > 1e-9) {
    for (const g of active) {
      if (remainingBudget <= 1e-9) break;
      const already = allocated.get(g.gameId) ?? 0;
      const room = g.remainingHours - already;
      const give = Math.max(0, Math.min(remainingBudget, room));
      allocated.set(g.gameId, already + give);
      remainingBudget -= give;
    }
  }

  return {
    allocations: active.map((g) => ({ gameId: g.gameId, hours: allocated.get(g.gameId) ?? 0 })),
    leftoverHours: Math.max(0, remainingBudget),
  };
}

export interface RoadmapWeekBreakdown {
  week: number; // 1-indexed
  allocations: WeeklyAllocation[];
  finishedGameIds: string[]; // games whose remainingHours hit 0 this week
}

export interface RoadmapSimulation {
  weeks: RoadmapWeekBreakdown[];
  /** Week each game is projected finished on, 1-indexed. Absent if the
   * simulation gave up (weeklyHours is 0 with unmet need) before that
   * game finished. */
  finishWeekByGame: Map<string, number>;
  /** The last week with any activity — "clear the whole batch in about
   * N weeks" headline number. 0 if every selected game is already done. */
  totalWeeks: number;
  /** True if weeklyHours is 0 (or otherwise insufficient) and at least
   * one game never finishes in the simulation — the UI should say "set
   * some hours/week to get an estimate" rather than showing a runaway
   * week count. */
  stalled: boolean;
}

const SIMULATION_SAFETY_CAP_WEEKS = 260; // 5 years — a sane "something's wrong" backstop, not a real limit

/**
 * Runs the week-by-week plan forward: each week, split weeklyHours across
 * whichever games still have remaining hours (re-splitting every week, so
 * a game finishing early frees up its share for the others from the next
 * week on), until everything's done or the safety cap is hit. This is
 * the engine behind both "here's this week's suggestion" (weeks[0]) and
 * each game's "~N weeks away" estimate.
 */
export function simulateRoadmap(
  games: { gameId: string; priority: number; remainingHours: number }[],
  weeklyHours: number
): RoadmapSimulation {
  const hoursLeft = new Map(games.map((g) => [g.gameId, g.remainingHours]));
  const priorityByGame = new Map(games.map((g) => [g.gameId, g.priority]));
  const weeks: RoadmapWeekBreakdown[] = [];
  const finishWeekByGame = new Map<string, number>();

  for (const g of games) {
    if (g.remainingHours <= 0) finishWeekByGame.set(g.gameId, 0); // already there
  }

  let week = 0;
  while (true) {
    const active = games
      .filter((g) => (hoursLeft.get(g.gameId) ?? 0) > 1e-9)
      .map((g) => ({ gameId: g.gameId, priority: priorityByGame.get(g.gameId) ?? 1, remainingHours: hoursLeft.get(g.gameId) ?? 0 }));
    if (active.length === 0) break;
    if (weeklyHours <= 0 || week >= SIMULATION_SAFETY_CAP_WEEKS) {
      return { weeks, finishWeekByGame, totalWeeks: week, stalled: true };
    }

    week += 1;
    const { allocations } = computeWeeklyAllocation(active, weeklyHours);
    const finishedGameIds: string[] = [];
    for (const a of allocations) {
      const remaining = (hoursLeft.get(a.gameId) ?? 0) - a.hours;
      hoursLeft.set(a.gameId, remaining);
      if (remaining <= 1e-9) {
        hoursLeft.set(a.gameId, 0);
        finishedGameIds.push(a.gameId);
        finishWeekByGame.set(a.gameId, week);
      }
    }
    weeks.push({ week, allocations, finishedGameIds });
  }

  return { weeks, finishWeekByGame, totalWeeks: week, stalled: false };
}
