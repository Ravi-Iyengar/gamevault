import { invoke } from "@tauri-apps/api/core";
import { getGames } from "./GameService";
import { deriveStatus } from "../types/game";

/**
 * Exports GameVault's play status for every owned game as a plain JSON
 * file, to be picked up by a companion Playnite PowerShell extension
 * (see /playnite-extension in the project root) that writes those
 * statuses into Playnite's own CompletionStatus field — so you can keep
 * using Playnite as your launcher while GameVault stays the source of
 * truth for status, without clicking through every game by hand.
 *
 * Direction is deliberately one-way (GameVault -> Playnite, never the
 * reverse) per the design conversation: GameVault already has richer,
 * more carefully-derived status data (see deriveStatus in types/game.ts)
 * than Playnite's own tracking, so it's the source, not the destination.
 *
 * Wishlist games are excluded — Playnite is a launcher for games you
 * actually have, so a wishlist entry (not owned yet) has nothing to
 * match there. Matching itself happens on the Playnite side, by title
 * (see main.psm1) — GameVault doesn't have a reliable cross-reference to
 * Playnite's own internal game ids, so this only ever exports what it
 * has: title + status.
 *
 * UNVERIFIED end-to-end, same caveat as this project's other Rust-backed
 * filesystem features: written against Tauri's documented invoke pattern
 * and the new write_text_file/get_app_export_dir commands (see
 * src-tauri/src/lib.rs), but not run against a live app in this
 * environment.
 */

export interface PlayniteExportEntry {
  title: string;
  status: string;
}

export interface PlayniteExportResult {
  path: string;
  entries: PlayniteExportEntry[];
}

export async function buildPlayniteExport(): Promise<PlayniteExportEntry[]> {
  const games = await getGames();
  return games
    .filter((g) => !g.isWishlist)
    .map((g) => ({
      title: g.title,
      status: deriveStatus(g),
    }));
}

export async function exportPlayniteStatusFile(): Promise<PlayniteExportResult> {
  const entries = await buildPlayniteExport();
  const exportDir = await invoke<string>("get_app_export_dir");
  // Forward slash works fine as a path separator on Windows too (both
  // Rust's std::fs and Windows itself accept it) — avoids needing to
  // know the platform's separator convention just to join one path
  // segment here.
  const path = `${exportDir}/playnite-status-export.json`;
  const payload = {
    generatedAt: new Date().toISOString(),
    source: "GameVault",
    games: entries,
  };
  await invoke("write_text_file", { path, content: JSON.stringify(payload, null, 2) });
  return { path, entries };
}
