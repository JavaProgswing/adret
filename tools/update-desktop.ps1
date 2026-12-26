# Build Apex from the current source, check it, back up, install and reopen it.
#   npm run desktop:install            build and install
#   npm run desktop:install -- -SkipTests
[CmdletBinding()]
param([switch]$SkipTests)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $root
function Invoke-Step([string]$Name,[scriptblock]$Command) {
    Write-Host "== $Name" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE) { throw "$Name failed (exit $LASTEXITCODE). The installed Apex was not changed." }
}
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$output = "release/$version"
if (-not $SkipTests) { Invoke-Step 'Tests' { npm.cmd test } }
Invoke-Step 'Build interface' { npm.cmd run build }
Invoke-Step "Package Apex $version" {
    & .\node_modules\.bin\electron-builder.cmd --win --dir "--config.directories.output=$output" --config.npmRebuild=false --config.electronDist=node_modules/electron/dist
}
Invoke-Step 'Verify build' { node tools/verify-desktop-release.cjs }

$app = Join-Path $env:LOCALAPPDATA 'Programs\Apex\Apex.exe'
$running = { @(Get-Process -Name Apex -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $app }) }
if ((& $running).Count) {
    Write-Host '== Closing Apex (it hides in the tray)' -ForegroundColor Cyan
    & $running | ForEach-Object { [void]$_.CloseMainWindow() }
    Start-Sleep -Seconds 4
    & $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 4
}
# The live database is in Documents\Apex (see electron/services/db.cjs), not AppData.
$data = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Apex\apex.sqlite'
if (-not (Test-Path -LiteralPath $data)) { throw "No database at $data to back up. The installed Apex was not changed." }
$backup = New-Item -ItemType Directory -Force -Path (Join-Path $root ".apex-backups\data-$(Get-Date -Format 'yyyyMMdd-HHmmss')")
foreach ($suffix in '','-wal','-shm') {
    if (Test-Path -LiteralPath "$data$suffix") { Copy-Item -LiteralPath "$data$suffix" -Destination $backup.FullName }
}
Invoke-Step 'Install' {
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/install-desktop.ps1 -Source "$output/win-unpacked"
}
Start-Process -FilePath $app
Write-Host "Apex $version is installed and running. Data backup: $($backup.FullName)" -ForegroundColor Green
