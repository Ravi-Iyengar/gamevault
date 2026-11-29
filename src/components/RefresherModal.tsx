import { RefresherItem } from "../services/RefresherService";

interface Props {
  items: RefresherItem[];
  onGoToSettings: () => void;
  onClose: () => void;
}

/**
 * The biweekly "Refresher" popup (see RefresherService.ts for the
 * scheduling and the scope note on what "pre-filled file picker" ended
 * up meaning in practice). Deliberately one screen listing every item
 * rather than a strict one-at-a-time wizard — everything here is
 * independent (fixing your Steam path has nothing to do with
 * re-importing your library), so stepping through them one at a time
 * would just be more clicks for the same information already visible at
 * a glance here.
 */
export default function RefresherModal({ items, onGoToSettings, onClose }: Props) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-gray-900 p-6 ring-1 ring-white/10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">Refresher</h2>
            <p className="mt-1 text-sm text-gray-400">
              A quick every-two-weeks check-in on everything GameVault depends on you keeping
              current.
            </p>
          </div>
          <button onClick={onClose} className="flex-shrink-0 text-gray-500 hover:text-gray-300" title="Dismiss for now">
            ✕
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-3">
          {items.map((item, i) => (
            <div key={item.key} className="rounded-xl bg-gray-800/60 p-3 ring-1 ring-white/5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-200">
                    {i + 1}. {item.label}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{item.description}</p>
                  {item.status && <p className="mt-1 text-xs text-amber-400">{item.status}</p>}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-gray-400 hover:bg-gray-800 hover:text-gray-200"
          >
            Skip for now
          </button>
          <button
            onClick={onGoToSettings}
            className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-gray-950 hover:bg-amber-400"
          >
            Open Settings
          </button>
        </div>
      </div>
    </div>
  );
}
