<#
  Registers or removes the daily local Brand Studio + NERDIT article writer task in Windows Task Scheduler.
  By default it writes today's article for every brand with the daily article on (--all-enabled) and saves each
  to Brand Studio for approval. Needs the PC writer token: Brand Studio, Settings, "Connect PC daily writer".
  Usage:
    powershell -ExecutionPolicy Bypass -File .\schedule_nightly_articles.ps1 -Time 09:30
    powershell -ExecutionPolicy Bypass -File .\schedule_nightly_articles.ps1 -Brand nerdit   (one brand, files only)
    powershell -ExecutionPolicy Bypass -File .\schedule_nightly_articles.ps1 -Remove
#>
param(
  [string]$Time = '09:30',
  [string]$Brand = '',
  [switch]$Remove
)

$taskName = 'BrandStudio daily article writer'

if ($Remove) {
  if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output "removed: $taskName"
  } else {
    Write-Output "not registered: $taskName"
  }
  return
}

$appRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$mode = if ($Brand) { "--brand $Brand" } else { '--all-enabled' }
$command = "Set-Location '$appRoot'; npm run nightly-articles -- $mode"
# conhost --headless: no console window flashes on the owner's screen.
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -Command `"$command`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
# StartWhenAvailable: a PC that was off at $Time runs the writer when it is next on.
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Output "registered: $taskName, daily at $Time ($mode), root=$appRoot"
