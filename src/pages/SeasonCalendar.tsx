import { useEffect, useMemo, useState } from "react";
import { getDatabase } from "../database/database";
import { getGames } from "../services/GameService";
import {
  addSeasonalPick,
  getAllSeasonalPicks,
  groupIntoSpans,
  removeSeasonalPick,
  seedDefaultSeasonalPicks,
  type SeasonalPickRow,
  type SeasonalPickSpan,
  type SeedReport,
} from "../services/SeasonalPicksService";
import {
  SEASON_THEMES,
  getCurrentSeason,
  getNextSeason,
  getPrevSeason,
  type SeasonKey,
} from "../themes/seasonThemes";
import SeasonMotifBackground from "../components/SeasonMotifBackground";
import CoverArt from "../components/CoverArt";
import ScreenshotAchievementPanel from "../components/ScreenshotAchievementPanel";
import { Game } from "../types/game";

interface Props {
  onSelectGame: (game: Game) => void;
}

/**
 * Phase 1 of the seasons feature (see the season-design conversation):
 * a "comfort game calendar" showing which game(s) the user personally
 * associates with each month, one season (3 months) at a time, with a
 * full season-specific theme override — palette + illustrative SVG
 * line-art motif — while this page is open. The rest of the app is
 * untouched; extending this theme engine app-wide (plus the Settings
 * Automatic/Manual toggle) is Phase 2, not built here.
 *
 * A game can span multiple consecutive month-cells (rendered as one card
 * spanning that many grid columns) or a season can hold several
 * different single-month games side by side — both are just rows in
 * SeasonalPicks, reduced to renderable spans by groupIntoSpans.
 */
