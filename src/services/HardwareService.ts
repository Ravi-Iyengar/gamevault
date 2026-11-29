import type { DbClient } from "../database/database";
import { ensurePlatformNameUniqueness } from "./EnrichmentService";

/**
 * Powers the Hardware page. Distinct from two things that sound similar
 * but answer different questions:
 *  - UserGames.OwnedPlatformId: which platform a specific GAME is owned
 *    on (spreadsheet-driven).
 *  - Playthroughs.PlayedPlatformId: which platform a specific PAST
 *    playthrough happened on.
 *  - Platforms.CurrentlyOwned (new): whether you currently have working
 *    HARDWARE for that platform at all, independent of any game.
 *
 * "Unplayable right now" = a game whose owned platform (falling back to
 * the platform of its most recent playthrough, if no spreadsheet
 * ownership was ever recorded) points at a platform you've unchecked
 * here. Games with no platform information at all either way are left
 * out of both playable and unplayable — there's nothing to judge
 * playability from, and guessing would risk false positives.
 */

export interface PlatformOwnership {
  /** Primary platform id — used as the React key and as the representative
   * id for display purposes. For a merged family tile (see
   * PLATFORM_FAMILIES below) this is the lowest real (positive/IGDB-
   * sourced, preferred over synthetic negative) id among the family's
   * members, but every actual toggle/count operation goes through
   * memberPlatformIds, not this one id alone. */
  id: number;
  name: string | null;
  logoUrl: string | null;
  currentlyOwned: boolean;
  ownedGameCount: number;
  /** Every real Platforms.Id folded into this tile. A single-platform tile
   * (the common case) has exactly one entry here, equal to `id`. A merged
   * family tile (e.g. "Nintendo 3DS" absorbing "New Nintendo 3DS" /
   * "Nintendo 2DS" / "New Nintendo 2DS") lists all of them, so toggling
   * ownership or counting games can act on the whole family at once. */
  memberPlatformIds: number[];
  /** True if this platform isn't itself marked owned, but a *different*
   * platform that can run its games via official backward compatibility
   * is (see PLATFORM_COMPAT_VIA) — e.g. GameCube via Nintendo Switch
   * Online + Expansion Pack. Purely informational: it does NOT add to
   * ownedGameCount (that count is specifically "owned on this
   * hardware"), but the Hardware page uses it to show a "playable via ..."
   * note instead of graying the tile out entirely. */
  playableViaOtherOwned: string[];
}

/**
 * Real-world hardware families where owning ONE member means you can
 * physically play games cataloged under any of the others. Deliberately
 * narrow: only a "New" hardware revision of the *same* console merges with
 * its original (New 3DS with 3DS, New 2DS with 2DS) — same game library,
 * same cartridge slot, just a later revision. 3DS and 2DS themselves stay
 * separate tiles even though they share a game library, because they're
 * different physical hardware (2DS has no 3D screen, different form
 * factor) — same reasoning that keeps PSP and PS Vita separate below, just
 * surfaced as a "playable via" compatibility note instead of a merge.
 * Names must match Platforms.Name exactly (case-insensitive) as IGDB/the
 * spreadsheet importer's PLATFORM_NAME_ALIASES produce them.
 */
const PLATFORM_FAMILIES: string[][] = [
  ["Nintendo 3DS", "New Nintendo 3DS"],
  ["Nintendo 2DS", "New Nintendo 2DS"],
];

/**
 * Platform -> other platform(s) that can run its games via official
 * backward compatibility, WITHOUT being the same hardware (contrast with
 * PLATFORM_FAMILIES above, which merges near-identical hardware into one
 * tile). Kept to well-documented, still-current compatibility as of this
 * writing — deliberately does not include anything uncertain (e.g. PS3
 * software on PS4/PS5, which was never general-purpose backward
 * compatibility and depended on a since-discontinued streaming service).
 */
const PLATFORM_COMPAT_VIA: Record<string, string[]> = {
  "Nintendo GameCube": ["Nintendo Switch", "Nintendo Switch 2"],
  "Nintendo 64": ["Nintendo Switch", "Nintendo Switch 2"],
  "Super Nintendo Entertainment System": ["Nintendo Switch", "Nintendo Switch 2"],
  "Nintendo Entertainment System": ["Nintendo Switch", "Nintendo Switch 2"],
  "PlayStation Portable": ["PlayStation Vita"],
};

function familyFor(name: string): string[] | null {
  const lower = name.trim().toLowerCase();
  return PLATFORM_FAMILIES.find((fam) => fam.some((n) => n.toLowerCase() === lower)) ?? null;
}

export async function setPlatformOwnedBulk(db: DbClient, platformIds: number[], owned: boolean): Promise<void> {
  for (const id of platformIds) {
    await db.execute(`UPDATE Platforms SET CurrentlyOwned = ? WHERE Id = ?`, [owned ? 1 : 0, id]);
  }
}

