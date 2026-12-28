# Carry the phone app's data over from a copy installed under another name. Both must be installed, as debug builds.
#   .\tools\move-phone-data.ps1 -From <old package id> [-Serial <device>]
# Android ties data and permissions to the id, so an update cannot do this. Permissions have to be allowed again.
[CmdletBinding()]
param([Parameter(Mandatory)][ValidatePattern('^[a-zA-Z][\w.]+$')][string]$From, [string]$Serial, [string]$Adb)
$ErrorActionPreference = 'Stop'
$to = [regex]::Match((Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\mobile_android\app\build.gradle.kts') -Raw), 'applicationId = "([\w.]+)"').Groups[1].Value
if (-not $Adb) { $Adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe' }
$device = @(); if ($Serial) { $device = @('-s', $Serial) }
function Invoke-Phone([string]$command) { $out = & $Adb @device shell $command; if ($LASTEXITCODE) { throw "The phone refused: $command`n$out" }; $out }

# Uninstalling an app deletes its data, and `pm path` alone also answers for copies in a second user or a work profile.
$here = Invoke-Phone 'pm list packages --user 0' | ForEach-Object { $_.Trim() -replace '^package:', '' }
if ($here -notcontains $to) { throw "$to is not on this phone yet. Install it first." }
if ($here -notcontains $From) {
    Write-Host "$From is not installed for the phone's main user, so there is nothing left to move: its data went when it was uninstalled." -ForegroundColor Yellow
    Write-Host 'Open the new app and link it to your PC under Settings > Desktop. Tasks, notes and focus history come from there.'
    exit 0
}
foreach ($id in $From,$to) { [void](Invoke-Phone "run-as $id ls") }
$old = ($From -split '\.')[-2]; $new = ($to -split '\.')[-2]
if (Invoke-Phone "run-as $to ls" | Where-Object { $_ -eq 'moved' }) { throw 'The data was moved before. Nothing was changed.' }
Invoke-Phone "am force-stop $From; am force-stop $to" | Out-Null
$temp = "/data/local/tmp/move-$(Get-Random).tar"
try {
    # The shell user makes the file, so each app only ever reads or writes its own folder.
    Invoke-Phone "touch $temp && chmod 600 $temp && run-as $From tar cf - shared_prefs files > $temp" | Out-Null
    Invoke-Phone "run-as $to tar xf - < $temp" | Out-Null
} finally { Invoke-Phone "rm -f $temp" | Out-Null }
# The journal PIN was mixed with the old name before it was stored, so the new copy has to know it.
$script = @'
cd shared_prefs || exit 1
for f in OLD_*.xml; do [ -f "$f" ] && mv "$f" "NEW_${f#OLD_}"; done
j=NEW_journal.xml
if grep -q pin_hash $j 2>/dev/null; then sed -i 's#</map>#<string name="pin_salt">OLD-journal:</string></map>#' $j; fi
cd .. && touch moved
'@ -creplace 'OLD', $old -creplace 'NEW', $new -replace "`r", ''
$local = New-TemporaryFile
try {
    [IO.File]::WriteAllText($local.FullName, $script)
    & $Adb @device push $local.FullName "$temp.sh" | Out-Null
    Invoke-Phone "chmod 644 $temp.sh && run-as $to sh $temp.sh" | Out-Null
} finally { Remove-Item -LiteralPath $local.FullName -Force; Invoke-Phone "rm -f $temp.sh" | Out-Null }
Write-Host "Moved. Open the new app, allow its permissions, then uninstall $From." -ForegroundColor Green
