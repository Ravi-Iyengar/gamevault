import type { DbClient } from "../database/database";
import { selectQuery } from "../database/database";
import { getSeasonForMonth, type SeasonKey } from "../themes/seasonThemes";

export interface SeasonalPickRow {
  id: string;
  gameId: string;
  title: string;
  coverArtUrl: string | null;
  month: number;
  sortOrder: number;
}

/** A game rendered as it should appear in the calendar grid: one card
 * per (gameId, contiguous month-run), not one card per row. A game
 * assigned to Jun/Jul/Aug is three SeasonalPicks rows but a single
 * SeasonalPickSpan spanning startMonth=6..endMonth=8. */
export interface SeasonalPickSpan {
  gameId: string;
  title: string;
  coverArtUrl: string | null;
  /** Months this span covers, in calendar order (e.g. [6,7,8]). Always
   * contiguous mod 12 by construction — see groupIntoSpans. */
  months: number[];
}

interface SeasonalPickJoinRow {
  Id: string;
  GameId: string;
  Title: string;
  CoverArtUrl: string | null;
  Month: number;
  SortOrder: number;
}

export async function getAllSeasonalPicks(): Promise<SeasonalPickRow[]> {
  const rows = await selectQuery<SeasonalPickJoinRow>(`
    SELECT sp.Id, sp.GameId, g.Title, g.CoverArtUrl, sp.Month, sp.SortOrder
    FROM SeasonalPicks sp
    JOIN Games g ON g.Id = sp.GameId
    ORDER BY sp.Month, sp.SortOrder
  `);
  return rows.map((r) => ({
    id: r.Id,
    gameId: r.GameId,
    title: r.Title,
    coverArtUrl: r.CoverArtUrl,
    month: r.Month,
    sortOrder: r.SortOrder,
  }));
}

/**
 * Groups the flat SeasonalPicks rows for one season's 3 months into
 * per-game spans, so a game occupying multiple consecutive months in the
 * requested `months` array renders as one card spanning that many grid
 * columns instead of three separate identical cards.
 *
 * `months` must already be in the calendar's display order for the
 * season being rendered (e.g. winter's [12, 1, 2], not sorted
 * numerically) — grouping walks that exact order so a Dec/Jan span
 * across the year boundary is still detected as contiguous.
 */
export function groupIntoSpans(picks: SeasonalPickRow[], months: number[]): SeasonalPickSpan[] {
  const byMonth = new Map<number, SeasonalPickRow[]>();
  for (const p of picks) {
    if (!months.includes(p.month)) continue;
    const list = byMonth.get(p.month) ?? [];
    list.push(p);
    byMonth.set(p.month, list);
  }
  for (const list of byMonth.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);

  // Walk month-by-month; track open spans by gameId so a game present in
  // consecutive months extends its existing span instead of starting a
  // new one. Any span not extended in a given month is closed off.
  const openSpans = new Map<string, SeasonalPickSpan>();
  const finished: SeasonalPickSpan[] = [];

  for (const month of months) {
    const here = byMonth.get(month) ?? [];
    const hereGameIds = new Set(here.map((p) => p.gameId));

    for (const [gameId, span] of [...openSpans]) {
      if (!hereGameIds.has(gameId)) {
        finished.push(span);
        openSpans.delete(gameId);
      }
    }

    for (const pick of here) {
      const existing = openSpans.get(pick.gameId);
      if (existing) {
        existing.months.push(month);
      } else {
        openSpans.set(pick.gameId, {
          gameId: pick.gameId,
          title: pick.title,
          coverArtUrl: pick.coverArtUrl,
          months: [month],
        });
      }
    }
  }
  finished.push(...openSpans.values());

  // Stable order: by the span's first month's position in the requested
  // display order, so cards line up left-to-right the way the grid does.
  finished.sort((a, b) => months.indexOf(a.months[0]) - months.indexOf(b.months[0]));
  return finished;
}

/** Assigns a game to one or more months (a single month, or a
 * consecutive range for a spanning pick). Replaces nothing — a month can
 * hold more than one game — so call removeSeasonalPick first if the
 * intent is to replace an existing assignment rather than add another. */
export async function addSeasonalPick(db: DbClient, gameId: string, months: number[]): Promise<void> {
  for (const month of months) {
    if (month < 1 || month > 12) throw new Error(`Invalid month: ${month}`);
    await db.execute(
      `INSERT INTO SeasonalPicks (Id, GameId, Month, SortOrder) VALUES (?, ?, ?, 0)`,
      [`manual-${crypto.randomUUID()}`, gameId, month]
    );
  }
}

/** Removes one game's assignment from a specific span of months (all the
 * rows backing one rendered SeasonalPickSpan card). */
export async function removeSeasonalPick(db: DbClient, gameId: string, months: number[]): Promise<void> {
  const placeholders = months.map(() => "?").join(", ");
  await db.execute(
    `DELETE FROM SeasonalPicks WHERE GameId = ? AND Month IN (${placeholders})`,
    [gameId, ...months]
  );
}

