import { selectQuery } from "../database/database";
import { getSetting, setSetting, SETTINGS_KEYS } from "./SettingsService";

/**
 * Powers the "Can't pick?" page (Phase 1: where -> device -> era -> a
 * filtered candidate pool; later phases add mood questions and ranking).
 *
 * Everything that encodes HOW the user organises their games lives in
 * DevicePickerConfig, stored as JSON in AppSettings so it can be edited
 * (Settings editor arrives in Phase 3) instead of being baked into code.
 * The defaults below mirror the user's "What do you want to play today"
 * flowchart, with the one deliberate deviation he asked for: the 2DS XL
 * ("3DS") also runs injected GBA/SNES/NES/GB/GBC ROMs natively, so those
 * rows are filed under 3DS in the sheet, not under Emulated.
 *
 * Matching is name-based and case-insensitive against Platforms.Name,
 * because that is what the spreadsheet importer writes into
 * UserGames.OwnedPlatformId (see PLATFORM_NAME_ALIASES in
 * SpreadsheetImporter.ts — "PSVita" lands on "PlayStation Vita", etc.).
 */

export interface DeviceDef {
  id: string;
  label: string;
  /** Where this device is typically used — drives the first wizard step. */
  locations: string[];
  /** Platforms.Name values that count as "lives on this device" when
   * they are the game's OWNED platform (UserGames.OwnedPlatformId). */
  ownedPlatforms: string[];
  /** Fallback only for games with NO owned platform recorded yet: if any
   * of the game's release platforms (GamePlatforms) is in this list the
   * game is assumed playable here. Never applied when an owned platform
   * is set, so a game filed under 3DS is not also offered on PC. */
  fallbackSystems: string[];
}

export interface EraDef {
  id: string;
  label: string;
  hint: string;
  /** Inclusive release-year range; null = open-ended. */
  minYear: number | null;
  maxYear: number | null;
}

export interface DevicePickerConfig {
  locations: string[];
  devices: DeviceDef[];
  eras: EraDef[];
  /** Platforms.Name values that force a game into the "arcade" era
   * regardless of release year (arcade has no clean year cut-off). */
  arcadePlatforms: string[];
}

export const UNKNOWN_ERA_ID = "unknown";
export const ARCADE_ERA_ID = "arcade";

export const DEFAULT_DEVICE_PICKER_CONFIG: DevicePickerConfig = {
  locations: ["At my desk", "On the couch", "On the move"],
  devices: [
    {
      id: "pc",
      label: "PC",
      locations: ["At my desk", "On the couch"],
      ownedPlatforms: ["PC (Microsoft Windows)", "PC", "Emulated", "Windows", "Mac", "Linux"],
      fallbackSystems: [
        "PlayStation 2", "Nintendo GameCube", "Wii", "Nintendo 64", "PlayStation 3",
        "Xbox", "Xbox 360", "Dreamcast", "Sega Saturn", "Arcade",
      ],
    },
    {
      id: "switch2",
      label: "Switch 2",
      locations: ["On the couch", "On the move"],
      ownedPlatforms: ["Nintendo Switch", "Nintendo Switch 2", "Nintendo Switch Online"],
      fallbackSystems: ["Nintendo Switch", "Nintendo Switch 2"],
    },
    {
      id: "vita",
      label: "PS Vita",
      locations: ["On the move", "On the couch"],
      ownedPlatforms: ["PlayStation Vita", "PlayStation Portable", "PlayStation"],
      fallbackSystems: ["PlayStation Vita", "PlayStation Portable", "PlayStation"],
    },
    {
      id: "3ds",
      label: "3DS (2DS XL)",
      locations: ["On the move", "On the couch"],
      ownedPlatforms: [
        "Nintendo 3DS", "New Nintendo 3DS", "Nintendo 2DS", "New Nintendo 2DS", "Nintendo DS",
        "Game Boy Advance", "Super Nintendo Entertainment System", "Nintendo Entertainment System",
        "Game Boy", "Game Boy Color",
      ],
      fallbackSystems: [
        "Nintendo 3DS", "New Nintendo 3DS", "Nintendo DS", "Game Boy Advance",
        "Super Nintendo Entertainment System", "Nintendo Entertainment System", "Game Boy", "Game Boy Color",
      ],
    },
  ],
  // Cut-offs follow the flowchart PDF. Order matters for display only;
  // assignment is by year range (ranges must not overlap).
  eras: [
    { id: "current", label: "Current", hint: "2021 and newer", minYear: 2021, maxYear: null },
    { id: "modern", label: "Modern", hint: "PS3 / 360 era up to 2020", minYear: 2006, maxYear: 2020 },
    { id: "retro", label: "Retro", hint: "Mid-90s to mid-2000s", minYear: 1995, maxYear: 2005 },
    { id: "vintage", label: "Vintage", hint: "NES and older / early 90s", minYear: null, maxYear: 1994 },
  ],
  arcadePlatforms: ["Arcade"],
};

