import { invoke } from "@tauri-apps/api/core";
import { normalizeTitle } from "../importers/SpreadsheetImporter";
import type { DbClient } from "../database/database";

/**
 * Powers the Season Calendar's screenshot/achievement viewer panel (see
 * the design conversation: bottom half of the page, rotating between
 * screenshots, the occasional video, and the occasional "achievement"
 * moment, matched to whichever 3 months the season currently on screen
 * covers, any year, any game).
 *
 * ACHIEVEMENTS: an "achievement" pick is NOT a screenshot — it's the
 * cover art of a game the user actually mastered/100%'d, shown as its
 * own kind of moment in the rotation. Mastery comes from
 * Playthroughs.Mastered = 1, straight from Backloggd's own is_master
 * flag (see BackloggdJsonImporter.ts and GameService.ts's
 * HasMasteredPlaythrough, the same field that drives the "100%" status
 * elsewhere in the app) — never guessed from a screenshot's filename.
 *
 * SECURITY NOTE: rendering an arbitrary user folder's images/videos in
 * the webview (via convertFileSrc) required widening the Tauri asset
 * protocol's scope from just the app's own cover-art cache to `**`
 * (any local path) in tauri.conf.json — see that file's comment
 * history/this feature's commit message. That's a real, meaningful
 * widening of what the webview can ask the OS to read, accepted here
 * because there's no way to know the user's screenshots folder ahead of
 * time to scope it more narrowly.
 */

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
const VIDEO_EXTENSIONS = ["mp4", "mov", "webm", "mkv", "avi"];

export type MediaKind = "image" | "video";

export interface ScreenshotEntry {
  path: string;
  kind: MediaKind;
  gameId: string | null;
  gameTitle: string | null;
  /** 1-12, or null if no date signal could be found at all for this file
   * (no filesystem mtime AND no dated playthrough for its matched game)
   * — a null-month entry is eligible for every season, per the "just
   * randomly show them in any months" fallback. */
  month: number | null;
}

/**
 * Scans the configured screenshots folder (recursively, up to a
 * reasonable depth for a "organized in a subfolder per game" layout) and
 * classifies every image/video found. Each file's month comes from,
 * in order: its own filesystem modified date; failing that, if the file
 * sits under a subfolder matching a library game by title, that game's
 * earliest playthrough month; failing that, no month at all (shown in
 * every season).
 *
 * This is the expensive path (a filesystem walk plus one query per call)
 * — callers should cache the result for the session rather than
 * re-scanning on every render tick of the rotating panel.
 */