export async function getPlatformsWithOwnership(db: DbClient): Promise<PlatformOwnership[]> {
  // Self-heals any duplicate Platforms rows (and, going forward,
  // prevents new ones) every time this page's data is actually loaded —
  // not just when the user happens to run enrichment from Settings. See
  // ensurePlatformNameUniqueness's own doc comment for the full story;
  // this was previously a merge pass only, which could recur since it
  // was cleaning up after a missing UNIQUE constraint rather than fixing
  // it — now it also creates that constraint, so duplicates can't
  // re-form once this has run once on a given database.
  await ensurePlatformNameUniqueness(db);

  const platforms = await db.select<{ Id: number; Name: string | null; LogoUrl: string | null; CurrentlyOwned: number }>(
    `SELECT Id, Name, LogoUrl, CurrentlyOwned FROM Platforms ORDER BY Name`
  );
  const counts = await db.select<{ OwnedPlatformId: number; Count: number }>(`
    SELECT OwnedPlatformId, COUNT(*) AS Count
    FROM UserGames
    WHERE OwnedPlatformId IS NOT NULL
    GROUP BY OwnedPlatformId
  `);
  const countByPlatform = new Map(counts.map((c) => [c.OwnedPlatformId, c.Count]));
  const named = platforms.filter((p) => p.Name != null); // unresolved/unlabeled platform ids aren't meaningful to show here

  // Group family members (see PLATFORM_FAMILIES) into one tile each,
  // keyed by the family's own name list (order-independent) so it doesn't
  // matter which member is encountered first while iterating.
  const familyGroups = new Map<string, typeof named>(); // key: family[0], or the platform's own name if ungrouped
  const seen = new Set<number>();

  for (const p of named) {
    if (seen.has(p.Id)) continue;
    const family = familyFor(p.Name as string);
    if (family) {
      const members = named.filter((other) => family.some((n) => n.toLowerCase() === (other.Name as string).toLowerCase()));
      members.forEach((m) => seen.add(m.Id));
      familyGroups.set(family[0], members);
    } else {
      seen.add(p.Id);
      familyGroups.set(p.Name as string, [p]);
    }
  }

  // Case-insensitive lookup into PLATFORM_COMPAT_VIA (whose keys are the
  // exact display-name casing from the map above) by a platform's actual
  // Platforms.Name, since IGDB/import naming is trusted to match but
  // shouldn't require exact-case equality to work.
  const compatTargetsByPlatformNameLower = new Map<string, string[]>(
    Object.entries(PLATFORM_COMPAT_VIA).map(([name, targets]) => [name.toLowerCase(), targets])
  );

  const result: PlatformOwnership[] = [];
  for (const members of familyGroups.values()) {
    const memberIds = members.map((m) => m.Id);
    const ownedGameCount = memberIds.reduce((sum, id) => sum + (countByPlatform.get(id) ?? 0), 0);
    const currentlyOwned = members.some((m) => m.CurrentlyOwned === 1);
    // Representative fields: prefer a member that actually has games or a
    // logo, so a merged tile doesn't end up displaying the emptiest
    // member's (usually blank) artwork.
    const withLogo = members.find((m) => m.LogoUrl) ?? members[0];
    const withGames = members.find((m) => (countByPlatform.get(m.Id) ?? 0) > 0) ?? members[0];

    // This platform's games could ALSO be playable via a different owned
    // platform (PLATFORM_COMPAT_VIA maps THIS platform's name to the
    // platform(s) that can substitute for it), independent of whether
    // this one is itself owned.
    const playableViaOtherOwned = members
      .flatMap((m) => compatTargetsByPlatformNameLower.get((m.Name as string).toLowerCase()) ?? [])
      .filter((name, idx, arr) => arr.indexOf(name) === idx) // dedupe
      .filter((targetName) => {
        const targetPlatform = named.find((p) => (p.Name as string).toLowerCase() === targetName.toLowerCase());
        return targetPlatform ? targetPlatform.CurrentlyOwned === 1 : false;
      });

    result.push({
      id: Math.min(...memberIds),
      name: withGames.Name,
      logoUrl: withLogo.LogoUrl,
      currentlyOwned,
      ownedGameCount,
      memberPlatformIds: memberIds,
      playableViaOtherOwned,
    });
  }

  // Standardized across every platform, not just the 3DS/2DS family case
  // that prompted this: a tile with 0 games (after family-merging any
  // members together) is clutter, not useful information, so it's left
  // off the page entirely rather than shown grayed-out. This applies even
  // to a platform currently marked owned — toggling ownership for a
  // platform with no games attached can't change any unplayable-game
  // result either way, so there's nothing lost by hiding it until a game
  // is actually logged on it.
  return result
    .filter((r) => r.ownedGameCount > 0)
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
}

