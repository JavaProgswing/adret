# Toggle the Sentinel test feature in the working tree.
#   .\patches\sentinel.ps1 -Revert   remove Sentinel (files return byte-for-byte to before it)
#   .\patches\sentinel.ps1 -Apply    put it back
# Checks first and changes nothing if the patch no longer fits cleanly.
# core.autocrlf is turned off for the apply only: with it on, git rewrites line
# endings and the round trip stops being exact.
param([switch]$Revert, [switch]$Apply)
$ErrorActionPreference = "Stop"
if ($Revert -eq $Apply) { Write-Host "Use -Revert or -Apply"; exit 1 }
$root = Split-Path -Parent $PSScriptRoot
$patch = Join-Path $PSScriptRoot "sentinel-mode.patch"
$flags = @("-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "apply", "--whitespace=nowarn")
if ($Revert) { $flags += "-R" }
Push-Location $root
try {
  & git @flags --check $patch
  if ($LASTEXITCODE -ne 0) { Write-Host "Patch doesn't apply cleanly - nothing changed."; exit 1 }
  & git @flags $patch
  if ($LASTEXITCODE -ne 0) { exit 1 }
  Write-Host ($(if ($Revert) { "Sentinel removed. Rebuild the app (npm run dist) to drop it from the installed version." } else { "Sentinel applied." }))
} finally { Pop-Location }