export default function SeasonCalendar({ onSelectGame }: Props) {
  const [season, setSeason] = useState<SeasonKey>(getCurrentSeason());
  const [picks, setPicks] = useState<SeasonalPickRow[]>([]);
  const [library, setLibrary] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [assignMonths, setAssignMonths] = useState<number[] | null>(null); // non-null while the assign panel is open
  const [assignQuery, setAssignQuery] = useState("");
  const [assignSaving, setAssignSaving] = useState(false);

  const [seedReport, setSeedReport] = useState<SeedReport | null>(null);
  const [seeding, setSeeding] = useState(false);

  const theme = SEASON_THEMES[season];

  function load() {
    setLoading(true);
    setError(null);
    Promise.all([getAllSeasonalPicks(), getGames()])
      .then(([p, g]) => {
        setPicks(p);
        setLibrary(g);
        setLoading(false);
      })
      .catch((e) => {
        setError(String(e));
        setLoading(false);
      });
  }

  useEffect(() => {
    load();
  }, []);

  const spans = useMemo(() => groupIntoSpans(picks, theme.months), [picks, theme.months]);

  // Row assignment: most months hold exactly one pick, but the schema
  // allows more (no UNIQUE constraint on Month — see schema.ts), so this
  // stacks any that collide instead of overlapping them visually.
  const spansWithLayout = useMemo(() => {
    const occupancy = [0, 0, 0];
    return spans.map((span) => {
      const colIndexes = span.months.map((m) => theme.months.indexOf(m));
      const row = Math.max(...colIndexes.map((i) => occupancy[i]));
      colIndexes.forEach((i) => {
        occupancy[i] = row + 1;
      });
      const startCol = Math.min(...colIndexes);
      return { span, startCol, colSpan: colIndexes.length, row };
    });
  }, [spans, theme.months]);

  const rowCount = Math.max(1, ...spansWithLayout.map((s) => s.row + 1));

  async function handleRemove(span: SeasonalPickSpan) {
    const db = await getDatabase();
    await removeSeasonalPick(db, span.gameId, span.months);
    load();
  }

  async function handleAssign(gameId: string) {
    if (!assignMonths) return;
    setAssignSaving(true);
    try {
      const db = await getDatabase();
      await addSeasonalPick(db, gameId, assignMonths);
      setAssignMonths(null);
      setAssignQuery("");
      load();
    } finally {
      setAssignSaving(false);
    }
  }

  async function handleSeed() {
    setSeeding(true);
    try {
      const db = await getDatabase();
      const report = await seedDefaultSeasonalPicks(db);
      setSeedReport(report);
      load();
    } finally {
      setSeeding(false);
    }
  }

  const filteredLibrary = assignQuery.trim()
    ? library.filter((g) => g.title.toLowerCase().includes(assignQuery.trim().toLowerCase())).slice(0, 8)
    : [];

  if (loading) return <p className="text-gray-400">Loading Season Calendar...</p>;
  if (error) return <p className="text-red-400">{error}</p>;

  return (
    <div
      className="-m-8 min-h-[calc(100%+4rem)] p-8"
      style={{ backgroundImage: theme.backdropGradient, transition: "background-image 300ms ease" }}
    >
      <div className="relative overflow-hidden rounded-2xl" style={{ minHeight: "calc(100vh - 8rem)" }}>
        <SeasonMotifBackground motif={theme.motif} color={theme.accent} />

        <div className="relative z-10 p-6">
          <div className="flex items-center justify-between">
            <button
              onClick={() => setSeason(getPrevSeason(season))}
              className="rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition hover:opacity-80"
              style={{ color: theme.headingText, borderColor: theme.panelBorder, backgroundColor: theme.accentSoft }}
            >
              ‹ {SEASON_THEMES[getPrevSeason(season)].label}
            </button>

            <div className="text-center">
              <h1 className="text-3xl font-bold" style={{ color: theme.headingText }}>
                {theme.label}
              </h1>
              <p className="mt-1 text-sm" style={{ color: theme.mutedText }}>
                {theme.monthLabels.join(" · ")}
              </p>
            </div>

            <button
              onClick={() => setSeason(getNextSeason(season))}
              className="rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition hover:opacity-80"
              style={{ color: theme.headingText, borderColor: theme.panelBorder, backgroundColor: theme.accentSoft }}
            >
              {SEASON_THEMES[getNextSeason(season)].label} ›
            </button>
          </div>

          {/* Month headers */}
          <div className="mt-8 grid grid-cols-3 gap-4">
            {theme.monthLabels.map((label) => (
              <div key={label} className="text-center text-sm font-semibold uppercase tracking-wide" style={{ color: theme.mutedText }}>
                {label}
              </div>
            ))}
          </div>

          {/* Calendar grid: spanning cards + per-month empty-slot add buttons */}
          <div
            className="mt-3 grid grid-cols-3 gap-4"
            style={{ gridTemplateRows: `repeat(${rowCount}, minmax(120px, auto)) auto` }}
          >
            {spansWithLayout.map(({ span, startCol, colSpan, row }) => (
              <div
                key={`${span.gameId}-${span.months.join("-")}`}
                className="group relative flex cursor-pointer flex-col overflow-hidden rounded-xl ring-1 transition hover:scale-[1.01]"
                style={{
                  gridColumn: `${startCol + 1} / span ${colSpan}`,
                  gridRow: row + 1,
                  backgroundColor: theme.panelBg,
                  borderColor: theme.panelBorder,
                }}
                onClick={() => {
                  const game = library.find((g) => g.id === span.gameId);
                  if (game) onSelectGame(game);
                }}
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemove(span);
                  }}
                  className="absolute right-2 top-2 z-10 rounded-full bg-black/40 px-2 py-0.5 text-xs text-white opacity-0 transition group-hover:opacity-100"
                >
                  Remove
                </button>
                <div className="flex flex-1 items-center gap-3 p-3">
                  <CoverArt
                    gameId={span.gameId}
                    url={span.coverArtUrl}
                    alt={span.title}
                    className="h-20 w-14 flex-shrink-0 rounded-md object-cover"
                  />
                  <div>
                    <p className="font-semibold" style={{ color: theme.headingText }}>
                      {span.title}
                    </p>
                    {colSpan > 1 && (
                      <p className="text-xs" style={{ color: theme.mutedText }}>
                        Spans {colSpan} months
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {/* One "+ add" button per month column, in the row right after
                whatever's already there, so it never overlaps a card. */}
            {theme.months.map((month, i) => (
              <button
                key={`add-${month}`}
                onClick={() => {
                  setAssignMonths([month]);
                  setAssignQuery("");
                }}
                className="flex min-h-[64px] items-center justify-center rounded-xl border-2 border-dashed text-sm font-medium transition hover:opacity-80"
                style={{ gridColumn: i + 1, gridRow: rowCount + 1, borderColor: theme.panelBorder, color: theme.mutedText }}
              >
                + Add game
              </button>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-3">
            <button
              onClick={handleSeed}
              disabled={seeding}
              className="rounded-lg px-4 py-2 text-sm font-semibold transition hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: theme.accent, color: "#0b0f19" }}
            >
              {seeding ? "Matching your library..." : "Auto-fill my picks"}
            </button>
            <p className="text-xs" style={{ color: theme.mutedText }}>
              Matches the games from our season-design conversation (Bloodborne, Stardew Valley, Kingdom Hearts II,
              Sekiro, Persona 4 Golden, FC/FIFA, Cyberpunk 2077, Baldur's Gate 3) against your library by title and
              fills in any months still empty.
            </p>
          </div>

          {seedReport && (
            <div
              className="mt-4 rounded-xl p-4 text-sm ring-1"
              style={{ backgroundColor: theme.panelBg, borderColor: theme.panelBorder, color: theme.bodyText }}
            >
              {seedReport.matched.length > 0 && (
                <p>
                  <span className="font-semibold">Matched:</span>{" "}
                  {seedReport.matched.map((m) => `${m.queryTitle} → ${m.matchedTitle}`).join(", ")}
                </p>
              )}
              {seedReport.alreadyAssigned.length > 0 && (
                <p className="mt-1">
                  <span className="font-semibold">Already set:</span>{" "}
                  {seedReport.alreadyAssigned.map((m) => m.queryTitle).join(", ")}
                </p>
              )}
              {seedReport.unmatched.length > 0 && (
                <p className="mt-1">
                  <span className="font-semibold">Couldn't find in your library — add manually:</span>{" "}
                  {seedReport.unmatched.map((m) => m.queryTitle).join(", ")}
                </p>
              )}
              <button onClick={() => setSeedReport(null)} className="mt-2 text-xs underline opacity-70 hover:opacity-100">
                Dismiss
              </button>
            </div>
          )}

          {/* Bottom half: the top calendar grid above is unchanged — this
              is a separate, additive panel rotating through the user's own
              screenshots/clips for this season's months. */}
          <div className="mt-10">
            <ScreenshotAchievementPanel
              months={theme.months}
              accent={theme.accent}
              headingText={theme.headingText}
              mutedText={theme.mutedText}
              panelBg={theme.panelBg}
              panelBorder={theme.panelBorder}
            />
          </div>
        </div>
      </div>

      {assignMonths && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setAssignMonths(null)}>
          <div
            className="w-full max-w-md rounded-2xl bg-gray-900 p-5 ring-1 ring-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-white">
              Assign a game to {assignMonths.map((m) => theme.monthLabels[theme.months.indexOf(m)]).join(", ")}
            </h2>

            <div className="mt-3">
              <p className="mb-1 text-xs font-medium text-gray-400">Extend across more of this season's months</p>
              <div className="flex gap-2">
                {theme.months.map((m, i) => (
                  <button
                    key={m}
                    onClick={() =>
                      setAssignMonths((prev) =>
                        prev && prev.includes(m) ? prev.filter((x) => x !== m) : [...(prev ?? []), m]
                      )
                    }
                    className={
                      "flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ring-1 transition " +
                      (assignMonths.includes(m)
                        ? "bg-amber-500 text-gray-950 ring-amber-400"
                        : "text-gray-400 ring-white/10 hover:bg-gray-800")
                    }
                  >
                    {theme.monthLabels[i]}
                  </button>
                ))}
              </div>
            </div>

            <input
              autoFocus
              value={assignQuery}
              onChange={(e) => setAssignQuery(e.target.value)}
              placeholder="Search your library..."
              className="mt-4 w-full rounded-lg bg-gray-800 px-3 py-2 text-sm text-gray-100 ring-1 ring-white/10 focus:outline-none focus:ring-amber-500"
            />

            <div className="mt-2 max-h-64 overflow-y-auto">
              {filteredLibrary.map((g) => (
                <button
                  key={g.id}
                  disabled={assignSaving}
                  onClick={() => handleAssign(g.id)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-gray-200 hover:bg-gray-800 disabled:opacity-50"
                >
                  <CoverArt gameId={g.id} url={g.coverArtUrl ?? null} alt={g.title} className="h-10 w-7 rounded object-cover" />
                  {g.title}
                </button>
              ))}
              {assignQuery.trim() && filteredLibrary.length === 0 && (
                <p className="px-2 py-2 text-sm text-gray-500">No matches in your library.</p>
              )}
            </div>

            <button onClick={() => setAssignMonths(null)} className="mt-3 text-xs text-gray-500 underline hover:text-gray-300">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
