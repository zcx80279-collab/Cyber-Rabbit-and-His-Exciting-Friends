param(
    [ValidateRange(1, 1440)]
    [int]$IntervalMinutes = 5
)

$ErrorActionPreference = 'Stop'

$TaskName = 'CodexUsageAutoUpdater'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$VbsScript = Join-Path $ScriptDir 'run-silent.vbs'
$WScriptExe = Join-Path $env:SystemRoot 'System32\wscript.exe'

$Action = New-ScheduledTaskAction -Execute $WScriptExe -Argument "`"$VbsScript`"" -WorkingDirectory $ScriptDir
$Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes($IntervalMinutes) -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 2)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Auto-updates Codex usage limits every $IntervalMinutes minutes (silent background)" -Force | Out-Null

Write-Host "[CodexAutoUpdater] Scheduled task '$TaskName' registered ($IntervalMinutes-minute interval, silent mode)."
Write-Host "[CodexAutoUpdater] Running initial update immediately in silent mode..."

Start-Process -FilePath $WScriptExe -ArgumentList "`"$VbsScript`"" -WorkingDirectory $ScriptDir -WindowStyle Hidden

Write-Host "[CodexAutoUpdater] Initial update triggered."
