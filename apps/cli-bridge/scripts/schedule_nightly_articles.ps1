<#
  Registers or removes the daily local Brand Studio + NERDIT article writer task in Windows Task Scheduler.
  Usage:
    powershell -ExecutionPolicy Bypass -File .\schedule_nightly_articles.ps1 -Time 09:30
    powershell -ExecutionPolicy Bypass -File .\schedule_nightly_articles.ps1 -Remove
#>
param(
  [string]$Time = '09:30',
  [string]$Brand = 'nerdit',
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
$command = "Set-Location '$appRoot'; npm run nightly-articles -- --brand $Brand"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -Command `"$command`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Output "registered: $taskName, daily at $Time (brand=$Brand), root=$appRoot"
