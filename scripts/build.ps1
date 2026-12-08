<#
.SYNOPSIS
  Build all Recipes workspaces (and optionally the Docker image).

.PARAMETER Install
  Run npm install before building.
.PARAMETER SkipTests
  Skip unit tests before building.
.PARAMETER Docker
  Also run docker compose build.
#>
[CmdletBinding()]
param(
  [switch]$Install,
  [switch]$SkipTests,
  [switch]$Docker
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $PSScriptRoot
Push-Location $RootDir

try {
  if ($Install -or -not (Test-Path (Join-Path $RootDir 'node_modules'))) {
    Write-Host 'Installing dependencies...' -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  if (-not $SkipTests) {
    Write-Host 'Running unit tests...' -ForegroundColor Cyan
    npm test
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  Write-Host 'Running typecheck...' -ForegroundColor Cyan
  npm run typecheck
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host 'Building workspaces (shared, server, client)...' -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  if ($Docker) {
    Write-Host 'Building Docker image...' -ForegroundColor Cyan
    docker compose build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  Write-Host 'Build complete.' -ForegroundColor Green
}
finally {
  Pop-Location
}
