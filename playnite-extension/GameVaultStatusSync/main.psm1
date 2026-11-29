# GameVault Status Sync — Playnite PowerShell script extension
#
# One-way sync: reads the JSON file GameVault exports (Settings ->
# "Playnite Sync" -> "Export status for Playnite" in the GameVault app)
# and writes each matched game's status into Playnite's own Completion
# Status field. Never reads from Playnite back into GameVault.
#
# UNVERIFIED: written against Playnite's documented script-extension API
# (PlayniteAPI.Database.Games, PlayniteAPI.Database.CompletionStatuses,
# Game.CompletionStatusId, Dialogs.SelectFile, Dialogs.ShowMessage) but
# never run against a live Playnite installation in this environment.
# Back up your Playnite library (Playnite -> Library -> Back Up/Restore)
# before running this for the first time.
#
# Caveat: PowerShell script extensions like this one are supported in the
# current stable Playnite release (10.x) but are being removed in
# Playnite v11 in favor of .NET plugins. If you're on v11+, this
# extension will not load at all — GameVault's own export step still
# works, but you'd need a .NET-based Playnite extension instead.

function GetMainMenuItems {
    param($getMainMenuItemsArgs)

    $menuItem1 = New-Object Playnite.SDK.Plugins.ScriptMainMenuItem
    $menuItem1.Description = "Sync status from GameVault..."
    $menuItem1.FunctionName = "Invoke-GameVaultStatusSync"
    $menuItem1.MenuSection = "@GameVault"

    return $menuItem1
}

# GameVault's deriveStatus() label set (see src/types/game.ts). Playnite
# ships with its own default Completion Status set (Plan to Play, Playing,
# Played, On Hold, Abandoned, Completed) — this map does NOT reuse those,
# because GameVault's statuses carry more distinctions (e.g. Beat vs 100%
# vs Endless) than Playnite's defaults do. Any status name from this list
# that doesn't already exist in Playnite is created automatically, so the
# first run will add new options to Playnite's Completion Status list —
# that's expected, not an error.
$script:GameVaultStatusNames = @(
    "Played", "Playing", "Beat", "100%", "Endless",
    "Shelved", "Dropped", "Backlog", "Unfinished", "Unknown"
)

function Get-OrCreateCompletionStatus {
    param(
        [string]$StatusName
    )

    $existing = $PlayniteAPI.Database.CompletionStatuses | Where-Object { $_.Name -eq $StatusName } | Select-Object -First 1
    if ($existing) {
        return $existing
    }

    $newStatus = New-Object Playnite.SDK.Models.CompletionStatus
    $newStatus.Name = $StatusName
    $PlayniteAPI.Database.CompletionStatuses.Add($newStatus)
    return $newStatus
}

function Normalize-Title {
    param([string]$Title)
    return $Title.Trim().ToLowerInvariant()
}

function Invoke-GameVaultStatusSync {
    param($scriptMainMenuItemActionArgs)

    $exportPath = $PlayniteAPI.Dialogs.SelectFile("GameVault export|*.json")
    if ([string]::IsNullOrWhiteSpace($exportPath)) {
        # User cancelled the file picker — nothing to do.
        return
    }

    if (-not (Test-Path -Path $exportPath)) {
        $PlayniteAPI.Dialogs.ShowMessage("Couldn't find that file: $exportPath", "GameVault Status Sync")
        return
    }

    try {
        $raw = Get-Content -Path $exportPath -Raw -Encoding UTF8
        $payload = $raw | ConvertFrom-Json
    } catch {
        $PlayniteAPI.Dialogs.ShowMessage("Couldn't read/parse that file as GameVault's export JSON:`n$($_.Exception.Message)", "GameVault Status Sync")
        return
    }

    if (-not $payload.games) {
        $PlayniteAPI.Dialogs.ShowMessage("That file doesn't look like a GameVault status export (no 'games' list found).", "GameVault Status Sync")
        return
    }

    # Index GameVault's export by normalized title for O(1) lookup while
    # walking Playnite's library once, rather than re-scanning the export
    # list per Playnite game.
    $byTitle = @{}
    foreach ($entry in $payload.games) {
        $key = Normalize-Title -Title $entry.title
        if (-not $byTitle.ContainsKey($key)) {
            $byTitle[$key] = $entry
        }
    }

    # Pre-resolve (or create) a CompletionStatus for every status name
    # GameVault might send, once, rather than re-querying per game.
    $statusCache = @{}
    foreach ($name in $script:GameVaultStatusNames) {
        $statusCache[$name] = Get-OrCreateCompletionStatus -StatusName $name
    }

    $matched = 0
    $updated = 0
    $matchedKeys = New-Object System.Collections.Generic.HashSet[string]

    foreach ($game in $PlayniteAPI.Database.Games) {
        $key = Normalize-Title -Title $game.Name
        if (-not $byTitle.ContainsKey($key)) {
            continue
        }

        $matched++
        [void]$matchedKeys.Add($key)
        $entry = $byTitle[$key]
        $status = $statusCache[$entry.status]
        if (-not $status) {
            # A status name the map above doesn't know about — resolve
            # (or create) it on the fly rather than skipping the game.
            $status = Get-OrCreateCompletionStatus -StatusName $entry.status
            $statusCache[$entry.status] = $status
        }

        if ($game.CompletionStatusId -ne $status.Id) {
            $game.CompletionStatusId = $status.Id
            $PlayniteAPI.Database.Games.Update($game)
            $updated++
        }
    }

    # A single pass over GameVault's own list (not Playnite's, and not
    # re-scanned per entry) finds anything that never got matched above.
    $unmatched = New-Object System.Collections.Generic.List[string]
    foreach ($entry in $payload.games) {
        $key = Normalize-Title -Title $entry.title
        if (-not $matchedKeys.Contains($key)) {
            $unmatched.Add($entry.title)
        }
    }

    $summary = "Matched $matched game(s) in your Playnite library, updated $updated status(es)."
    if ($unmatched.Count -gt 0) {
        $preview = ($unmatched | Select-Object -First 15) -join "`n"
        $more = if ($unmatched.Count -gt 15) { "`n...and $($unmatched.Count - 15) more." } else { "" }
        $summary += "`n`n$($unmatched.Count) title(s) from GameVault had no match in Playnite (different spelling, or not added to Playnite yet):`n$preview$more"
    }

    $PlayniteAPI.Dialogs.ShowMessage($summary, "GameVault Status Sync")
}