export interface SeedResult {
  matchedTitle: string;
  queryTitle: string;
  months: number[];
}

export interface SeedReport {
  matched: SeedResult[];
  unmatched: { queryTitle: string; months: number[] }[];
  alreadyAssigned: { queryTitle: string; months: number[] }[];
}

interface SeedEntry {
  /** Display label used in the report — the first alternate. */
  queryTitle: string;
  /** All substrings worth trying, tried across the whole library
   * together rather than in a fixed fallback order — see the FC/FIFA
   * comment below on why "try alternates in order" isn't good enough. */
  altTitles: string[];
  months: number[];
}

/**
 * The user's own confirmed comfort-game-calendar picks from the season
 * design conversation — one entry per game, with the exact months it
 * covers. Matched against the user's real library by title (case-
 * insensitive substring, since e.g. "Sekiro" should find "Sekiro:
 * Shadows Die Twice") rather than assuming an exact title string, since
 * this seed can't be tested against the user's real database from here.
 *
 * FIFA specifically needs more than one alternate: EA rebranded the
 * series to "EA Sports FC" starting with the 2024 edition, so whether
 * the user's library has a title containing "FIFA" at all depends on
 * which year(s) they own — searching for just one of the two spellings
 * risks either missing a real match or (worse, and caught by testing
 * this against a synthetic decoy title) silently latching onto an
 * unrelated game that happens to contain the substring. Both spellings
 * are tried and the single best match across all of them wins.
 */
const DEFAULT_SEASONAL_PICKS: SeedEntry[] = [
  { queryTitle: "Bloodborne", altTitles: ["Bloodborne"], months: [1, 2] },
  { queryTitle: "Stardew Valley", altTitles: ["Stardew Valley"], months: [3] },
  { queryTitle: "Kingdom Hearts II", altTitles: ["Kingdom Hearts II"], months: [4] },
  { queryTitle: "Sekiro", altTitles: ["Sekiro"], months: [5] },
  { queryTitle: "Persona 4 Golden", altTitles: ["Persona 4 Golden"], months: [6, 7, 8] },
  { queryTitle: "FC / FIFA", altTitles: ["FIFA", "EA Sports FC"], months: [9] },
  { queryTitle: "Cyberpunk 2077", altTitles: ["Cyberpunk 2077"], months: [10] },
  { queryTitle: "Baldur's Gate 3", altTitles: ["Baldur's Gate 3"], months: [11, 12] },
];

/**
 * One-time convenience seeding, run by hand from the Season Calendar
 * page ("Auto-fill my picks" button) rather than as an automatic
 * migration — this touches the user's real library data by title match,
 * which is inherently a best-effort guess (see DEFAULT_SEASONAL_PICKS'
 * comment), so it should be something the user triggers and reviews,
 * not something that silently runs on app startup.
 *
 * Skips any query whose months are already fully covered by an existing
 * SeasonalPicks row for that same matched game, so re-running this after
 * manually tweaking things won't duplicate rows.
 */
export async function seedDefaultSeasonalPicks(db: DbClient): Promise<SeedReport> {
  const report: SeedReport = { matched: [], unmatched: [], alreadyAssigned: [] };

  const existing = await getAllSeasonalPicks();

  for (const entry of DEFAULT_SEASONAL_PICKS) {
    // Query every alternate spelling and keep the single shortest-title
    // match across ALL of them (shortest = closest to an exact match,
    // least likely to be an unrelated title that merely contains the
    // substring) rather than stopping at the first alternate that
    // returns anything.
    let match: { Id: string; Title: string } | null = null;
    for (const alt of entry.altTitles) {
      const candidates = await selectQuery<{ Id: string; Title: string }>(
        `SELECT Id, Title FROM Games WHERE Title LIKE ? ORDER BY LENGTH(Title) ASC LIMIT 1`,
        [`%${alt}%`]
      );
      const candidate = candidates[0];
      if (candidate && (!match || candidate.Title.length < match.Title.length)) {
        match = candidate;
      }
    }
    if (!match) {
      report.unmatched.push(entry);
      continue;
    }
    const matchedId = match.Id;
    const matchedTitle = match.Title;

    const alreadyHasAll = entry.months.every((m) =>
      existing.some((p) => p.gameId === matchedId && p.month === m)
    );
    if (alreadyHasAll) {
      report.alreadyAssigned.push(entry);
      continue;
    }

    const monthsToAdd = entry.months.filter(
      (m) => !existing.some((p) => p.gameId === matchedId && p.month === m)
    );
    await addSeasonalPick(db, matchedId, monthsToAdd);
    report.matched.push({ matchedTitle, queryTitle: entry.queryTitle, months: entry.months });
  }

  return report;
}

/** Re-exported for convenience so callers only need one import for both
 * the data layer and the season-bucket lookup. */
export { getSeasonForMonth };
export type { SeasonKey };
