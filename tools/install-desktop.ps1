# Put a checked build in Programs\<name>: back the old one up, copy, verify every file, roll back on any failure.
#   -Replaces  the folder of a copy installed under another name; its shortcuts and entries move to this one
#   -BackupTo  where backups go (default: .adret-backups in the project). Each is 200-400 MB.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Source, [string]$Replaces, [string]$BackupTo)
$ErrorActionPreference = 'Stop'
function Resolve-Folder([string]$path) { [IO.Path]::GetFullPath($path).TrimEnd('\') }
function Test-Inside([string]$path, [string]$folder) { $path -and $path.Trim('"').StartsWith($folder + '\', [StringComparison]::OrdinalIgnoreCase) }

$projectRoot = Resolve-Folder (Join-Path $PSScriptRoot '..')
$sourceRoot = (Resolve-Path -LiteralPath $Source).ProviderPath.TrimEnd('\')
if (-not (Test-Inside $sourceRoot $projectRoot)) { throw 'Build source must be inside the project.' }
$name = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).build.productName
$programs = Resolve-Folder (Join-Path $env:LOCALAPPDATA 'Programs')
$installRoot = Join-Path $programs $name
$oldRoot = if ($Replaces) { Resolve-Folder $Replaces } else { $installRoot }
if ((Split-Path -Parent $oldRoot) -ne $programs) { throw "The installed copy must be a folder in $programs." }
if (-not @(Get-ChildItem -LiteralPath $oldRoot -Filter *.exe -ErrorAction SilentlyContinue).Count) { throw "Nothing is installed in $oldRoot. Run the setup file instead." }
$moving = $oldRoot -ne $installRoot
if ($moving -and (Test-Path -LiteralPath $installRoot)) { throw "$installRoot exists already." }
$manifest = Get-Content -LiteralPath (Join-Path $sourceRoot 'install-manifest.json') -Raw | ConvertFrom-Json
if (-not $manifest.version -or @($manifest.files.path) -notcontains "$name.exe") { throw 'The verified build manifest is missing.' }

function Get-Target([string]$path) {
    $full = [IO.Path]::GetFullPath((Join-Path $installRoot $path))
    if (-not (Test-Inside $full $installRoot)) { throw 'A path escapes the install folder.' }
    $full
}
function Test-Running { @(Get-Process -ErrorAction SilentlyContinue | Where-Object { Test-Inside $_.Path $oldRoot }).Count -gt 0 }

Write-Host "Checking $name $($manifest.version)..."
foreach ($root in $sourceRoot,$oldRoot) {
    if (@(Get-ChildItem -LiteralPath $root -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count) { throw "Linked folders are not supported: $root" }
}
foreach ($file in $manifest.files) {
    if ((Get-FileHash -LiteralPath (Join-Path $sourceRoot $file.path) -Algorithm SHA256).Hash -ne $file.sha256) { throw "Build verification failed: $($file.path)" }
}
if (Test-Running) { throw 'Quit the installed app from its tray icon first. No files have been changed.' }

if (-not $BackupTo) { $BackupTo = Join-Path $projectRoot '.adret-backups' }
$backupRoot = Join-Path $BackupTo ('install-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$programBackup = Join-Path $backupRoot 'program'
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
Write-Host "Backing up the previous installation to $backupRoot"
Copy-Item -LiteralPath $oldRoot -Destination $programBackup -Recurse -Force
$sizes = foreach ($root in $oldRoot,$programBackup) { (Get-ChildItem -LiteralPath $root -Recurse -File -Force | Measure-Object Length -Sum).Sum }
if ($sizes[0] -ne $sizes[1]) { throw 'The backup is not complete. No files have been changed.' }
if (Test-Running) { throw 'The installed app started again. Close it and retry.' }
# A virus scan can hold a program for a few seconds after the backup has read it.
function Copy-Patiently([string]$from, [string]$to) {
    for ($try = 1; ; $try++) {
        try { Copy-Item -LiteralPath $from -Destination $to -Force -ErrorAction Stop; return }
        catch [IO.IOException] { if ($try -ge 10) { throw }; Start-Sleep -Seconds 2 }
    }
}
try {
    foreach ($file in $manifest.files) {
        $target = Get-Target $file.path
        New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force | Out-Null
        Copy-Patiently (Join-Path $sourceRoot $file.path) $target
    }
    foreach ($file in $manifest.files) {
        if ((Get-FileHash -LiteralPath (Get-Target $file.path) -Algorithm SHA256).Hash -ne $file.sha256) { throw "Installed file failed verification: $($file.path)" }
    }
} catch {
    $problem = $_
    if ($moving) { Remove-Item -LiteralPath $installRoot -Recurse -Force -ErrorAction SilentlyContinue }
    else {
        foreach ($file in Get-ChildItem -LiteralPath $programBackup -File -Recurse) {
            Copy-Patiently $file.FullName (Get-Target $file.FullName.Substring($programBackup.Length + 1))
        }
    }
    throw $problem
}

$program = Join-Path $installRoot "$name.exe"
$wsh = New-Object -ComObject WScript.Shell
function Set-Link([string]$path) {
    $link = $wsh.CreateShortcut($path)
    $link.TargetPath = $program; $link.WorkingDirectory = $installRoot; $link.IconLocation = "$program,0"
    $link.Save()
}
$folders = [Environment]::GetFolderPath('Desktop'),(Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs')
if ($moving) {
    foreach ($folder in $folders) {
        foreach ($link in Get-ChildItem -LiteralPath $folder -Filter *.lnk) {
            if (Test-Inside $wsh.CreateShortcut($link.FullName).TargetPath $oldRoot) { Move-Item -LiteralPath $link.FullName -Destination (Join-Path $backupRoot ((Split-Path -Leaf $folder) + '-' + $link.Name)) -Force }
        }
    }
    # A pinned icon stays pinned and starts the new copy.
    $pins = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
    foreach ($link in Get-ChildItem -LiteralPath $pins -Filter *.lnk -ErrorAction SilentlyContinue) {
        if (Test-Inside $wsh.CreateShortcut($link.FullName).TargetPath $oldRoot) { Set-Link $link.FullName }
    }
    foreach ($file in Get-ChildItem -LiteralPath $oldRoot -File | Where-Object { $_.Name -like 'Uninstall *.exe' -or $_.Name -eq 'uninstallerIcon.ico' }) {
        Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $installRoot ($file.Name -replace '^Uninstall .*\.exe$',"Uninstall $name.exe"))
    }
    $run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    foreach ($entry in (Get-ItemProperty -LiteralPath $run).PSObject.Properties | Where-Object { $_.Value -is [string] }) {
        if (Test-Inside $entry.Value $oldRoot) { Remove-ItemProperty -LiteralPath $run -Name $entry.Name }
    }
}
foreach ($folder in $folders) { Set-Link (Join-Path $folder "$name.lnk") }
foreach ($key in Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue) {
    $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
    if (-not (Test-Inside $entry.UninstallString $oldRoot)) { continue }
    $new = @{ DisplayName = $name; DisplayVersion = [string]$manifest.version; DisplayIcon = "$program,0" }
    if ($moving) {
        $new.UninstallString = "`"$installRoot\Uninstall $name.exe`" /currentuser"
        $new.QuietUninstallString = $new.UninstallString + ' /S'
        $own = "HKCU:\Software\$($key.PSChildName)"
        if (Test-Path -LiteralPath $own) { Set-ItemProperty -LiteralPath $own -Name InstallLocation -Value $installRoot }
    }
    foreach ($item in $new.GetEnumerator()) { Set-ItemProperty -LiteralPath $key.PSPath -Name $item.Key -Value $item.Value }
}
if ($moving) { Remove-Item -LiteralPath $oldRoot -Recurse -Force }
[pscustomobject]@{Installed="$name $($manifest.version)";Folder=$installRoot;VerifiedFiles=@($manifest.files).Count;Backup=$backupRoot} | ConvertTo-Json
