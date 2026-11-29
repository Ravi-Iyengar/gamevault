import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getDatabase } from "../database/database";
import { getSetting, SETTINGS_KEYS } from "../services/SettingsService";
import CoverArt from "./CoverArt";
import {
  scanScreenshotLibrary,
  getMasteredGames,
  entriesForMonths,
  pickNextSlot,
  pickEntryForSlot,
  type ScreenshotEntry,
  type MasteredGameEntry,
  type RotationPick,
} from "../services/ScreenshotGalleryService";

interface Props {
  months: number[]; // the season currently on screen, e.g. [6,7,8]
  accent: string;
  headingText: string;
  mutedText: string;
  panelBg: string;
  panelBorder: string;
}

const ROTATION_INTERVAL_MS = 6000;

const SLOT_LABEL: Record<RotationPick["slot"], string> = {
  screenshot: "Screenshot",
  video: "Clip",
  achievement: "Mastered 💯",
};

/**
 * Bottom-half panel for the Season Calendar page: a rotating window into
 * the user's own screenshots/clips folder (configured in Settings) plus
 * cover art for games mastered/100%'d within the season's months,
 * any year. See ScreenshotGalleryService.ts for the scanning/rotation
 * logic and its disclosed security-scope note.
 */
export default function ScreenshotAchievementPanel({ months, accent, headingText, mutedText, panelBg, panelBorder }: Props) {
  const [folderPath, setFolderPath] = useState<string | null | undefined>(undefined); // undefined = still loading
  const [allScreenshots, setAllScreenshots] = useState<ScreenshotEntry[]>([]);
  const [allMastered, setAllMastered] = useState<MasteredGameEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [current, setCurrent] = useState<RotationPick | null>(null);
  const historyRef = useRef<RotationPick["slot"][]>([]);

  useEffect(() => {
    getDatabase()
      .then(async (db) => {
        setAllMastered(await getMasteredGames(db));
        const path = await getSetting(SETTINGS_KEYS.SCREENSHOTS_FOLDER_PATH);
        setFolderPath(path);
        if (!path) return;
        setAllScreenshots(await scanScreenshotLibrary(db, path));
      })
      .catch((e) => setLoadError(String(e)));
  }, []);

  const screenshotPool = folderPath ? entriesForMonths(allScreenshots, months) : [];
  const masteredPool = entriesForMonths(allMastered, months);
  const hasAnything = screenshotPool.length > 0 || masteredPool.length > 0;

  useEffect(() => {
    if (!hasAnything) {
      setCurrent(null);
      return;
    }

    function advance() {
      const slot = pickNextSlot(historyRef.current);
      const pick = pickEntryForSlot(screenshotPool, masteredPool, slot);
      if (!pick) return;
      historyRef.current = [...historyRef.current, pick.slot].slice(-3);
      setCurrent(pick);
    }

    advance();
    const interval = setInterval(advance, ROTATION_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenshotPool.map((e) => e.path).join("|"), masteredPool.map((e) => e.gameId).join("|")]);

  if (loadError) {
    return (
      <p className="text-sm" style={{ color: mutedText }}>
        Couldn't load screenshots: {loadError}
      </p>
    );
  }

  if (folderPath === undefined) return null; // still loading settings, avoid a flash of the empty state

  if (!folderPath && masteredPool.length === 0) {
    return (
      <div className="rounded-xl p-4 text-sm ring-1" style={{ backgroundColor: panelBg, borderColor: panelBorder, color: mutedText }}>
        No screenshots folder configured yet — set one in Settings → "Screenshot & Achievement Viewer" to bring
        your own captures into this page.
      </div>
    );
  }

  if (!hasAnything) {
    return (
      <div className="rounded-xl p-4 text-sm ring-1" style={{ backgroundColor: panelBg, borderColor: panelBorder, color: mutedText }}>
        Nothing to show for this season's months yet.
      </div>
    );
  }

  return (
    <div className="rounded-xl p-4 ring-1" style={{ backgroundColor: panelBg, borderColor: panelBorder }}>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide" style={{ color: mutedText }}>
          From your library
        </h2>
        {current && (
          <span
            className="rounded-full px-2 py-0.5 text-xs font-medium"
            style={{ backgroundColor: accent, color: "#0b0f19" }}
          >
            {SLOT_LABEL[current.slot]}
          </span>
        )}
      </div>

      {current && (
        <div className="mt-3 flex flex-col items-center">
          <div className="w-full max-w-xl overflow-hidden rounded-lg" style={{ maxHeight: "22rem" }}>
            {current.slot === "achievement" ? (
              <div className="flex justify-center">
                <CoverArt
                  gameId={current.entry.gameId}
                  url={current.entry.coverArtUrl}
                  alt={current.entry.title}
                  className="h-80 w-auto rounded-lg object-contain"
                />
              </div>
            ) : current.slot === "video" ? (
              <video
                key={current.entry.path}
                src={convertFileSrc(current.entry.path)}
                className="w-full"
                controls
                autoPlay
                muted
                loop
              />
            ) : (
              <img
                key={current.entry.path}
                src={convertFileSrc(current.entry.path)}
                alt={current.entry.gameTitle ?? "Screenshot"}
                className="w-full object-contain"
              />
            )}
          </div>
          <p className="mt-2 text-sm font-medium" style={{ color: headingText }}>
            {current.slot === "achievement" ? current.entry.title : current.entry.gameTitle}
          </p>
        </div>
      )}
    </div>
  );
}
