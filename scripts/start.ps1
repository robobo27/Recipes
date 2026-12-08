<#
.SYNOPSIS
  Launch or stop the Recipes application.

.PARAMETER Mode
  docker (default), local, dev, or stop.
.PARAMETER Build
  Rebuild image/bundles before starting.
#>
[CmdletBinding()]
param(
  [ValidateSet('docker', 'local', 'dev', 'stop')]
  [string]$Mode = 'docker',
  [switch]$Build
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $PSScriptRoot
Push-Location $RootDir

function Import-DotEnv {
  $envFile = Join-Path $RootDir '.env'
  if (-not (Test-Path $envFile)) { return }
  foreach ($line in Get-Content $envFile) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
    $idx = $trimmed.IndexOf('=')
    if ($idx -lt 1) { continue }
    $key = $trimmed.Substring(0, $idx).Trim()
    $val = $trimmed.Substring($idx + 1).Trim().Trim('"').Trim("'")
    if ($key) {
      Set-Item -Path "Env:$key" -Value $val
    }
  }
}

try {
  switch ($Mode) {
    'docker' {
      if ($Build) {
        docker compose up -d --build
      }
      else {
        docker compose up -d
      }
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
      $port = if ($env:PORT) { $env:PORT } else { '3090' }
      Write-Host "Recipes running in Docker on http://localhost:$port" -ForegroundColor Green
    }
    'stop' {
      docker compose down
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    'local' {
      Import-DotEnv
      if (-not $env:DATA_DIR) { $env:DATA_DIR = Join-Path $RootDir 'data' }
      if (-not $env:CLIENT_DIST_DIR) { $env:CLIENT_DIST_DIR = Join-Path $RootDir 'client\dist' }
      $serverEntry = Join-Path $RootDir 'server\dist\index.js'
      if ($Build -or -not (Test-Path $serverEntry) -or -not (Test-Path $env:CLIENT_DIST_DIR)) {
        & (Join-Path $PSScriptRoot 'build.ps1') -SkipTests
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
      }
      $port = if ($env:PORT) { $env:PORT } else { '3090' }
      Write-Host "Starting Recipes server on http://localhost:$port (DATA_DIR=$($env:DATA_DIR))" -ForegroundColor Green
      node --no-warnings $serverEntry
    }
    'dev' {
      Import-DotEnv
      if (-not $env:DATA_DIR) { $env:DATA_DIR = Join-Path $RootDir 'data' }
      if (-not (Test-Path (Join-Path $RootDir 'node_modules'))) {
        npm install
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
      }
      npm run dev
    }
  }
}
finally {
  Pop-Location
}