export async function getDevicePickerConfig(): Promise<DevicePickerConfig> {
  const raw = await getSetting(SETTINGS_KEYS.DEVICE_PICKER_CONFIG);
  if (!raw) return DEFAULT_DEVICE_PICKER_CONFIG;
  try {
    const p = JSON.parse(raw) as Partial<DevicePickerConfig>;
    // Field-by-field fallback so a half-edited config can't blank the page.
    return {
      locations: Array.isArray(p.locations) && p.locations.length ? p.locations : DEFAULT_DEVICE_PICKER_CONFIG.locations,
      devices: Array.isArray(p.devices) && p.devices.length ? p.devices : DEFAULT_DEVICE_PICKER_CONFIG.devices,
      eras: Array.isArray(p.eras) && p.eras.length ? p.eras : DEFAULT_DEVICE_PICKER_CONFIG.eras,
      arcadePlatforms: Array.isArray(p.arcadePlatforms) ? p.arcadePlatforms : DEFAULT_DEVICE_PICKER_CONFIG.arcadePlatforms,
    };
  } catch {
    return DEFAULT_DEVICE_PICKER_CONFIG;
  }
}

export async function saveDevicePickerConfig(cfg: DevicePickerConfig): Promise<void> {
  await setSetting(SETTINGS_KEYS.DEVICE_PICKER_CONFIG, JSON.stringify(cfg));
}

/** One owned game with everything the picker (and, later, the ranker)
 * needs, loaded in a single query. */
export interface PickerGame {
  id: string;
  title: string;
  coverArtUrl: string | null;
  releaseYear: number | null;
  ownedPlatform: string | null;
  releasePlatforms: string[];
  genres: string[];
  themes: string[];
  gameModes: string[];
  isBacklog: boolean;
  isPlaying: boolean;
  statusRaw: string | null;
  desireToPlay: number;
  hltbMainStory: number | null;
  recommendationScore: number | null;
  comfortScore: number | null;
  totalHours: number;
}

interface PickerRow {
  Id: string;
  Title: string;
  CoverArtUrl: string | null;
  ReleaseYear: number | null;
  OwnedPlatform: string | null;
  ReleasePlatforms: string | null;
  Genres: string | null;
  Themes: string | null;
  GameModes: string | null;
  IsBacklog: number | null;
  IsPlaying: number | null;
  StatusRaw: string | null;
  DesireToPlay: number | null;
  HLTBMainStory: number | null;
  RecommendationScore: number | null;
  ComfortScore: number | null;
  TotalHours: number | null;
}

// Names can contain commas in theory, so lists are joined with a
// separator that cannot appear in IGDB names.
const SEP = "||";
const splitList = (s: string | null): string[] => (s ? s.split(SEP).filter(Boolean) : []);

/** Every non-wishlist game. Aggregates live in correlated subqueries
 * (same fan-out-avoidance reasoning as GameService.GAMES_QUERY). */
export async function loadPickerGames(): Promise<PickerGame[]> {
  const rows = await selectQuery<PickerRow>(`
    SELECT
      g.Id AS Id, g.Title AS Title, g.CoverArtUrl AS CoverArtUrl, g.ReleaseYear AS ReleaseYear,
      p.Name AS OwnedPlatform,
      (SELECT GROUP_CONCAT(pl.Name, '${SEP}') FROM GamePlatforms gp JOIN Platforms pl ON pl.Id = gp.PlatformId WHERE gp.GameId = g.Id) AS ReleasePlatforms,
      (SELECT GROUP_CONCAT(x.Name, '${SEP}') FROM GameGenres j JOIN Genres x ON x.Id = j.GenreId WHERE j.GameId = g.Id) AS Genres,
      (SELECT GROUP_CONCAT(x.Name, '${SEP}') FROM GameThemes j JOIN Themes x ON x.Id = j.ThemeId WHERE j.GameId = g.Id) AS Themes,
      (SELECT GROUP_CONCAT(x.Name, '${SEP}') FROM GameGameModes j JOIN GameModes x ON x.Id = j.GameModeId WHERE j.GameId = g.Id) AS GameModes,
      ug.IsBacklog AS IsBacklog, ug.IsPlaying AS IsPlaying, ug.StatusRaw AS StatusRaw,
      ug.DesireToPlay AS DesireToPlay, g.HLTBMainStory AS HLTBMainStory,
      (SELECT r.RecommendationScore FROM Recommendations r WHERE r.GameId = g.Id) AS RecommendationScore,
      (SELECT c.ComfortScore FROM ComfortRatings c WHERE c.GameId = g.Id) AS ComfortScore,
      COALESCE((SELECT SUM(COALESCE(t.HoursPlayed, 0)) FROM Playthroughs t WHERE t.GameId = g.Id), ug.TotalHours, 0) AS TotalHours
    FROM Games g
    JOIN UserGames ug ON ug.GameId = g.Id
    LEFT JOIN Platforms p ON p.Id = ug.OwnedPlatformId
    WHERE COALESCE(ug.IsWishlist, 0) = 0
  `);
  return rows.map((r) => ({
    id: r.Id,
    title: r.Title,
    coverArtUrl: r.CoverArtUrl,
    releaseYear: r.ReleaseYear,
    ownedPlatform: r.OwnedPlatform,
    releasePlatforms: splitList(r.ReleasePlatforms),
    genres: splitList(r.Genres),
    themes: splitList(r.Themes),
    gameModes: splitList(r.GameModes),
    isBacklog: r.IsBacklog === 1,
    isPlaying: r.IsPlaying === 1,
    statusRaw: r.StatusRaw,
    desireToPlay: r.DesireToPlay ?? 0,
    hltbMainStory: r.HLTBMainStory,
    recommendationScore: r.RecommendationScore,
    comfortScore: r.ComfortScore,
    totalHours: r.TotalHours ?? 0,
  }));
}

