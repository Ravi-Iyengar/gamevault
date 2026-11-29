import { useEffect, useMemo, useState } from "react";
import {
  DevicePickerConfig,
  DeviceDef,
  PickerGame,
  getDevicePickerConfig,
  loadPickerGames,
  devicesForLocation,
  filterByDevice,
  filterByEra,
  eraCounts,
} from "../services/DevicePickerService";
import {
  EnergyTable,
  EnergyChoice,
  NoveltyChoice,
  Pick,
  DEFAULT_ENERGY_TABLE,
  getEnergyTable,
  buildChips,
  rankPicks,
} from "../services/EnergyService";
import { loadEnergyOffsets, logShownPicks, recordFeedback, FeedbackKind } from "../services/PickFeedbackService";
import { Game } from "../types/game";
import CoverArt from "../components/CoverArt";
import { useTheme } from "../theme/ThemeContext";

interface Props {
  onSelectGame: (game: Game) => void;
}

type Step = "where" | "device" | "era" | "energy" | "genre" | "novelty" | "results";

/**
 * "Can't pick?" — a short wizard that narrows the library to what you
 * can actually play right now. Where you are -> which device ->
 * which era, then three mood questions (energy, genre/theme, new vs
 * familiar) ending in three ranked picks with a reroll.
 */
