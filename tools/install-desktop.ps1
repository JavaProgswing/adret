[CmdletBinding()]
param(
    [string]$Source = (Join-Path $PSScriptRoot '..\release\1.29.0\win-unpacked'),
    [string]$Destination = (Join-Path $env:USERPROFILE 'AppData\Local\Programs\Apex'),
    [switch]$ProgramOnly
)
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\')
$sourceRoot = (Resolve-Path -LiteralPath $Source).ProviderPath.TrimEnd('\')
$installRoot = [IO.Path]::GetFullPath($Destination).TrimEnd('\')
$expectedInstall = [IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'AppData\Local\Programs\Apex')).TrimEnd('\')
if (-not $sourceRoot.StartsWith($projectRoot + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Build source must be inside the project.' }
if ($installRoot -ne $expectedInstall) { throw 'This updater only updates the existing per-user Apex installation.' }
if (-not (Test-Path -LiteralPath (Join-Path $installRoot 'Apex.exe'))) { throw 'The existing Apex installation was not found.' }
$manifestPath = Join-Path $sourceRoot 'install-manifest.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if (-not $manifest.version -or -not @($manifest.files).Count) { throw 'The verified build manifest is missing.' }
Write-Host "Verifying Apex $($manifest.version) build files..."
foreach ($root in @($sourceRoot,$installRoot)) {
    $item = Get-Item -LiteralPath $root -Force
    while ($item) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked directory is not supported: $root" }
        $item = $item.Parent
    }
    if (@(Get-ChildItem -LiteralPath $root -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count) { throw "Linked descendant is not supported: $root" }
}
foreach ($file in $manifest.files) {
    $sourcePath = [IO.Path]::GetFullPath((Join-Path $sourceRoot $file.path))
    if (-not $sourcePath.StartsWith($sourceRoot + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'A build path escapes the source folder.' }
    if ((Get-FileHash -LiteralPath $sourcePath -Algorithm SHA256).Hash -ne $file.sha256) { throw "Build verification failed: $($file.path)" }
}
$running = @(Get-Process -Name Apex -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($installRoot + '\',[StringComparison]::OrdinalIgnoreCase) })
if ($running.Count) { throw 'Quit the installed Apex from its tray before updating. No files have been changed.' }
$updates = $manifest.files
if ($ProgramOnly) {
    # Limit a patch to a matching, idle installation with unchanged dependencies.
    $previous = switch ($manifest.version) {
        '1.24.0' { '1.23.0' }
        '1.30.4' { '1.30.3' }
        '1.30.3' {
            $installedVersion = (Get-Item -LiteralPath (Join-Path $installRoot 'Apex.exe')).VersionInfo.ProductVersion
            if ($installedVersion -notin @('1.30.1','1.30.2')) { throw 'This update requires Apex 1.30.1 or 1.30.2.' }
            $installedVersion
        }
        '1.30.2' { '1.30.1' }
        '1.30.1' { '1.30.0' }
        '1.29.0' { '1.28.1' }
        '1.28.1' { '1.28.0' }
        '1.28.0' {
            $installedVersion = (Get-Item -LiteralPath (Join-Path $installRoot 'Apex.exe')).VersionInfo.ProductVersion
            if ($installedVersion -notin @('1.26.0','1.27.0','1.27.1','1.27.2')) { throw 'This update requires Apex 1.26.0, 1.27.0 or 1.27.1 through 1.27.2.' }
            $installedVersion
        }
        '1.27.2' {
            $installedVersion = (Get-Item -LiteralPath (Join-Path $installRoot 'Apex.exe')).VersionInfo.ProductVersion
            if ($installedVersion -notin @('1.26.0','1.27.0','1.27.1')) { throw 'This update requires Apex 1.26.0, 1.27.0 or 1.27.1.' }
            $installedVersion
        }
        '1.27.1' {
            $installedVersion = (Get-Item -LiteralPath (Join-Path $installRoot 'Apex.exe')).VersionInfo.ProductVersion
            if ($installedVersion -notin @('1.26.0','1.27.0')) { throw 'This patch requires Apex 1.26.0 or 1.27.0.' }
            $installedVersion
        }
        '1.27.0' { '1.26.0' }
        '1.26.0' { '1.25.0' }
        '1.25.0' { '1.24.0' }
        default { throw 'Unexpected update version.' }
    }
    $oldManifest = Get-Content -LiteralPath (Join-Path $projectRoot "release\$previous\win-unpacked\install-manifest.json") -Raw | ConvertFrom-Json
    $allowedPaths = @('Apex.exe','resources/app.asar')
    if ($oldManifest.version -ne $previous) { throw 'Unexpected update versions.' }
    $updates = @($manifest.files | Where-Object { $_.path -in $allowedPaths })
    if ($updates.Count -ne 2) { throw 'Incomplete program update.' }
    foreach ($file in $manifest.files) {
        $currentFile = Join-Path $installRoot $file.path
        $currentHash = (Get-FileHash -LiteralPath $currentFile -Algorithm SHA256).Hash
        if ($file.path -in $allowedPaths) {
            $oldFile = $oldManifest.files | Where-Object { $_.path -eq $file.path }
            if ($currentHash -ne $oldFile.sha256) { throw "The installed copy is not the verified previous version of $($file.path)." }
        } elseif ($currentHash -ne $file.sha256) { throw 'The installation needs the full updater.' }
    }
}
# Each backup is 190-370 MB, so keep them off C: whenever the external build drive is attached.
$backupBase = if (Test-Path -LiteralPath 'D:\ApexBuild' -PathType Container) { 'D:\ApexBuild\backups' } else { Join-Path $projectRoot '.apex-backups' }
$backupRoot = [IO.Path]::GetFullPath((Join-Path $backupBase ('install-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))))
if (-not $backupRoot.StartsWith($backupBase + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Backup path escapes the backup folder.' }
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
$programBackup = Join-Path $backupRoot 'program'
Write-Host "Backing up the previous installation to $backupRoot"
if ($ProgramOnly) {
    New-Item -ItemType Directory -Path (Join-Path $programBackup 'resources') -Force | Out-Null
    foreach ($file in $updates) {
        Copy-Item -LiteralPath (Join-Path $installRoot $file.path) -Destination (Join-Path $programBackup $file.path)
    }
} else {
    Copy-Item -LiteralPath $installRoot -Destination $programBackup -Recurse -Force
}
if (@(Get-Process -Name Apex -ErrorAction SilentlyContinue).Count) { throw 'Apex started during verification. Close it and retry.' }
try {
    Write-Host 'Updating Apex program files...'
    foreach ($file in $updates) {
        $targetPath = [IO.Path]::GetFullPath((Join-Path $installRoot $file.path))
        if (-not $targetPath.StartsWith($installRoot + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'An install path escapes the Apex folder.' }
        New-Item -ItemType Directory -Path (Split-Path -Parent $targetPath) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $sourceRoot $file.path) -Destination $targetPath -Force
    }
    foreach ($file in $manifest.files) {
        if ((Get-FileHash -LiteralPath (Join-Path $installRoot $file.path) -Algorithm SHA256).Hash -ne $file.sha256) { throw "Installed file failed verification: $($file.path)" }
    }
} catch {
    $originalError = $_
    foreach ($file in Get-ChildItem -LiteralPath $programBackup -File -Recurse) {
        $relative = $file.FullName.Substring($programBackup.Length + 1)
        $targetPath = [IO.Path]::GetFullPath((Join-Path $installRoot $relative))
        if (-not $targetPath.StartsWith($installRoot + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Rollback path escapes the Apex folder.' }
        New-Item -ItemType Directory -Path (Split-Path -Parent $targetPath) -Force | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $targetPath -Force
    }
    throw $originalError
}
if ($ProgramOnly) {
    [pscustomobject]@{InstalledVersion=$manifest.version;UpdatedFiles=$updates.path;VerifiedFiles=@($manifest.files).Count;Backup=$backupRoot} | ConvertTo-Json
    return
}
$shortcutPaths = @(
    (Join-Path $env:USERPROFILE 'Desktop\Apex.lnk'),
    (Join-Path $env:USERPROFILE 'AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Apex.lnk')
)
$wsh = New-Object -ComObject WScript.Shell
foreach ($shortcutPath in $shortcutPaths) {
    if (Test-Path -LiteralPath $shortcutPath) { Copy-Item -LiteralPath $shortcutPath -Destination (Join-Path $backupRoot ((Split-Path -Leaf (Split-Path -Parent $shortcutPath)) + '-Apex.lnk')) }
    New-Item -ItemType Directory -Path (Split-Path -Parent $shortcutPath) -Force | Out-Null
    $shortcut = $wsh.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = Join-Path $installRoot 'Apex.exe'
    $shortcut.WorkingDirectory = $installRoot
    $shortcut.Arguments = ''
    $shortcut.IconLocation = (Join-Path $installRoot 'Apex.exe') + ',0'
    $shortcut.Save()
}
$registryUpdated = $false
foreach ($key in Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue) {
    $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
    if ($entry.DisplayName -eq 'Apex') {
        [pscustomobject]@{Key=$key.PSPath;DisplayVersion=$entry.DisplayVersion} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backupRoot 'uninstall-version.json') -Encoding utf8
        Set-ItemProperty -LiteralPath $key.PSPath -Name DisplayVersion -Value ([string]$manifest.version)
        $registryUpdated = $true
    }
}
[pscustomobject]@{InstalledVersion=$manifest.version;Destination=$installRoot;VerifiedFiles=@($manifest.files).Count;Backup=$backupRoot;Shortcuts=$shortcutPaths;RegistryVersionUpdated=$registryUpdated} | ConvertTo-Json -Depth 4
