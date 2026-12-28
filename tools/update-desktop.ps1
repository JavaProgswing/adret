# Build the app from the current source, check it, back up, install and reopen it.
#   npm run desktop:install            build and install
#   npm run desktop:install -- -SkipTests
#   -Replaces <folder>   the installed copy has another name: move it, with its data, to this one
#   -BackupTo <folder>   keep backups somewhere else than the project
[CmdletBinding()]
param([switch]$SkipTests, [string]$Replaces, [string]$BackupTo)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $root
function Invoke-Step([string]$Name,[scriptblock]$Command) {
    Write-Host "== $Name" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE) { throw "$Name failed (exit $LASTEXITCODE). The installed app was not changed." }
}
$package = Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json
$version = $package.version
$name = $package.build.productName
$output = "release/$version"
if (-not $BackupTo) { $BackupTo = Join-Path $root '.adret-backups' }
if (-not $SkipTests) { Invoke-Step 'Tests' { npm.cmd test } }
Invoke-Step 'Build interface' { npm.cmd run build }
Invoke-Step "Package $name $version" {
    & .\node_modules\.bin\electron-builder.cmd --win --dir "--config.directories.output=$output" --config.npmRebuild=false --config.electronDist=node_modules/electron/dist
}
Invoke-Step 'Verify build' { node tools/verify-desktop-release.cjs }

$folder = Join-Path $env:LOCALAPPDATA "Programs\$name"
$installed = if ($Replaces) { [IO.Path]::GetFullPath($Replaces).TrimEnd('\') } else { $folder }
$running = { @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and (Split-Path -Parent $_.Path) -eq $installed }) }
if ((& $running).Count) {
    Write-Host '== Closing the installed app (it hides in the tray)' -ForegroundColor Cyan
    & $running | ForEach-Object { [void]$_.CloseMainWindow() }
    Start-Sleep -Seconds 4
    & $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 4
}
# The live database is in Documents (see electron/services/db.cjs), not AppData.
$was = Split-Path -Leaf $installed
$data = Join-Path ([Environment]::GetFolderPath('MyDocuments')) "$was\$($was.ToLower()).sqlite"
if (-not (Test-Path -LiteralPath $data)) { throw "No database at $data to back up. The installed app was not changed." }
$backup = New-Item -ItemType Directory -Force -Path (Join-Path $BackupTo "data-$(Get-Date -Format 'yyyyMMdd-HHmmss')")
foreach ($suffix in '','-wal','-shm') {
    if (Test-Path -LiteralPath "$data$suffix") { Copy-Item -LiteralPath "$data$suffix" -Destination $backup.FullName }
}
Invoke-Step 'Install' {
    $more = @('-BackupTo', $BackupTo)
    if ($Replaces) { $more += @('-Replaces', $installed) }
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/install-desktop.ps1 -Source "$output/win-unpacked" @more
}
Start-Process -FilePath (Join-Path $folder "$name.exe")
Write-Host "$name $version is installed and running. Data backup: $($backup.FullName)" -ForegroundColor Green