const lc = (s: string) => s.trim().toLowerCase();

/** Does this game live on this device? Owned platform wins; the release-
 * platform fallback only applies when no owned platform is recorded. */
export function gameOnDevice(game: PickerGame, device: DeviceDef): boolean {
  if (game.ownedPlatform) {
    const owned = lc(game.ownedPlatform);
    return device.ownedPlatforms.some((n) => lc(n) === owned);
  }
  const fallback = new Set(device.fallbackSystems.map(lc));
  return game.releasePlatforms.some((n) => fallback.has(lc(n)));
}

/** Era id for a game: arcade by platform, otherwise by release year,
 * otherwise UNKNOWN_ERA_ID. */
export function eraForGame(game: PickerGame, cfg: DevicePickerConfig): string {
  const arcade = new Set(cfg.arcadePlatforms.map(lc));
  if (
    (game.ownedPlatform && arcade.has(lc(game.ownedPlatform))) ||
    game.releasePlatforms.some((n) => arcade.has(lc(n)))
  ) {
    return ARCADE_ERA_ID;
  }
  const y = game.releaseYear;
  if (y == null) return UNKNOWN_ERA_ID;
  const era = cfg.eras.find((e) => (e.minYear == null || y >= e.minYear) && (e.maxYear == null || y <= e.maxYear));
  return era ? era.id : UNKNOWN_ERA_ID;
}

/** Games a person could actually sit down with today: not yet finished
 * or abandoned. Familiar picks (Phase 2) widen this to comfort games. */
export function isPlayableCandidate(game: PickerGame): boolean {
  if (game.isBacklog || game.isPlaying) return true;
  const s = (game.statusRaw ?? "").toLowerCase();
  return s === "played" || s === "" ;
}

export function devicesForLocation(cfg: DevicePickerConfig, location: string): DeviceDef[] {
  return cfg.devices.filter((d) => d.locations.some((l) => lc(l) === lc(location)));
}

export function filterByDevice(games: PickerGame[], device: DeviceDef): PickerGame[] {
  return games.filter((g) => isPlayableCandidate(g) && gameOnDevice(g, device));
}

/** Era buckets (with counts) for the games already filtered to a device,
 * in config order, then arcade and unknown if non-empty. */
export function eraCounts(games: PickerGame[], cfg: DevicePickerConfig): { id: string; label: string; hint: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const g of games) {
    const e = eraForGame(g, cfg);
    counts.set(e, (counts.get(e) ?? 0) + 1);
  }
  const out = cfg.eras.map((e) => ({ id: e.id, label: e.label, hint: e.hint, count: counts.get(e.id) ?? 0 }));
  out.push({ id: ARCADE_ERA_ID, label: "Arcade", hint: "Wildcard", count: counts.get(ARCADE_ERA_ID) ?? 0 });
  out.push({ id: UNKNOWN_ERA_ID, label: "Unknown era", hint: "No release year", count: counts.get(UNKNOWN_ERA_ID) ?? 0 });
  return out;
}

export function filterByEra(games: PickerGame[], cfg: DevicePickerConfig, eraId: string | null): PickerGame[] {
  if (!eraId) return games;
  return games.filter((g) => eraForGame(g, cfg) === eraId);
}
