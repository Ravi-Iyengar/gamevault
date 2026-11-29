import { useEffect, useMemo, useState } from "react";
import { getDatabase } from "../database/database";
import {
  getRoadmapEntries,
  getRoadmapWeeklyHours,
  setRoadmapWeeklyHours,
  addRoadmapEntry,
  removeRoadmapEntry,
  reorderRoadmapEntries,
  setRoadmapEstimateOverride,
  computeWeeklyAllocation,
  simulateRoadmap,
  MAX_ROADMAP_GAMES,
  RoadmapEntry,
} from "../services/RoadmapService";
import { Game } from "../types/game";
import CoverArt from "../components/CoverArt";

interface Props {
  onSelectGame: (game: Game) => void;
}

interface LibraryGameOption {
  id: string;
  title: string;
  coverArtUrl: string | null;
}

/**
 * A loose "what should I play this week" planner — not a deadline
 * tracker. Pick up to 3 games, say roughly how many hours a week you've
 * got (change it anytime), rank them, and it suggests a weekly split and
 * a rough "done in about N weeks" per game. Everything here recomputes
 * live from your actual logged hours, so there's nothing to keep in sync
 * by hand as you play.
 */
export default function Roadmap({ onSelectGame }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [entries, setEntries] = useState<RoadmapEntry[]>([]);
  const [weeklyHours, setWeeklyHours] = useState(5);
  const [weeklyHoursInput, setWeeklyHoursInput] = useState("5");

  const [library, setLibrary] = useState<LibraryGameOption[]>([]);
  const [addQuery, setAddQuery] = useState("");
  const [estimateDraft, setEstimateDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const db = await getDatabase();
      const [entryRows, hours, libraryRows] = await Promise.all([
        getRoadmapEntries(db),
        getRoadmapWeeklyHours(),
        db.select<{ Id: string; Title: string; CoverArtUrl: string | null }>(`SELECT Id, Title, CoverArtUrl FROM Games`),
      ]);
      setEntries(entryRows);
      setWeeklyHours(hours);
      setWeeklyHoursInput(String(hours));
      setLibrary(libraryRows.map((g) => ({ id: g.Id, title: g.Title, coverArtUrl: g.CoverArtUrl })));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleWeeklyHoursBlur() {
    const parsed = Number(weeklyHoursInput);
    const clamped = Number.isFinite(parsed) && parsed >= 0 ? parsed : weeklyHours;
    setWeeklyHours(clamped);
    setWeeklyHoursInput(String(clamped));
    await setRoadmapWeeklyHours(clamped);
  }

  async function handleAdd(gameId: string) {
    const db = await getDatabase();
    const added = await addRoadmapEntry(db, gameId);
    if (added) {
      setAddQuery("");
      setEntries(await getRoadmapEntries(db));
    }
  }

  async function handleRemove(gameId: string) {
    const db = await getDatabase();
    await removeRoadmapEntry(db, gameId);
    setEntries(await getRoadmapEntries(db));
  }

  async function handleMove(gameId: string, direction: -1 | 1) {
    const order = entries.map((e) => e.gameId);
    const index = order.indexOf(gameId);
    const swapWith = index + direction;
    if (swapWith < 0 || swapWith >= order.length) return;
    [order[index], order[swapWith]] = [order[swapWith], order[index]];
    const db = await getDatabase();
    await reorderRoadmapEntries(db, order);
    setEntries(await getRoadmapEntries(db));
  }

  async function handleSaveEstimate(gameId: string) {
    const raw = estimateDraft[gameId];
    const parsed = raw != null && raw.trim() !== "" ? Number(raw) : null;
    const hours = parsed != null && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    const db = await getDatabase();
    await setRoadmapEstimateOverride(db, gameId, hours);
    setEstimateDraft((prev) => {
      const next = { ...prev };
      delete next[gameId];
      return next;
    });
    setEntries(await getRoadmapEntries(db));
  }

  const resolvableEntries = useMemo(
    () =>
      entries
        .filter((e) => e.remainingHours != null)
        .map((e) => ({ gameId: e.gameId, priority: e.priority, remainingHours: e.remainingHours as number })),
    [entries]
  );
  const needsEstimate = entries.filter((e) => e.estimatedHours == null);

  const thisWeek = useMemo(() => computeWeeklyAllocation(resolvableEntries, weeklyHours), [resolvableEntries, weeklyHours]);
  const simulation = useMemo(() => simulateRoadmap(resolvableEntries, weeklyHours), [resolvableEntries, weeklyHours]);

  const thisWeekByGame = new Map(thisWeek.allocations.map((a) => [a.gameId, a.hours]));

  const addableLibrary = addQuery.trim()
    ? library
        .filter((g) => !entries.some((e) => e.gameId === g.id))
        .filter((g) => g.title.toLowerCase().includes(addQuery.trim().toLowerCase()))
        .slice(0, 8)
    : [];

  if (loading) return <p className="text-gray-400">Loading Roadmap...</p>;
  if (error) return <p className="text-red-400">Failed to load Roadmap: {error}</p>;

  return (
    <div>
      <h1 className="text-2xl font-bold text-white">Roadmap</h1>
      <p className="mt-2 max-w-2xl text-sm text-gray-400">
        A rough weekly nudge, not a deadline planner. Pick up to {MAX_ROADMAP_GAMES} games, tell it how many hours
        a week you've realistically got, and it'll suggest how to split your time — leaning toward whatever you've
        ranked higher, even if a longer game "deserves" the hours more. Change any of this whenever life happens.
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl bg-gray-800/60 px-4 py-3 ring-1 ring-white/10">
        <label className="text-sm font-medium text-gray-300">Hours I've got this week:</label>
        <input
          type="number"
          min={0}
          step={0.5}
          value={weeklyHoursInput}
          onChange={(e) => setWeeklyHoursInput(e.target.value)}
          onBlur={handleWeeklyHoursBlur}
          className="w-20 rounded-lg bg-gray-900 px-2 py-1 text-sm text-gray-100 ring-1 ring-white/10 focus:outline-none focus:ring-amber-500"
        />
        <span className="text-xs text-gray-500">Update this anytime — everything below recalculates from it.</span>
      </div>

      {entries.length === 0 ? (
        <p className="mt-8 text-sm text-gray-500">
          Nothing on the roadmap yet — search for a game below to get started.
        </p>
      ) : (
        <>
          <div className="mt-6 rounded-xl bg-gray-800/40 px-4 py-3 ring-1 ring-white/10">
            {simulation.stalled ? (
              <p className="text-sm text-amber-400">
                Set some hours/week above to get a "done by" estimate — right now there's nothing to divide up.
              </p>
            ) : simulation.totalWeeks === 0 ? (
              <p className="text-sm text-emerald-400">Everything here is already at or past your estimate. 🎉</p>
            ) : (
              <p className="text-sm text-gray-200">
                Roughly <span className="font-semibold text-amber-400">{simulation.totalWeeks} week{simulation.totalWeeks === 1 ? "" : "s"}</span> to
                clear this whole batch at {weeklyHours}h/week.
              </p>
            )}
            {needsEstimate.length > 0 && (
              <p className="mt-1 text-xs text-gray-500">
                {needsEstimate.map((e) => e.title).join(", ")} {needsEstimate.length === 1 ? "needs" : "need"} an hours
                estimate below before {needsEstimate.length === 1 ? "it" : "they"} can be counted.
              </p>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-3">
            {entries.map((entry, i) => {
              const weekHours = thisWeekByGame.get(entry.gameId) ?? 0;
              const finishWeek = simulation.finishWeekByGame.get(entry.gameId);
              const draft = estimateDraft[entry.gameId];

              return (
                <div key={entry.gameId} className="flex items-center gap-4 rounded-xl bg-gray-800/60 p-3 ring-1 ring-white/10">
                  <div className="flex flex-col gap-1">
                    <button
                      onClick={() => handleMove(entry.gameId, -1)}
                      disabled={i === 0}
                      className="rounded bg-gray-900 px-1.5 py-0.5 text-xs text-gray-400 hover:text-amber-400 disabled:opacity-30"
                      title="Higher priority"
                    >
                      ▲
                    </button>
                    <button
                      onClick={() => handleMove(entry.gameId, 1)}
                      disabled={i === entries.length - 1}
                      className="rounded bg-gray-900 px-1.5 py-0.5 text-xs text-gray-400 hover:text-amber-400 disabled:opacity-30"
                      title="Lower priority"
                    >
                      ▼
                    </button>
                  </div>

                  <button onClick={() => onSelectGame({ id: entry.gameId, title: entry.title })} className="flex-shrink-0">
                    <CoverArt gameId={entry.gameId} url={entry.coverArtUrl} alt={entry.title} className="h-20 w-14 rounded-md object-cover" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-semibold text-gray-100">{entry.title}</p>
                      <span className="flex-shrink-0 rounded-full bg-gray-900 px-2 py-0.5 text-[10px] font-medium text-gray-400">
                        Priority {entry.priority}
                      </span>
                    </div>

                    {entry.estimatedHours == null ? (
                      <div className="mt-1.5 flex items-center gap-2">
                        <input
                          value={draft ?? ""}
                          onChange={(e) => setEstimateDraft((prev) => ({ ...prev, [entry.gameId]: e.target.value }))}
                          placeholder="Your estimate, in hours"
                          className="w-40 rounded-lg bg-gray-900 px-2 py-1 text-xs text-gray-100 ring-1 ring-white/10 focus:outline-none focus:ring-amber-500"
                        />
                        <button
                          onClick={() => handleSaveEstimate(entry.gameId)}
                          className="rounded bg-amber-500/20 px-2 py-1 text-xs text-amber-400 hover:bg-amber-500/30"
                        >
                          Set
                        </button>
                        <span className="text-[11px] text-gray-500">No HLTB/IGDB estimate found for this one.</span>
                      </div>
                    ) : (
                      <p className="mt-0.5 text-xs text-gray-400">
                        ~{entry.estimatedHours}h to beat
                        <span className="text-gray-600">
                          {" "}
                          ({entry.estimatedHoursOverride != null ? "your estimate" : entry.hltbMainStory != null ? "your HLTB" : "IGDB"})
                        </span>
                        {" · "}
                        {entry.hoursPlayed}h logged
                        {" · "}
                        {entry.remainingHours === 0 ? (
                          <span className="text-emerald-400">already there</span>
                        ) : (
                          <>{entry.remainingHours}h left</>
                        )}
                        <button
                          onClick={() => setEstimateDraft((prev) => ({ ...prev, [entry.gameId]: String(entry.estimatedHoursOverride ?? "") }))}
                          className="ml-2 text-gray-600 underline hover:text-gray-400"
                        >
                          adjust
                        </button>
                      </p>
                    )}

                    {draft != null && entry.estimatedHours != null && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <input
                          value={draft}
                          onChange={(e) => setEstimateDraft((prev) => ({ ...prev, [entry.gameId]: e.target.value }))}
                          placeholder="Your estimate, in hours"
                          className="w-40 rounded-lg bg-gray-900 px-2 py-1 text-xs text-gray-100 ring-1 ring-white/10 focus:outline-none focus:ring-amber-500"
                        />
                        <button
                          onClick={() => handleSaveEstimate(entry.gameId)}
                          className="rounded bg-amber-500/20 px-2 py-1 text-xs text-amber-400 hover:bg-amber-500/30"
                        >
                          Save
                        </button>
                        <button
                          onClick={() =>
                            setEstimateDraft((prev) => {
                              const next = { ...prev };
                              delete next[entry.gameId];
                              return next;
                            })
                          }
                          className="text-xs text-gray-600 hover:text-gray-400"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex-shrink-0 text-right">
                    {entry.remainingHours === 0 ? (
                      <p className="text-sm font-semibold text-emerald-400">Done</p>
                    ) : weekHours > 0 ? (
                      <>
                        <p className="text-lg font-bold text-amber-400">{weekHours.toFixed(1)}h</p>
                        <p className="text-[11px] text-gray-500">this week</p>
                        {finishWeek != null && (
                          <p className="mt-1 text-[11px] text-gray-500">~{finishWeek} wk{finishWeek === 1 ? "" : "s"} away</p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-gray-600">no hours this week</p>
                    )}
                    <button onClick={() => handleRemove(entry.gameId)} className="mt-2 text-[11px] text-gray-600 underline hover:text-red-400">
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {entries.length < MAX_ROADMAP_GAMES && (
        <div className="mt-6">
          <label className="text-xs font-medium text-gray-400">Add a game ({entries.length}/{MAX_ROADMAP_GAMES})</label>
          <div className="relative mt-1 max-w-md">
            <input
              value={addQuery}
              onChange={(e) => setAddQuery(e.target.value)}
              placeholder="Search your library..."
              className="w-full rounded-lg bg-gray-800 px-3 py-1.5 text-sm text-gray-100 ring-1 ring-white/10 focus:outline-none focus:ring-amber-500"
            />
            {addQuery.trim() && (
              <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-lg bg-gray-800 py-1 ring-1 ring-white/10">
                {addableLibrary.map((g) => (
                  <button
                    key={g.id}
                    onClick={() => handleAdd(g.id)}
                    className="flex w-full items-center gap-2 truncate px-3 py-1.5 text-left text-sm text-gray-300 hover:bg-gray-700"
                  >
                    {g.title}
                  </button>
                ))}
                {addableLibrary.length === 0 && <p className="px-3 py-1.5 text-sm text-gray-500">No matches.</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