export async function setPlatformOwned(db: DbClient, platformId: number, owned: boolean): Promise<void> {
  await db.execute(`UPDATE Platforms SET CurrentlyOwned = ? WHERE Id = ?`, [owned ? 1 : 0, platformId]);
}

export interface UnplayableGame {
  gameId: string;
  title: string;
  coverArtUrl: string | null;
  platformName: string;
  viaFallback: boolean; // true if this used the most-recent-playthrough fallback, not spreadsheet ownership
}

export interface PlayableViaCompatGame {
  gameId: string;
  title: string;
  coverArtUrl: string | null;
  platformName: string; // the game's own (not-owned) platform, e.g. "Nintendo GameCube"
  compatPlatformName: string; // the owned platform actually being used to play it, e.g. "Nintendo Switch"
}

interface GameOwnershipRow {
  GameId: string;
  Title: string;
  CoverArtUrl: string | null;
  OwnedPlatformId: number | null;
}

interface PlaythroughPlatformRow {
  GameId: string;
  PlayedPlatformId: number | null;
  StartDate: string | null;
  FinishDate: string | null;
}

/** Picks each game's most recently played platform, for games with no
 * spreadsheet-driven OwnedPlatformId to fall back on. Done in JS rather
 * than a correlated SQL subquery — simpler to read, and this project's
 * existing pattern (see TimeGalleryService's grouping) for "pick the
 * best row per game" style problems. */
function mostRecentPlatformByGame(rows: PlaythroughPlatformRow[]): Map<string, number> {
  const best = new Map<string, { platformId: number; date: string }>();
  for (const row of rows) {
    if (row.PlayedPlatformId == null) continue;
    const date = row.FinishDate ?? row.StartDate;
    if (!date) continue;
    const existing = best.get(row.GameId);
    if (!existing || date > existing.date) {
      best.set(row.GameId, { platformId: row.PlayedPlatformId, date });
    }
  }
  const result = new Map<string, number>();
  for (const [gameId, entry] of best) result.set(gameId, entry.platformId);
  return result;
}

export async function getUnplayableGames(
  db: DbClient
): Promise<{ unplayable: UnplayableGame[]; playableViaCompat: PlayableViaCompatGame[] }> {
  const games = await db.select<GameOwnershipRow>(`
    SELECT g.Id AS GameId, g.Title AS Title, g.CoverArtUrl AS CoverArtUrl, ug.OwnedPlatformId AS OwnedPlatformId
    FROM Games g
    JOIN UserGames ug ON ug.GameId = g.Id
  `);
  const playthroughPlatforms = await db.select<PlaythroughPlatformRow>(
    `SELECT GameId, PlayedPlatformId, StartDate, FinishDate FROM Playthroughs`
  );
  const fallbackByGame = mostRecentPlatformByGame(playthroughPlatforms);

  const platforms = await db.select<{ Id: number; Name: string | null; CurrentlyOwned: number }>(
    `SELECT Id, Name, CurrentlyOwned FROM Platforms`
  );
  const platformById = new Map(platforms.map((p) => [p.Id, p]));
  const platformByName = new Map(
    platforms.filter((p) => p.Name != null).map((p) => [(p.Name as string).toLowerCase(), p])
  );

  const unplayable: UnplayableGame[] = [];
  const playableViaCompat: PlayableViaCompatGame[] = [];

  for (const game of games) {
    const viaFallback = game.OwnedPlatformId == null;
    const platformId = game.OwnedPlatformId ?? fallbackByGame.get(game.GameId) ?? null;
    if (platformId == null) continue; // no platform info at all — can't judge, so don't flag

    const platform = platformById.get(platformId);
    if (!platform || platform.Name == null) continue; // unresolved platform name — same reasoning
    if (platform.CurrentlyOwned === 1) continue; // hardware present, playable

    // Not owned directly — but PLATFORM_COMPAT_VIA might mean a
    // *different* owned platform can still run it (e.g. this game is on
    // GameCube, and Nintendo Switch is owned with NSO backward compat).
    const compatTargets = PLATFORM_COMPAT_VIA[platform.Name] ?? [];
    const compatOwned = compatTargets
      .map((name) => platformByName.get(name.toLowerCase()))
      .find((p) => p && p.CurrentlyOwned === 1);

    if (compatOwned && compatOwned.Name) {
      playableViaCompat.push({
        gameId: game.GameId,
        title: game.Title,
        coverArtUrl: game.CoverArtUrl,
        platformName: platform.Name,
        compatPlatformName: compatOwned.Name,
      });
      continue;
    }

    unplayable.push({
      gameId: game.GameId,
      title: game.Title,
      coverArtUrl: game.CoverArtUrl,
      platformName: platform.Name,
      viaFallback,
    });
  }

  unplayable.sort((a, b) => a.title.localeCompare(b.title));
  playableViaCompat.sort((a, b) => a.title.localeCompare(b.title));
  return { unplayable, playableViaCompat };
}
