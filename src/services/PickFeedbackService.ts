import { getDatabase, selectQuery } from "../database/database";
import type { Pick, Mood } from "./EnergyService";

/**
 * Feedback loop for "Can't pick?". Every pick shown is logged (PickLog);
 * a one-tap "too intense" / "too chill" nudges that game's learned energy
 * offset (EnergyOffsets) so the next ranking reflects it, and the log
 * doubles as labeled mood data for later model training.
 */

export type FeedbackKind = "too_intense" | "too_chill" | "picked";

const STEP = 0.4;
const MAX_OFFSET = 1;

export async function loadEnergyOffsets(): Promise<Map<string, number>> {
  const rows = await selectQuery<{ GameId: string; EnergyOffset: number }>(`SELECT GameId, EnergyOffset FROM EnergyOffsets`);
  return new Map(rows.map((r) => [r.GameId, r.EnergyOffset]));
}

function newId(): string {
  return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Logs the picks currently on screen; returns gameId -> PickLog id so
 * feedback can be attached to the right row. */
export async function logShownPicks(
  picks: Pick[],
  mood: Mood,
  deviceId: string | null,
  eraId: string | null
): Promise<Map<string, string>> {
  const db = await getDatabase();
  const ids = new Map<string, string>();
  const now = new Date().toISOString();
  for (const p of picks) {
    const id = newId();
    ids.set(p.game.id, id);
    await db.execute(
      `INSERT INTO PickLog (Id, GameId, ShownAt, DeviceId, EraId, MoodEnergy, MoodChips, MoodNovelty, EnergyEstimate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, p.game.id, now, deviceId, eraId, mood.energy, JSON.stringify(mood.chips), mood.novelty, p.energy]
    );
  }
  return ids;
}

/** Records feedback on a logged pick. Returns the game's new offset
 * (unchanged for "picked"). */
export async function recordFeedback(
  logId: string | undefined,
  gameId: string,
  kind: FeedbackKind,
  currentOffset: number
): Promise<number> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  if (logId) {
    await db.execute(`UPDATE PickLog SET Feedback = ?, FeedbackAt = ? WHERE Id = ?`, [kind, now, logId]);
  }
  if (kind === "picked") return currentOffset;
  const delta = kind === "too_intense" ? STEP : -STEP;
  const next = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, currentOffset + delta));
  await db.execute(
    `INSERT INTO EnergyOffsets (GameId, EnergyOffset, UpdatedAt) VALUES (?, ?, ?)
     ON CONFLICT(GameId) DO UPDATE SET EnergyOffset = excluded.EnergyOffset, UpdatedAt = excluded.UpdatedAt`,
    [gameId, next, now]
  );
  return next;
}

export async function resetEnergyOffsets(): Promise<void> {
  const db = await getDatabase();
  await db.execute(`DELETE FROM EnergyOffsets`);
}

export async function countEnergyOffsets(): Promise<number> {
  const r = await selectQuery<{ N: number }>(`SELECT COUNT(*) AS N FROM EnergyOffsets`);
  return r[0]?.N ?? 0;
}
