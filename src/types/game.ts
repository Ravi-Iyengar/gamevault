export interface Game {
  id: string;

  title: string;

  releaseDate?: string;
  releaseYear?: number;

  summary?: string;
  coverArtUrl?: string;
  franchises?: string[];

  playthroughCount?: number;
  hasFinishedPlaythrough?: boolean;
  hasMasteredPlaythrough?: boolean;
  latestRating?: number;
  totalHoursPlayed?: number;
  dateAdded?: string;

  isFavorite?: boolean;
  isLiked?: boolean;
  isWishlist?: boolean;
  isBacklog?: boolean;
  isPlaying?: boolean;
  statusRaw?: string;

  genres?: string[];
}

/**
 * Derived, not stored (spec 5J) — computed here from UserGames.StatusRaw
 * (Backloggd's own status string) plus the raw is_backlog/is_playing/
 * is_wishlist flags and playthrough completion evidence.
 *
 * The StatusRaw -> label mapping below is the user's own confirmed
 * cross-reference between Backloggd's status strings and the tags they'd
 * already been using by hand in their Excel sheet for years — i.e. the
 * Excel-side name is the "real" name for each bucket, and StatusRaw is
 * just Backloggd's internal spelling of the same idea:
 *
 *   Backloggd StatusRaw   Excel tag (label shown in-app)
 *   -------------------   ------------------------------
 *   played              -> Played   (no defined ending, still returning
 *                                     to it depending on mood — e.g. a
 *                                     live service or sandbox game)
 *   completed           -> Beat     (or 100% — see below)
 *   retired             -> Endless  (no defined ending, done with it,
 *                                     not disliked — e.g. an old sports
 *                                     title you're not returning to)
 *   shelved             -> Shelved
 *   abandoned           -> Dropped
 *
 * NOTE — "played" and "retired" were swapped in an earlier version of
 * this map (played -> Endless, retired -> Retired as its own label).
 * That was backwards against the user's actual Excel convention: it's
 * "retired" that means the endless/no-ending-but-done-with-it bucket,
 * and "played" that's the simple direct tag. Fixed here.
 *
 * Mastered isn't its own Backloggd status — Backloggd only exposes it as
 * a toggle on a Completed entry (Playthroughs.Mastered), never a
 * separate StatusRaw string. So a "completed" StatusRaw resolves to Beat
 * by default, then gets upgraded to 100% specifically when the game has
 * at least one playthrough with Mastered = 1 (passed in as
 * hasMasteredPlaythrough) — matching the user's own Excel convention
 * where 100% is a distinct tag from Beat, not a note on it.
 *
 * Precedence:
 *
 *   1. is_backlog AND is_playing together -> Unfinished (started while
 *      clearing the backlog, not done yet — distinct from either flag
 *      alone)
 *   2. is_backlog AND NOT hasFinishedPlaythrough -> Backlog, regardless
 *      of what StatusRaw says (see below)
 *   3. is_playing alone -> Playing
 *   4. Backloggd's own status string, mapped per the table above; if it
 *      resolves to Beat and hasMasteredPlaythrough is true, upgrade to
 *      100%
 *   5. is_backlog (remaining — e.g. a finished playthrough despite the
 *      flag, but no StatusRaw at all) -> Backlog
 *   6. is_wishlist -> Wishlist
 *   7. hasFinishedPlaythrough (no flags, no StatusRaw) -> Beat (or 100%
 *      if hasMasteredPlaythrough)
 *   8. has playthroughs, none finished -> Dropped
 *   9. otherwise -> Unknown
 *
 * WHY #2 EXISTS — an earlier version of this function checked StatusRaw
 * first, on the reasoning that it's a deliberate classification the user
 * already made and shouldn't be second-guessed. That reasoning was
 * wrong in one specific, checkable way: cross-tabulating status against
 * is_backlog and finish dates across the real 408-game export showed
 * that every single is_backlog=true game (all 114 of them) ALSO carries
 * a non-null StatusRaw — 52 marked "completed" with zero finished
 * playthroughs, 32 marked "played" with zero playthroughs at all, 20
 * more marked "played" with playthroughs but none finished, 10 marked
 * "completed" with no playthroughs at all. With the old precedence,
 * every one of those 114 games got swallowed into Beat/Endless instead
 * of ever showing as Backlog — which is exactly the bug reported
 * (Backlog empty, Endless/Beat containing games that were still
 * unplayed, e.g. Nioh and Super Meat Boy). Since none of those
 * conflicting rows have ANY completion evidence backing the status
 * string, trusting is_backlog over StatusRaw in that specific situation
 * isn't a guess — it's the reading the evidence actually supports. If a
 * future re-import ever produces an is_backlog=true game that DOES have
 * a finished playthrough, this rule steps aside (see precedence #2's
 * condition) and StatusRaw drives it as before.
 */
export type GameStatus =
  | "Unfinished"
  | "Beat"
  | "100%"
  | "Shelved"
  | "Endless"
  | "Played"
  | "Playing"
  | "Backlog"
  | "Wishlist"
  | "Dropped"
  | "Unknown";

const STATUS_RAW_MAP: Record<string, GameStatus> = {
  played: "Played",
  completed: "Beat",
  retired: "Endless",
  shelved: "Shelved",
  abandoned: "Dropped",
};

export function deriveStatus(
  game: Pick<
    Game,
    "isBacklog" | "isPlaying" | "isWishlist" | "statusRaw" | "hasFinishedPlaythrough" | "hasMasteredPlaythrough" | "playthroughCount"
  >
): GameStatus {
  if (game.isBacklog && game.isPlaying) return "Unfinished";
  if (game.isBacklog && !game.hasFinishedPlaythrough) return "Backlog";
  if (game.isPlaying) return "Playing";

  const fromStatusRaw = game.statusRaw ? STATUS_RAW_MAP[game.statusRaw.toLowerCase()] : undefined;
  if (fromStatusRaw) {
    if (fromStatusRaw === "Beat" && game.hasMasteredPlaythrough) return "100%";
    return fromStatusRaw;
  }

  if (game.isBacklog) return "Backlog";
  if (game.isWishlist) return "Wishlist";
  if (game.hasFinishedPlaythrough) return game.hasMasteredPlaythrough ? "100%" : "Beat";
  if ((game.playthroughCount ?? 0) > 0) return "Dropped";
  return "Unknown";
}
