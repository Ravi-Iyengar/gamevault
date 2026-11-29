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
import { Game } from "../types/game";
import CoverArt from "../components/CoverArt";
import { useTheme } from "../theme/ThemeContext";

interface Props {
  onSelectGame: (game: Game) => void;
}

type Step = "where" | "device" | "era" | "pool";

/**
 * "Can't pick?" — a short wizard that narrows the library to what you
 * can actually play right now. Phase 1: where you are -> which device ->
 * which era, ending in the filtered candidate pool. The mood questions
 * and the three ranked picks plug into the "pool" step in the next phase.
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

  useEffect(() => {
    (async () => {
      try {
        const [c, g] = await Promise.all([getDevicePickerConfig(), loadPickerGames()]);
        setCfg(c);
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
  const poolSorted = useMemo(
    () => [...pool].sort((a, b) => b.desireToPlay - a.desireToPlay || (b.recommendationScore ?? 0) - (a.recommendationScore ?? 0)),
    [pool]
  );

  function restart() {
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
                    setStep("pool");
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
                setStep("pool");
              }}
            >
              <span className="block text-base font-medium text-white">Any era</span>
              <span className="text-xs text-gray-500">{deviceGames.length} games</span>
            </button>
          </div>
        </section>
      )}

      {step === "pool" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-white">{pool.length} candidates</h2>
          <p className="mt-1 text-sm text-gray-400">
            Mood questions and three ranked picks are the next step; for now this is the filtered pool, highest desire first.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
            {poolSorted.slice(0, 24).map((g) => (
              <button key={g.id} onClick={() => openGame(g)} className="text-left">
                <div className="aspect-[3/4] overflow-hidden rounded-lg bg-gray-800 ring-1 ring-white/10">
                  {g.coverArtUrl && (
                    <CoverArt gameId={g.id} url={g.coverArtUrl} alt={g.title} className="h-full w-full object-cover" />
                  )}
                </div>
                <p className="mt-1 truncate text-xs text-gray-300">{g.title}</p>
              </button>
            ))}
          </div>
          {pool.length === 0 && <p className="mt-4 text-sm text-gray-500">Nothing matches — try another era or device.</p>}
        </section>
      )}
    </div>
  );
}