export default function CantPick({ onSelectGame }: Props) {
  const { theme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cfg, setCfg] = useState<DevicePickerConfig | null>(null);
  const [games, setGames] = useState<PickerGame[]>([]);

  const [step, setStep] = useState<Step>("where");
  const [location, setLocation] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceDef | null>(null);
  const [eraId, setEraId] = useState<string | null>(null);
  const [table, setTable] = useState<EnergyTable>(DEFAULT_ENERGY_TABLE);
  const [energy, setEnergy] = useState<EnergyChoice>("any");
  const [chips, setChips] = useState<string[]>([]);
  const [novelty, setNovelty] = useState<NoveltyChoice>("either");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [offsets, setOffsets] = useState<Map<string, number>>(new Map());
  const [logIds, setLogIds] = useState<Map<string, string>>(new Map());
  const [feedbackGiven, setFeedbackGiven] = useState<Record<string, FeedbackKind>>({});

  useEffect(() => {
    (async () => {
      try {
        const [c, g, t, o] = await Promise.all([getDevicePickerConfig(), loadPickerGames(), getEnergyTable(), loadEnergyOffsets()]);
        setCfg(c);
        setTable(t);
        setOffsets(o);
        setGames(g);
      } catch (e) {
        setError(String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const deviceGames = useMemo(() => (device ? filterByDevice(games, device) : []), [games, device]);
  const eras = useMemo(() => (cfg ? eraCounts(deviceGames, cfg) : []), [deviceGames, cfg]);
  const pool = useMemo(() => (cfg ? filterByEra(deviceGames, cfg, eraId) : []), [deviceGames, cfg, eraId]);

  const chipOptions = useMemo(() => buildChips(pool), [pool]);
  const handheld = location === "On the move";

  function runPicks(exclude: Set<string>, jitter: number, overrideNovelty?: NoveltyChoice) {
    const mood = { energy, chips, novelty: overrideNovelty ?? novelty };
    const ranked = rankPicks(pool, mood, table, { handheld, exclude, jitter, offsets });
    const top = ranked.slice(0, 3);
    setPicks(top);
    setFeedbackGiven({});
    setSeen(new Set([...exclude, ...top.map((p) => p.game.id)]));
    logShownPicks(top, mood, device?.id ?? null, eraId)
      .then(setLogIds)
      .catch(() => setLogIds(new Map())); // logging must never block the picks
  }

  async function giveFeedback(p: Pick, kind: FeedbackKind) {
    if (feedbackGiven[p.game.id]) return;
    setFeedbackGiven((f) => ({ ...f, [p.game.id]: kind }));
    try {
      const next = await recordFeedback(logIds.get(p.game.id), p.game.id, kind, offsets.get(p.game.id) ?? 0);
      setOffsets((m) => new Map(m).set(p.game.id, next));
    } catch {
      /* best-effort */
    }
  }

  function reroll() {
    // Once everything has been shown, start the cycle again.
    const exclude = seen.size >= pool.length ? new Set<string>() : seen;
    runPicks(exclude, 0.4);
  }

  function restart() {
    setEnergy("any");
    setChips([]);
    setNovelty("either");
    setPicks([]);
    setSeen(new Set());
    setStep("where");
    setLocation(null);
    setDevice(null);
    setEraId(null);
  }

  function openGame(g: PickerGame) {
    onSelectGame({
      id: g.id,
      title: g.title,
      coverArtUrl: g.coverArtUrl ?? undefined,
      releaseYear: g.releaseYear ?? undefined,
    });
  }

  if (loading) return <p className="text-gray-400">Loading...</p>;
  if (error || !cfg) return <p className="text-red-400">Failed to load: {error}</p>;

  const optionStyle = { borderColor: theme.panelBorder };
  const optionClass =
    "rounded-xl bg-gray-800/60 px-5 py-4 text-left ring-1 ring-white/10 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div>
      <h1 className="text-2xl font-bold text-white">Can't pick?</h1>
      <p className="mt-2 max-w-2xl text-sm text-gray-400">
        Answer a couple of quick questions and this narrows your library down to what you can play right now.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-gray-400">
        {location && <span className="rounded-full bg-gray-800 px-3 py-1 ring-1 ring-white/10">{location}</span>}
        {device && <span className="rounded-full bg-gray-800 px-3 py-1 ring-1 ring-white/10">{device.label}</span>}
        {eraId && (
          <span className="rounded-full bg-gray-800 px-3 py-1 ring-1 ring-white/10">
            {eras.find((e) => e.id === eraId)?.label ?? eraId}
          </span>
        )}
        {step !== "where" && (
          <button onClick={restart} className="underline hover:text-white">
            Start over
          </button>
        )}
      </div>

      {step === "where" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">Where are you?</h2>
          <div className="mt-3 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
            {cfg.locations.map((loc) => (
              <button
                key={loc}
                className={optionClass}
                style={optionStyle}
                onClick={() => {
                  setLocation(loc);
                  setStep("device");
                }}
              >
                <span className="text-base font-medium text-white">{loc}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === "device" && location && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">What are you playing on?</h2>
          <div className="mt-3 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
            {devicesForLocation(cfg, location).map((d) => {
              const count = filterByDevice(games, d).length;
              return (
                <button
                  key={d.id}
                  disabled={count === 0}
                  className={optionClass}
                  style={optionStyle}
                  onClick={() => {
                    setDevice(d);
                    setStep("era");
                  }}
                >
                  <span className="block text-base font-medium text-white">{d.label}</span>
                  <span className="text-xs text-gray-400">{count} games ready</span>
                </button>
              );
            })}
            {devicesForLocation(cfg, location).length === 0 && (
              <p className="text-sm text-gray-500">No devices are set up for this spot yet.</p>
            )}
          </div>
        </section>
      )}

      {step === "era" && device && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">What era?</h2>
          <div className="mt-3 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
            {eras
              .filter((e) => e.count > 0)
              .map((e) => (
                <button
                  key={e.id}
                  className={optionClass}
                  style={optionStyle}
                  onClick={() => {
                    setEraId(e.id);
                    setStep("energy");
                  }}
                >
                  <span className="block text-base font-medium text-white">{e.label}</span>
                  <span className="block text-xs text-gray-400">{e.hint}</span>
                  <span className="text-xs text-gray-500">{e.count} games</span>
                </button>
              ))}
            <button
              className={optionClass}
              style={optionStyle}
              onClick={() => {
                setEraId(null);
                setStep("energy");
              }}
            >
              <span className="block text-base font-medium text-white">Any era</span>
              <span className="text-xs text-gray-500">{deviceGames.length} games</span>
            </button>
          </div>
        </section>
      )}

      {step === "energy" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">What's your energy like?</h2>
          <div className="mt-3 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-4">
            {(
              [
                ["low", "Wind down", "Calm, low pressure"],
                ["medium", "Steady", "Engaged, not frantic"],
                ["high", "Fired up", "Fast, intense"],
                ["any", "Surprise me", "Skip this one"],
              ] as [EnergyChoice, string, string][]
            ).map(([key, label, hint]) => (
              <button
                key={key}
                className={optionClass}
                style={optionStyle}
                onClick={() => {
                  setEnergy(key);
                  setStep("genre");
                }}
              >
                <span className="block text-base font-medium text-white">{label}</span>
                <span className="text-xs text-gray-400">{hint}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === "genre" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">Any genre or theme in mind?</h2>
          <p className="mt-1 text-sm text-gray-400">Pick as many as you like, or skip.</p>
          <div className="mt-3 flex max-w-3xl flex-wrap gap-2">
            {chipOptions.map((c) => {
              const on = chips.includes(c.name);
              return (
                <button
                  key={c.name}
                  onClick={() => setChips(on ? chips.filter((x) => x !== c.name) : [...chips, c.name])}
                  className="rounded-full px-3 py-1.5 text-sm ring-1 ring-white/10 transition hover:bg-white/10"
                  style={on ? { backgroundColor: theme.accent, color: "#0b0f19" } : { color: "#d1d5db" }}
                >
                  {c.name} <span className="opacity-60">{c.count}</span>
                </button>
              );
            })}
          </div>
          <button onClick={() => setStep("novelty")} className="mt-4 rounded-lg bg-gray-800 px-4 py-2 text-sm text-white ring-1 ring-white/10 hover:bg-white/10">
            {chips.length ? "Next" : "Skip"}
          </button>
        </section>
      )}

      {step === "novelty" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">Something new or familiar?</h2>
          <div className="mt-3 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                ["new", "New", "Unplayed backlog"],
                ["familiar", "Familiar", "Playing, comfort, played before"],
                ["either", "Either", "No preference"],
              ] as [NoveltyChoice, string, string][]
            ).map(([key, label, hint]) => (
              <button
                key={key}
                className={optionClass}
                style={optionStyle}
                onClick={() => {
                  setNovelty(key);
                  runPicks(new Set(), 0, key);
                  setStep("results");
                }}
              >
                <span className="block text-base font-medium text-white">{label}</span>
                <span className="text-xs text-gray-400">{hint}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === "results" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">Your picks</h2>
          {picks.length === 0 ? (
            <p className="mt-2 text-sm text-gray-500">Nothing matches — start over and try another device or era.</p>
          ) : (
            <div className="mt-4 grid max-w-4xl grid-cols-1 gap-4 sm:grid-cols-3">
              {picks.map((p, i) => (
                <div key={p.game.id} className="rounded-xl bg-gray-800/60 p-3 ring-1 ring-white/10">
                  <button onClick={() => openGame(p.game)} className="block w-full text-left transition hover:opacity-90">
                    <div className="aspect-[3/4] overflow-hidden rounded-lg bg-gray-900">
                      {p.game.coverArtUrl && (
                        <CoverArt gameId={p.game.id} url={p.game.coverArtUrl} alt={p.game.title} className="h-full w-full object-cover" />
                      )}
                    </div>
                    <p className="mt-2 text-xs" style={{ color: theme.accent }}>#{i + 1}</p>
                    <p className="text-sm font-semibold text-white">{p.game.title}</p>
                    <p className="mt-1 text-xs text-gray-400">{p.why.length ? p.why.join(" · ") : "solid all-round match"}</p>
                  </button>
                  {feedbackGiven[p.game.id] ? (
                    <p className="mt-2 text-xs text-gray-500">
                      {feedbackGiven[p.game.id] === "picked" ? "Have fun!" : "Noted — I'll adjust this one next time."}
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(
                        [
                          ["too_chill", "Too chill"],
                          ["too_intense", "Too intense"],
                          ["picked", "Playing this"],
                        ] as [FeedbackKind, string][]
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          onClick={() => giveFeedback(p, k)}
                          className="rounded-full bg-gray-900 px-2.5 py-1 text-xs text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="mt-5 flex gap-3">
            <button onClick={reroll} disabled={pool.length === 0} className="rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40" style={{ backgroundColor: theme.accent, color: "#0b0f19" }}>
              Reroll
            </button>
            <button onClick={restart} className="rounded-lg bg-gray-800 px-4 py-2 text-sm text-white ring-1 ring-white/10 hover:bg-white/10">
              Start over
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
