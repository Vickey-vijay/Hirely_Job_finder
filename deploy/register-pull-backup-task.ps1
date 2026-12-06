# Registers a daily Windows Task Scheduler job that copies the encrypted off-site backups from the server to this PC
# by running deploy/pull-backup.sh in Git Bash.
#
# Run once in PowerShell (no administrator rights needed):
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy\register-pull-backup-task.ps1 -Server root@203.0.113.10
#
# Optional:
#   -Time 07:30                  daily start time (default 07:30, this PC's local time)
#   -KeyPath $HOME\.ssh\ramesh_server2   SSH private key (default shown; must have NO passphrase, or use ssh-agent)
#   -DestPath $HOME\Hirely-backups       where the copies go (keep it outside OneDrive)
#   -BashPath "C:\Program Files\Git\bin\bash.exe"   Git Bash (auto-detected if omitted)
#   -Unregister                          remove the task
#
# The task runs only while you are logged in (no stored password). A run that was missed (PC off) starts when you
# next log in. Output goes to <DestPath>\pull.log. Re-running this script replaces the task (idempotent).
param(
  [string]$Server,
  [string]$Time = "07:30",
  [string]$KeyPath = (Join-Path $env:USERPROFILE ".ssh\ramesh_server2"),
  [string]$DestPath = (Join-Path $env:USERPROFILE "Hirely-backups"),
  [string]$BashPath = "",
  [switch]$Unregister
)

$ErrorActionPreference = "Stop"
$TaskName = "Hirely pull-backup"

if ($Unregister) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Output "Removed task '$TaskName'."
  } else {
    Write-Output "Task '$TaskName' does not exist. Nothing to remove."
  }
  exit 0
}

if ([string]::IsNullOrWhiteSpace($Server) -or $Server -notmatch '^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$') {
  Write-Error "Give -Server as user@host, for example root@203.0.113.10"
}

# Find Git Bash (not the WSL bash in System32, which cannot read Windows key files the same way)
if ([string]::IsNullOrWhiteSpace($BashPath)) {
  $candidates = @(
    (Join-Path $env:ProgramFiles "Git\bin\bash.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Git\bin\bash.exe"),
    (Join-Path $env:LOCALAPPDATA "Programs\Git\bin\bash.exe")
  )
  $BashPath = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $BashPath -or -not (Test-Path $BashPath)) {
  Write-Error "Git Bash not found. Install Git for Windows or pass -BashPath."
}
if (-not (Test-Path $KeyPath)) {
  Write-Error "SSH key not found: $KeyPath"
}

# Convert Windows paths to the form Git Bash understands: C:\x\y -> /c/x/y
function ConvertTo-BashPath([string]$p) {
  $full = (Resolve-Path -LiteralPath $p -ErrorAction SilentlyContinue)
  if ($full) { $p = $full.Path } else { $p = [System.IO.Path]::GetFullPath($p) }
  $drive = $p.Substring(0, 1).ToLower()
  return "/" + $drive + ($p.Substring(2) -replace '\\', '/')
}

$repoDeploy = Split-Path -Parent $MyInvocation.MyCommand.Path
$pullScript = Join-Path $repoDeploy "pull-backup.sh"
if (-not (Test-Path $pullScript)) { Write-Error "Missing $pullScript" }

New-Item -ItemType Directory -Force -Path $DestPath | Out-Null
$logBash = ConvertTo-BashPath (Join-Path $DestPath "pull.log")
$scriptBash = ConvertTo-BashPath $pullScript
$keyBash = ConvertTo-BashPath $KeyPath
$destBash = ConvertTo-BashPath $DestPath

# The command runs in Git Bash: values are passed as environment variables, output is appended to the log
$bashCommand = "export SERVER='$Server' SSH_KEY='$keyBash' DEST='$destBash'; bash '$scriptBash' >> '$logBash' 2>&1"
$action = New-ScheduledTaskAction -Execute $BashPath -Argument ("-lc `"" + $bashCommand + "`"")

$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null

Write-Output "Registered '$TaskName' daily at $Time."
Write-Output "  server:  $Server"
Write-Output "  key:     $KeyPath"
Write-Output "  copies:  $DestPath"
Write-Output "  log:     $(Join-Path $DestPath 'pull.log')"
Write-Output "Test it now:  Start-ScheduledTask -TaskName '$TaskName'   then read the log file above."
Write-Output "Remove it:    powershell -NoProfile -File deploy\register-pull-backup-task.ps1 -Unregister"
