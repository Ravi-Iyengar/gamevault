import { useEffect, useState } from "react";
import {
  DevicePickerConfig,
  DEFAULT_DEVICE_PICKER_CONFIG,
  getDevicePickerConfig,
  saveDevicePickerConfig,
} from "../services/DevicePickerService";
import { EnergyTable, DEFAULT_ENERGY_TABLE, getEnergyTable, saveEnergyTable } from "../services/EnergyService";
import { countEnergyOffsets, resetEnergyOffsets } from "../services/PickFeedbackService";

const inputClass =
  "w-full rounded-lg bg-gray-900 px-3 py-2 text-sm text-gray-100 ring-1 ring-white/10 focus:outline-none focus:ring-amber-500";
const btnClass = "rounded-lg bg-gray-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-600";

const toList = (s: string): string[] =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const fromList = (a: string[]) => a.join(", ");

/**
 * Settings editors for the "Can't pick?" page: the energy keyword table,
 * the device -> platform map, the era year cut-offs, and a reset for the
 * learned per-game energy corrections. Lists are comma-separated text;
 * platform names must match Platforms.Name (case-insensitive).
 */
export default function CantPickSettings() {
  const [cfg, setCfg] = useState<DevicePickerConfig>(DEFAULT_DEVICE_PICKER_CONFIG);
  const [table, setTable] = useState<EnergyTable>(DEFAULT_ENERGY_TABLE);
  const [offsetCount, setOffsetCount] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setCfg(await getDevicePickerConfig());
      setTable(await getEnergyTable());
      setOffsetCount(await countEnergyOffsets().catch(() => 0));
    })();
  }, []);

  function flash(m: string) {
    setMsg(m);
    setTimeout(() => setMsg(null), 2500);
  }

  const setDevice = (i: number, patch: Partial<DevicePickerConfig["devices"][number]>) =>
    setCfg((c) => ({ ...c, devices: c.devices.map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  const setEra = (i: number, patch: Partial<DevicePickerConfig["eras"][number]>) =>
    setCfg((c) => ({ ...c, eras: c.eras.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  const yearVal = (s: string): number | null => {
    const n = parseInt(s, 10);
    return Number.isFinite(n) ? n : null;
  };

  return (
    <section className="mt-6 rounded-xl bg-gray-800/60 p-6 ring-1 ring-white/5">
      <h2 className="text-lg font-semibold text-gray-100">Can't pick? — Energy, Devices &amp; Eras</h2>
      <p className="mt-2 text-sm text-gray-400">
        Lists are comma-separated. Platform names should match the names shown on the Hardware page.
      </p>

      <h3 className="mt-5 text-sm font-semibold text-gray-200">Energy keywords</h3>
      <p className="text-xs text-gray-500">
        A game's genres and themes are matched against these (partial matches count). Co-op/party modes bump a game up a little.
      </p>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        {(["low", "medium", "high", "bumpModes"] as const).map((k) => (
          <div key={k}>
            <label className="text-xs font-medium text-gray-400">
              {k === "low" ? "Wind down" : k === "medium" ? "Steady" : k === "high" ? "Fired up" : "Livelier game modes"}
            </label>
            <textarea
              className={inputClass}
              rows={3}
              value={fromList(table[k])}
              onChange={(e) => setTable({ ...table, [k]: toList(e.target.value) })}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <button
          className={btnClass}
          onClick={async () => {
            await saveEnergyTable(table);
            flash("Energy table saved");
          }}
        >
          Save energy table
        </button>
        <button className={btnClass} onClick={() => setTable(DEFAULT_ENERGY_TABLE)}>
          Reset to defaults
        </button>
      </div>

      <h3 className="mt-6 text-sm font-semibold text-gray-200">Devices</h3>
      <div className="mt-2 flex flex-col gap-4">
        {cfg.devices.map((d, i) => (
          <div key={d.id} className="rounded-lg bg-gray-900/50 p-3 ring-1 ring-white/5">
            <p className="text-sm font-medium text-white">{d.label}</p>
            <label className="mt-2 block text-xs text-gray-400">Used when you're… (must match the Where step options)</label>
            <input className={inputClass} value={fromList(d.locations)} onChange={(e) => setDevice(i, { locations: toList(e.target.value) })} />
            <label className="mt-2 block text-xs text-gray-400">Platforms a game can be owned on for this device</label>
            <textarea className={inputClass} rows={2} value={fromList(d.ownedPlatforms)} onChange={(e) => setDevice(i, { ownedPlatforms: toList(e.target.value) })} />
            <label className="mt-2 block text-xs text-gray-400">Fallback systems (only for games with no owned platform set)</label>
            <textarea className={inputClass} rows={2} value={fromList(d.fallbackSystems)} onChange={(e) => setDevice(i, { fallbackSystems: toList(e.target.value) })} />
          </div>
        ))}
      </div>

      <h3 className="mt-6 text-sm font-semibold text-gray-200">Era cut-offs (release year, inclusive; blank = open-ended)</h3>
      <div className="mt-2 flex flex-col gap-2">
        {cfg.eras.map((e, i) => (
          <div key={e.id} className="flex items-center gap-3">
            <span className="w-24 text-sm text-gray-300">{e.label}</span>
            <input className={inputClass + " max-w-[7rem]"} placeholder="from" value={e.minYear ?? ""} onChange={(ev) => setEra(i, { minYear: yearVal(ev.target.value) })} />
            <span className="text-gray-500">–</span>
            <input className={inputClass + " max-w-[7rem]"} placeholder="to" value={e.maxYear ?? ""} onChange={(ev) => setEra(i, { maxYear: yearVal(ev.target.value) })} />
          </div>
        ))}
      </div>
      <label className="mt-3 block text-xs text-gray-400">Platforms that count as Arcade regardless of year</label>
      <input className={inputClass} value={fromList(cfg.arcadePlatforms)} onChange={(e) => setCfg({ ...cfg, arcadePlatforms: toList(e.target.value) })} />

      <div className="mt-3 flex gap-2">
        <button
          className={btnClass}
          onClick={async () => {
            await saveDevicePickerConfig(cfg);
            flash("Devices & eras saved");
          }}
        >
          Save devices &amp; eras
        </button>
        <button className={btnClass} onClick={() => setCfg(DEFAULT_DEVICE_PICKER_CONFIG)}>
          Reset to defaults
        </button>
      </div>

      <h3 className="mt-6 text-sm font-semibold text-gray-200">Learned feedback</h3>
      <p className="text-xs text-gray-500">
        "Too chill" / "Too intense" taps adjust individual games ({offsetCount} adjusted so far). Resetting clears the adjustments but keeps the pick log.
      </p>
      <button
        className={btnClass + " mt-2"}
        onClick={async () => {
          await resetEnergyOffsets();
          setOffsetCount(0);
          flash("Learned adjustments cleared");
        }}
      >
        Reset learned adjustments
      </button>

      {msg && <p className="mt-3 text-sm text-emerald-400">{msg}</p>}
    </section>
  );
}
