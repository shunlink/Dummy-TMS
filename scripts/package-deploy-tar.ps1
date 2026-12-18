# Create a VPS deploy .tar.gz from the repo (same exclusions as package-deploy.ps1).
#
# Usage (from repo root):
#   powershell -ExecutionPolicy Bypass -File .\scripts\package-deploy-tar.ps1

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$Timestamp = Get-Date -Format "yyyyMMdd-HHmm"
$DistDir = Join-Path $Root "dist"
$TarPath = Join-Path $DistDir "tms-deploy-$Timestamp.tar.gz"
$Staging = Join-Path $env:TEMP "tms-deploy-$Timestamp"

if (Test-Path $Staging) {
  Remove-Item -Recurse -Force $Staging
}
New-Item -ItemType Directory -Path $Staging -Force | Out-Null
New-Item -ItemType Directory -Path $DistDir -Force | Out-Null

$excludeDirs = @(
  "node_modules", ".next", "out", "build", ".git", "dist",
  ".cursor", "terminals", "coverage", "public\uploads"
)

$excludeFiles = @("docker-compose.yml", ".env", ".env.production", ".env.staging", ".env.local")

Write-Host "Staging deploy bundle from $Root ..."

robocopy $Root $Staging /E /XD $excludeDirs /XF $excludeFiles "*.zip" "*.tar.gz" "*.tgz" /NFL /NDL /NJH /NJS /nc /ns /np | Out-Null
if ($LASTEXITCODE -ge 8) {
  throw "robocopy failed with exit code $LASTEXITCODE"
}

if (Test-Path $TarPath) {
  Remove-Item -Force $TarPath
}

Push-Location $Staging
try {
  & tar -czf $TarPath .
  if ($LASTEXITCODE -ne 0) {
    throw "tar failed with exit code $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

Remove-Item -Recurse -Force $Staging

Write-Host ""
Write-Host "Created: $TarPath"
Write-Host "Upload to VPS, then:"
Write-Host "  ./scripts/vps-apply-deploy.sh /path/to/tms-deploy-*.tar.gz"
Write-Host "  # or vps-apply-deploy-staging.sh for staging compose"