export async function scanScreenshotLibrary(db: DbClient, folderPath: string): Promise<ScreenshotEntry[]> {
  const files = await invoke<{ path: string; modified_unix_secs: number | null }[]>(
    "list_files_recursive_with_mtime",
    { root: folderPath, extensions: [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS], maxDepth: 6 }
  );

  const libraryGames = await db.select<{ Id: string; Title: string }>(`SELECT Id, Title FROM Games`);
  const byNormalizedTitle = new Map(libraryGames.map((g) => [normalizeTitle(g.Title), g]));

  const earliestMonthByGame = await getEarliestMonthByGame(db);
  const normalizedRoot = folderPath.replace(/\\/g, "/").replace(/\/$/, "");

  return files.map((f) => {
    const normalizedPath = f.path.replace(/\\/g, "/");
    const ext = normalizedPath.split(".").pop()?.toLowerCase() ?? "";
    const kind: MediaKind = VIDEO_EXTENSIONS.includes(ext) ? "video" : "image";

    // The path segment immediately under the configured root is treated
    // as "the game this screenshot belongs to" — matches the "organized
    // by game" folder layout described for this feature.
    const relative = normalizedPath.startsWith(normalizedRoot)
      ? normalizedPath.slice(normalizedRoot.length).replace(/^\//, "")
      : normalizedPath;
    const gameFolderName = relative.split("/")[0] ?? "";
    const matchedGame = byNormalizedTitle.get(normalizeTitle(gameFolderName)) ?? null;

    let month: number | null = null;
    if (f.modified_unix_secs != null) {
      month = new Date(f.modified_unix_secs * 1000).getUTCMonth() + 1;
    } else if (matchedGame && earliestMonthByGame.has(matchedGame.Id)) {
      month = earliestMonthByGame.get(matchedGame.Id) as number;
    }

    return {
      path: f.path,
      kind,
      gameId: matchedGame?.Id ?? null,
      gameTitle: matchedGame?.Title ?? (gameFolderName || null),
      month,
    };
  });
}

export interface MasteredGameEntry {
  gameId: string;
  title: string;
  coverArtUrl: string | null;
  /** Same derivation/fallback rule as ScreenshotEntry.month, from this
   * game's own playthrough dates rather than a file's. */
  month: number | null;
}

/** Every mastered/100%'d game in the library, for the achievement
 * rotation slot — independent of the screenshots folder entirely, since
 * an achievement pick shows the game's cover art, not a screenshot. */
export async function getMasteredGames(db: DbClient): Promise<MasteredGameEntry[]> {
  const rows = await db.select<{ Id: string; Title: string; CoverArtUrl: string | null }>(
    `SELECT DISTINCT g.Id, g.Title, g.CoverArtUrl
     FROM Games g
     JOIN Playthroughs p ON p.GameId = g.Id
     WHERE p.Mastered = 1`
  );
  const earliestMonthByGame = await getEarliestMonthByGame(db);
  return rows.map((r) => ({
    gameId: r.Id,
    title: r.Title,
    coverArtUrl: r.CoverArtUrl,
    month: earliestMonthByGame.get(r.Id) ?? null,
  }));
}

/** Earliest month (1-12) each game has any dated playthrough activity —
 * shared by scanScreenshotLibrary's file-date fallback and
 * getMasteredGames' own month, from one pass over Playthroughs. */
async function getEarliestMonthByGame(db: DbClient): Promise<Map<string, number>> {
  const playthroughDates = await db.select<{ GameId: string; StartDate: string | null; FinishDate: string | null }>(
    `SELECT GameId, StartDate, FinishDate FROM Playthroughs`
  );
  const earliestMonthByGame = new Map<string, number>();
  for (const row of playthroughDates) {
    const date = row.FinishDate ?? row.StartDate;
    if (!date) continue;
    const parsed = new Date(date);
    if (isNaN(parsed.getTime())) continue;
    const month = parsed.getUTCMonth() + 1;
    if (!earliestMonthByGame.has(row.GameId)) earliestMonthByGame.set(row.GameId, month);
  }
  return earliestMonthByGame;
}

/** Entries relevant to a given season's 3 months — a null-month entry
 * (no date signal at all) matches every season, per the fallback rule.
 * Works for either ScreenshotEntry[] or MasteredGameEntry[], since both
 * just need a `month` field. */
export function entriesForMonths<T extends { month: number | null }>(entries: T[], months: number[]): T[] {
  return entries.filter((e) => e.month === null || months.includes(e.month));
}

export type RotationSlot = "screenshot" | "video" | "achievement";

/**
 * Weighted-random slot picker (90% screenshot / 5% video / 5%
 * achievement) with the requested anti-repeat rule: after 3 consecutive
 * picks of the same slot, that slot is excluded from the next pick so it
 * can't run a 4th time in a row. `history` is the most recent picks,
 * oldest first — only its last 3 entries matter.
 */
export function pickNextSlot(history: RotationSlot[], random: () => number = Math.random): RotationSlot {
  const weights: Record<RotationSlot, number> = { screenshot: 0.9, video: 0.05, achievement: 0.05 };

  const recent = history.slice(-3);
  const forceExclude = recent.length === 3 && recent.every((s) => s === recent[0]) ? recent[0] : null;

  const candidates = (Object.keys(weights) as RotationSlot[]).filter((s) => s !== forceExclude);
  const totalWeight = candidates.reduce((sum, s) => sum + weights[s], 0);

  let roll = random() * totalWeight;
  for (const slot of candidates) {
    roll -= weights[slot];
    if (roll <= 0) return slot;
  }
  return candidates[candidates.length - 1];
}

export type RotationPick =
  | { slot: "screenshot" | "video"; entry: ScreenshotEntry }
  | { slot: "achievement"; entry: MasteredGameEntry };

/**
 * Resolves a chosen rotation slot to an actual thing to display. The
 * achievement slot draws from `masteredPool` (cover art, independent of
 * the screenshots folder) rather than `screenshotPool`; if there's
 * nothing mastered for this season, it falls back to an ordinary
 * screenshot so the slot isn't just skipped. A "video" slot with no
 * videos in the pool likewise falls back to a screenshot.
 */
export function pickEntryForSlot(
  screenshotPool: ScreenshotEntry[],
  masteredPool: MasteredGameEntry[],
  slot: RotationSlot,
  random: () => number = Math.random
): RotationPick | null {
  if (slot === "achievement") {
    if (masteredPool.length > 0) {
      const entry = masteredPool[Math.floor(random() * masteredPool.length)];
      return { slot: "achievement", entry };
    }
    // Nothing mastered this season yet — fall through to an ordinary
    // screenshot rather than leaving the slot empty.
    return pickScreenshot(screenshotPool, "screenshot", random);
  }
  return pickScreenshot(screenshotPool, slot, random);
}

function pickScreenshot(
  pool: ScreenshotEntry[],
  slot: "screenshot" | "video",
  random: () => number
): RotationPick | null {
  if (pool.length === 0) return null;

  let candidates: ScreenshotEntry[];
  if (slot === "video") {
    candidates = pool.filter((e) => e.kind === "video");
    if (candidates.length === 0) candidates = pool.filter((e) => e.kind === "image");
  } else {
    candidates = pool.filter((e) => e.kind === "image");
  }
  if (candidates.length === 0) candidates = pool;

  const entry = candidates[Math.floor(random() * candidates.length)];
  return { slot, entry };
}
