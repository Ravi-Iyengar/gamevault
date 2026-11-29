import { Game } from "../types/game";
import { selectQuery, type DbClient } from "../database/database";

/**
 * The Playthroughs and Genres data are aggregated via subqueries, not
 * direct joins against Games. Joining Playthroughs AND GameGenres in the
 * same query and grouping by Games.Id would fan out: a game with 2
 * playthroughs and 3 genres produces 2x3=6 joined rows before the
 * GROUP BY, which would make SUM(HoursPlayed) triple-count each
 * playthrough's hours (once per genre row). Aggregating each relation
 * in its own subquery first avoids that entirely.
 */
const GAMES_QUERY = `
  SELECT
    g.Id,
    g.Title,
    g.ReleaseDate,
    g.ReleaseYear,
    g.Summary,
    g.CoverArtUrl,

    ug.Favorite,
    ug.Liked,
    ug.IsWishlist,
    ug.IsBacklog,
    ug.IsPlaying,
    ug.StatusRaw,
    ug.DateAdded,

    COALESCE(pt.PlaythroughCount, 0) AS PlaythroughCount,
    COALESCE(pt.HasFinishedPlaythrough, 0) AS HasFinishedPlaythrough,
    COALESCE(pt.HasMasteredPlaythrough, 0) AS HasMasteredPlaythrough,
    MAX(COALESCE(pt.TotalHoursPlayed, 0), COALESCE(ug.TotalHours, 0)) AS TotalHoursPlayed,
    pt.LatestRating,

    gen.GenreNames,
    fran.FranchiseNames

  FROM Games g
  LEFT JOIN UserGames ug ON ug.GameId = g.Id
  -- TotalHoursPlayed takes MAX(playthrough-summed hours, UserGames.TotalHours)
  -- rather than either alone — see the UserGames.TotalHours comment in
  -- schema.ts for why: Backloggd's own aggregate and the playthrough-level
  -- sum disagree for ~15% of games in the real export, in both directions,
  -- and neither one is reliably the more complete source.
  LEFT JOIN (
    SELECT
      GameId,
      COUNT(*) AS PlaythroughCount,
      MAX(CASE WHEN FinishDate IS NOT NULL THEN 1 ELSE 0 END) AS HasFinishedPlaythrough,
      MAX(CASE WHEN Mastered = 1 THEN 1 ELSE 0 END) AS HasMasteredPlaythrough,
      COALESCE(SUM(HoursPlayed), 0) AS TotalHoursPlayed,
      MAX(Rating) AS LatestRating
    FROM Playthroughs
    GROUP BY GameId
  ) pt ON pt.GameId = g.Id
  LEFT JOIN (
    SELECT gg.GameId, GROUP_CONCAT(genres.Name) AS GenreNames
    FROM GameGenres gg
    JOIN Genres genres ON genres.Id = gg.GenreId
    GROUP BY gg.GameId
  ) gen ON gen.GameId = g.Id
  -- Same fan-out-avoidance reasoning as GenreNames above, now that
  -- Franchise is normalized (a game can genuinely belong to more than
  -- one) instead of the single-column simplification it used to be.
  LEFT JOIN (
    SELECT gf.GameId, GROUP_CONCAT(franchises.Name) AS FranchiseNames
    FROM GameFranchises gf
    JOIN Franchises franchises ON franchises.Id = gf.FranchiseId
    GROUP BY gf.GameId
  ) fran ON fran.GameId = g.Id
`;

interface GameRow {
  Id: string;
  Title: string;
  ReleaseDate: string | null;
  ReleaseYear: number | null;
  Summary: string | null;
  CoverArtUrl: string | null;
  Favorite: number | null;
  Liked: number | null;
  IsWishlist: number | null;
  IsBacklog: number | null;
  IsPlaying: number | null;
  StatusRaw: string | null;
  DateAdded: string | null;
  PlaythroughCount: number;
  HasFinishedPlaythrough: number;
  HasMasteredPlaythrough: number;
  TotalHoursPlayed: number;
  LatestRating: number | null;
  GenreNames: string | null;
  FranchiseNames: string | null;
}

function rowToGame(row: GameRow): Game {
  return {
    id: row.Id,
    title: row.Title,
    releaseDate: row.ReleaseDate ?? undefined,
    releaseYear: row.ReleaseYear ?? undefined,
    summary: row.Summary ?? undefined,
    coverArtUrl: row.CoverArtUrl ?? undefined,
    franchises: row.FranchiseNames ? row.FranchiseNames.split(",") : [],
    isFavorite: row.Favorite === 1,
    isLiked: row.Liked === 1,
    isWishlist: row.IsWishlist === 1,
    isBacklog: row.IsBacklog === 1,
    isPlaying: row.IsPlaying === 1,
    statusRaw: row.StatusRaw ?? undefined,
    dateAdded: row.DateAdded ?? undefined,
    playthroughCount: row.PlaythroughCount,
    hasFinishedPlaythrough: row.HasFinishedPlaythrough === 1,
    hasMasteredPlaythrough: row.HasMasteredPlaythrough === 1,
    totalHoursPlayed: row.TotalHoursPlayed,
    latestRating: row.LatestRating ?? undefined,
    genres: row.GenreNames ? row.GenreNames.split(",") : [],
  };
}

export async function getGames(): Promise<Game[]> {
  const rows = await selectQuery<GameRow>(GAMES_QUERY);
  return rows.map(rowToGame);
}

export async function getFavorites(limit = 5): Promise<Game[]> {
  const rows = await selectQuery<GameRow>(`${GAMES_QUERY} WHERE ug.Favorite = 1 LIMIT ?`, [limit]);
  return rows.map(rowToGame);
}

