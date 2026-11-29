# GameVault Status Sync (Playnite extension)

A small Playnite PowerShell script extension that copies your game
statuses from GameVault into Playnite's own **Completion Status** field,
so Playnite's library view matches what GameVault already knows.

**Direction is one-way: GameVault → Playnite, never the reverse.**
GameVault is the source of truth for status; this only ever writes
into Playnite, and only when you choose to run it.

Matching is by game title (case-insensitive, whitespace-trimmed). A
title that doesn't match anything in your Playnite library is skipped
and listed in the summary at the end, rather than guessed at.

⚠️ **Back up your Playnite library before the first run.** In Playnite:
Library menu → Back Up/Restore → Backup. This extension writes to your
live Playnite database via Playnite's own API, and while it only ever
touches the Completion Status field, backing up first costs a minute
and removes any risk.

⚠️ **Deprecation notice:** PowerShell script extensions like this one
are supported in the current stable Playnite release (10.x) but are
being removed in Playnite v11 in favor of .NET-based plugins. If
you've already updated to v11+, this extension won't load, and you'd
need a rewritten .NET plugin instead — the underlying API this script
uses (`Database.Games`, `Database.CompletionStatuses`,
`Game.CompletionStatusId`) is stable across both, only the packaging
changes.

⚠️ **Unverified:** this extension was written against Playnite's
documented script-extension API but has not been run against a real
Playnite installation in the environment this was built in. Test it on
a small library (or right after a backup) before trusting it with your
full collection.

## Install

1. In GameVault: **Settings → Playnite Sync → Export status for
   Playnite**. This writes a `playnite-status-export.json` file and
   shows you its full path — note it down, you'll pick this file
   during sync.
2. Copy the `GameVaultStatusSync` folder (the one containing
   `extension.yaml` and `main.psm1`) into Playnite's extensions
   folder:
   - Standard install: `%AppData%\Playnite\Extensions\`
   - Portable install: the `Extensions` folder next to `Playnite.exe`
3. Restart Playnite.
4. Open Playnite's main menu → **GameVault → Sync status from
   GameVault...**
5. In the file picker, select the `playnite-status-export.json` file
   GameVault exported in step 1.
6. A summary dialog reports how many games were matched, how many
   statuses were actually changed, and lists any GameVault titles that
   had no match in your Playnite library.

## Re-running

Every time you want Playnite's statuses refreshed, re-export from
GameVault (step 1) and re-run the sync from Playnite's menu (step 4).
Nothing runs automatically or on a schedule — this is the "real
one-time bulk-update tool" design, not a background sync.

## Status names

GameVault's statuses (`Played`, `Playing`, `Beat`, `100%`, `Endless`,
`Shelved`, `Dropped`, `Backlog`, `Unfinished`, `Unknown`) are written
into Playnite's Completion Status list as-is. If Playnite doesn't
already have a status with that exact name, this extension creates it
automatically the first time it's needed — you'll see these new
options appear in Playnite's own Completion Status filter after the
first sync. This is deliberate: GameVault's statuses draw finer
distinctions (e.g. `Beat` vs `100%` vs `Endless`) than Playnite's
defaults, and remapping them onto Playnite's smaller default set would
lose information.

## Troubleshooting

- **Menu item doesn't appear in Playnite:** confirm the folder is
  directly under `Extensions\` (i.e.
  `Extensions\GameVaultStatusSync\extension.yaml` exists) and that
  you're on a Playnite version that still supports script extensions
  (pre-v11).
- **A game I know is in both libraries shows up as unmatched:** the
  titles differ somehow (extra edition text, different punctuation,
  a rebrand like FIFA → EA Sports FC). Rename one side to match, or
  ignore it — the games you actually care about most will usually
  match on title alone.
