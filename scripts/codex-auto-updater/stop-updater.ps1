$ErrorActionPreference = 'Stop'

$TaskName = 'CodexUsageAutoUpdater'

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "[CodexAutoUpdater] Scheduled task '$TaskName' stopped and unregistered."
} else {
    Write-Host "[CodexAutoUpdater] Scheduled task '$TaskName' is not registered."
}
