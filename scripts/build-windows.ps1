# Compila el instalador NSIS beta de Minerva para Windows x64.
# Se usa igual en un Windows local y en el runner windows-latest de GitHub Actions.
#Requires -Version 5.1
[CmdletBinding()]
param(
  [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Assert-Command {
  param([Parameter(Mandatory = $true)][string]$Name)
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Falta el comando requerido: $Name"
  }
}

function Invoke-Step {
  param(
    [Parameter(Mandatory = $true)][string]$Label,
    [Parameter(Mandatory = $true)][string]$Command,
    [string[]]$Arguments = @()
  )
  Write-Host ""
  Write-Host "==> $Label"
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Label falló con código de salida $LASTEXITCODE."
  }
}

Assert-Command node
Assert-Command npm
Assert-Command cargo
Assert-Command rustc

$baseConfig = Get-Content (Join-Path $root 'src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json
$windowsConfigPath = Join-Path $root 'src-tauri/tauri.windows.conf.json'
if (-not (Test-Path $windowsConfigPath)) { throw "Falta $windowsConfigPath" }
$windowsConfig = Get-Content $windowsConfigPath -Raw | ConvertFrom-Json
$version = $windowsConfig.version
if (-not $version) { throw 'tauri.windows.conf.json no define version.' }
if (-not $version.StartsWith("$($baseConfig.version)-")) {
  throw "La versión Windows ($version) debe ser la versión base ($($baseConfig.version)) con sufijo beta."
}

Write-Host "Minerva $version (Windows x64)"

Invoke-Step 'Instalar dependencias JS (npm ci)' 'npm' @('ci', '--no-audit', '--no-fund')
if (-not $SkipTests) {
  Invoke-Step 'Ejecutar typecheck, pruebas JS y pruebas Rust (npm test)' 'npm' @('test')
}

Invoke-Step 'Compilar instalador NSIS' 'npm' @('run', 'tauri', '--', 'build', '--ci', '--bundles', 'nsis')

$nsisDir = Join-Path $root 'src-tauri/target/release/bundle/nsis'
$installer = $null
if (Test-Path $nsisDir) {
  $installer = Get-ChildItem -Path $nsisDir -Filter '*_x64-setup.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
}
if (-not $installer) {
  $installer = Get-ChildItem -Path (Join-Path $root 'src-tauri/target') -Recurse -Filter '*_x64-setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
}
if (-not $installer) { throw 'No se encontró el instalador NSIS generado.' }

$outDir = Join-Path $root 'out/releases'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
Get-ChildItem -Path $outDir -Filter '*_x64-setup.exe*' -ErrorAction SilentlyContinue | Remove-Item -Force

$destination = Join-Path $outDir $installer.Name
Copy-Item -Path $installer.FullName -Destination $destination -Force
$hash = (Get-FileHash -Path $destination -Algorithm SHA256).Hash.ToLowerInvariant()
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText("$destination.sha256", "$hash  $($installer.Name)`n", $utf8NoBom)

Write-Host ""
Write-Host "Instalador: $destination"
Write-Host "SHA-256:    $hash"