export async function getCurrentlyPlaying(limit = 5): Promise<Game[]> {
  const rows = await selectQuery<GameRow>(`${GAMES_QUERY} WHERE ug.IsPlaying = 1 LIMIT ?`, [limit]);
  return rows.map(rowToGame);
}

/**
 * "Recently Playing" for the Dashboard — a distinct parameter from
 * "Most Returned To" below (replay COUNT, i.e. how often you go back to
 * a game) and from "Currently Playing" above (the IsPlaying flag, i.e.
 * what's explicitly marked in-progress right now). This one ranks by
 * RECENCY: the latest date of actual activity on the game, taken as the
 * max of every PlaySession's date and every Playthrough's StartDate/
 * FinishDate (whichever is most recent covers both "still logging
 * sessions" and "a playthrough that was started/finished but never got
 * individual session entries"). Games with no dated activity at all are
 * left out — there's nothing to rank them by.
 */
export async function getRecentlyPlaying(limit = 5): Promise<Game[]> {
  const rows = await selectQuery<GameRow & { LastActivityDate: string }>(
    `
    SELECT g2.*, activity.LastActivityDate FROM (${GAMES_QUERY}) g2
    JOIN (
      SELECT GameId, MAX(d) AS LastActivityDate FROM (
        SELECT p.GameId AS GameId, ps.SessionDate AS d
        FROM PlaySessions ps
        JOIN Playthroughs p ON p.Id = ps.PlaythroughId
        WHERE ps.SessionDate IS NOT NULL
        UNION ALL
        SELECT GameId, FinishDate AS d FROM Playthroughs WHERE FinishDate IS NOT NULL
        UNION ALL
        SELECT GameId, StartDate AS d FROM Playthroughs WHERE StartDate IS NOT NULL
      )
      GROUP BY GameId
    ) activity ON activity.GameId = g2.Id
    ORDER BY activity.LastActivityDate DESC
    LIMIT ?
    `,
    [limit]
  );
  return rows.map(rowToGame);
}

/** "Most Returned To" per spec Section 8 — ranked by replay count. */
export async function getMostReturnedTo(limit = 5): Promise<Game[]> {
  const rows = await selectQuery<GameRow & { ReplayCount: number }>(
    `
    SELECT g2.*, COALESCE(rp.ReplayCount, 0) AS ReplayCount FROM (${GAMES_QUERY}) g2
    LEFT JOIN (
      SELECT GameId, SUM(CASE WHEN Replay = 1 THEN 1 ELSE 0 END) AS ReplayCount
      FROM Playthroughs GROUP BY GameId
    ) rp ON rp.GameId = g2.Id
    WHERE COALESCE(rp.ReplayCount, 0) > 0
    ORDER BY ReplayCount DESC
    LIMIT ?
    `,
    [limit]
  );
  return rows.map(rowToGame);
}

/**
 * Permanently removes a game and everything that references it —
 * playthroughs, sessions, tags, every genre/theme/developer/publisher/
 * franchise/keyword/collection/mode/perspective/platform link, and every
 * feature-specific row keyed by GameId (series overrides, detected-game
 * overrides, installed status, comfort rating, seasonal picks, roadmap
 * entry, GLIP features/recommendations). Used by the "this looks like
 * it was removed from your Backloggd/spreadsheet source" review step in
 * Settings, and safe to reuse anywhere else a real delete is needed —
 * nothing here is specific to that flow.
 *
 * None of these foreign keys are declared ON DELETE CASCADE (SQLite
 * requires PRAGMA foreign_keys = ON for that to even apply, which this
 * project doesn't enable), so the cleanup is explicit, in dependency
 * order: PlaySessions before Playthroughs (PlaySessions has no direct
 * GameId of its own, only PlaythroughId), then every other GameId-keyed
 * table, then UserGames (whose Id is the same as GameId — see
 * BackloggdJsonImporter's UserGames upsert for why), and Games itself
 * last. Irreversible — callers are expected to get explicit confirmation
 * before calling this, not to call it speculatively.
 */
export async function deleteGame(db: DbClient, gameId: string): Promise<void> {
  await db.execute(`DELETE FROM PlaySessions WHERE PlaythroughId IN (SELECT Id FROM Playthroughs WHERE GameId = ?)`, [
    gameId,
  ]);
  await db.execute(`DELETE FROM Playthroughs WHERE GameId = ?`, [gameId]);

  // UserGameTags is keyed by UserGameId, which is the same value as
  // GameId for this single-user app (see the note above).
  await db.execute(`DELETE FROM UserGameTags WHERE UserGameId = ?`, [gameId]);

  const joinTables = [
    "GameGenres",
    "GameThemes",
    "GameDevelopers",
    "GamePublishers",
    "GameFranchises",
    "GameKeywords",
    "GameCollections",
    "GameGameModes",
    "GamePlayerPerspectives",
    "GamePlatforms",
  ];
  for (const table of joinTables) {
    await db.execute(`DELETE FROM ${table} WHERE GameId = ?`, [gameId]);
  }

  const gameIdKeyedTables = [
    "GameSeriesOverrides",
    "DetectedGameOverrides",
    "InstalledGameStatus",
    "ComfortRatings",
    "SeasonalPicks",
    "RoadmapEntries",
    "Features",
    "Recommendations",
    "PickLog",
    "EnergyOffsets",
  ];
  for (const table of gameIdKeyedTables) {
    await db.execute(`DELETE FROM ${table} WHERE GameId = ?`, [gameId]);
  }

  await db.execute(`DELETE FROM UserGames WHERE GameId = ?`, [gameId]);
  await db.execute(`DELETE FROM Games WHERE Id = ?`, [gameId]);
}
