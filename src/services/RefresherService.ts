import { getSetting, setSetting, getRomFolders, getIgdbCredentials, SETTINGS_KEYS } from "./SettingsService";
import { getDatabase } from "../database/database";

/**
 * "Refresher" popup — a periodic nudge to walk back through everything
 * GameVault depends on you keeping current (your library export, your
 * ML model/CSVs, IGDB credentials, path overrides), rather than
 * silently going stale until something breaks. Shown at most once every
 * REFRESHER_INTERVAL_DAYS, tracked via SETTINGS_KEYS.LAST_REFRESHER_AT
 * so it survives restarts and doesn't nag on every launch.
 *
 * Scope note: the original ask described the popup pre-filling a file
 * picker with "the last used file by default" per item. That's not
 * buildable on top of the app's current import flow, which reads plain
 * browser File objects from an <input type="file"> — the web platform
 * deliberately never exposes a file's real path to a page for
 * security reasons, so there's no path to remember or default a native
 * file dialog to. Getting a genuine "reopens to your last file" picker
 * would mean switching the CSV/JSON import inputs over to Tauri's own
 * dialog+filesystem APIs (the same pattern already used for the
 * Playnite export and ROM folder scanning) — a real, larger follow-up,
 * not something to fake here. What this DOES do: walk through every
 * item that needs periodic attention, show its current state, and link
 * straight to the right part of Settings to update it.
 */

const REFRESHER_INTERVAL_DAYS = 14;

export async function shouldShowRefresher(): Promise<boolean> {
  const lastShown = await getSetting(SETTINGS_KEYS.LAST_REFRESHER_AT);
  if (!lastShown) return true;
  const elapsedMs = Date.now() - new Date(lastShown).getTime();
  return elapsedMs >= REFRESHER_INTERVAL_DAYS * 24 * 60 * 60 * 1000;
}

export async function markRefresherShown(): Promise<void> {
  await setSetting(SETTINGS_KEYS.LAST_REFRESHER_AT, new Date().toISOString());
}

export interface RefresherItem {
  key: string;
  label: string;
  description: string;
  /** null when there's nothing to check a configured/unconfigured state
   * against (e.g. "re-import your library export" — always worth doing
   * periodically, not something with an on/off state). */
  status: string | null;
}

/**
 * Builds the checklist shown in the popup. Each item reflects real,
 * currently-read state (nothing guessed) — a library game count, whether
 * IGDB credentials or the GLIP paths are set, how many ROM folders are
 * configured — so the popup is actually useful to skim rather than
 * generic boilerplate every time.
 */
export async function getRefresherItems(): Promise<RefresherItem[]> {
  const db = await getDatabase();
  const [gameCountRows, igdbCreds, glipProjectPath, glipPythonPath, steamOverride, romFolders] = await Promise.all([
    db.select<{ Count: number }>(`SELECT COUNT(*) AS Count FROM Games`),
    getIgdbCredentials(),
    getSetting(SETTINGS_KEYS.GLIP_PROJECT_PATH),
    getSetting(SETTINGS_KEYS.GLIP_PYTHON_PATH),
    getSetting(SETTINGS_KEYS.STEAM_PATH_OVERRIDE),
    getRomFolders(),
  ]);
  const gameCount = gameCountRows[0]?.Count ?? 0;

  return [
    {
      key: "import",
      label: "Library export (Backloggd JSON / Excel-Sheet CSV)",
      description: `Re-import your latest export so new plays, ratings, and status changes make it in. Your library currently has ${gameCount} game${gameCount === 1 ? "" : "s"} on record.`,
      status: null,
    },
    {
      key: "metadata",
      label: "IGDB metadata & cover art",
      description: "Fetch metadata for anything imported since the last run — new games show up ungrouped/uncategorized until this runs.",
      status: igdbCreds ? "Credentials saved" : "Not configured",
    },
    {
      key: "glip",
      label: "GLIP model & project path",
      description: "The ML recommendation model GLIP trains on your library goes stale as your library changes — retrain it periodically from GLIP's own tooling.",
      status: glipProjectPath && glipPythonPath ? "Configured" : "Not fully configured",
    },
    {
      key: "steam",
      label: "Steam install path",
      description: "Only needed if auto-detection ever stops finding your Steam install (e.g. after moving it to a new drive).",
      status: steamOverride ? `Override set: ${steamOverride}` : "Using auto-detected path",
    },
    {
      key: "roms",
      label: "ROM folders",
      description: "Folders GameVault scans for emulated games on the Hardware page — add or remove any that changed.",
      status: `${romFolders.length} folder${romFolders.length === 1 ? "" : "s"} configured`,
    },
  ];
}
