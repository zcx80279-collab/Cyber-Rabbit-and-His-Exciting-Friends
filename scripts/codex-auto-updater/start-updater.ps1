param(
    [ValidateRange(1, 1440)]
    [int]$IntervalMinutes = 5
)

$ErrorActionPreference = 'Stop'

$TaskName = 'CodexUsageAutoUpdater'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$NodeScript = Join-Path $ScriptDir 'update-codex-usage.mjs'
$NodeExe = (Get-Command node).Source

$Action = New-ScheduledTaskAction -Execute $NodeExe -Argument "`"$NodeScript`"" -WorkingDirectory $ScriptDir
$Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes($IntervalMinutes) -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 2)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Auto-updates Codex usage limits every $IntervalMinutes minutes" -Force | Out-Null

Write-Host "[CodexAutoUpdater] Scheduled task '$TaskName' registered ($IntervalMinutes-minute interval)."
Write-Host "[CodexAutoUpdater] Running initial update immediately..."

& $NodeExe $NodeScript
if ($LASTEXITCODE -ne 0) {
    Write-Warning "[CodexAutoUpdater] Initial update exited with code $LASTEXITCODE. Check updater.log."
    exit $LASTEXITCODE
}

Write-Host "[CodexAutoUpdater] Initial update completed successfully."
