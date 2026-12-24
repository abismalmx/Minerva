# Verifica el instalador Windows: checksum, instalación silenciosa, arranque real
# (directorio de datos + SQLite) y desinstalación limpia.
#Requires -Version 5.1
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Installer
)

$ErrorActionPreference = 'Stop'
$expectedVersion = (Get-Content (Join-Path (Split-Path -Parent $PSScriptRoot) 'src-tauri/tauri.windows.conf.json') -Raw | ConvertFrom-Json).version
if (-not $expectedVersion) { throw 'No se pudo leer la versión esperada de tauri.windows.conf.json.' }
$installer = (Resolve-Path -LiteralPath $Installer).Path
$name = Split-Path -Leaf $installer

Write-Host "Instalador a verificar: $installer"

$shaPath = "$installer.sha256"
if (-not (Test-Path -LiteralPath $shaPath)) { throw "Falta el archivo de checksum: $shaPath" }
$expected = ((Get-Content -LiteralPath $shaPath -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
$actual = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
if ($expected -ne $actual) { throw "SHA-256 no coincide: esperado $expected, calculado $actual." }
Write-Host "SHA-256 verificado: $actual"

function Get-UninstallMetadata {
  $keys = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
  )
  Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'Minerva*' } | Select-Object -First 1
}

function Find-MinervaExe {
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA 'Minerva\Minerva.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Minerva\Minerva.exe'),
    (Join-Path $env:ProgramFiles 'Minerva\Minerva.exe')
  )
  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }
  $entry = Get-UninstallMetadata
  if ($entry) {
    if ($entry.InstallLocation) {
      $fromLocation = Join-Path $entry.InstallLocation 'Minerva.exe'
      if (Test-Path -LiteralPath $fromLocation) { return $fromLocation }
    }
    if ($entry.DisplayIcon) {
      $iconPath = ($entry.DisplayIcon -replace ',\d+$', '').Trim('"')
      if (Test-Path -LiteralPath $iconPath) { return $iconPath }
    }
    if ($entry.UninstallString) {
      $uninstallPath = ($entry.UninstallString -replace '^"([^"]+)".*$', '$1')
      $uninstallDir = Split-Path -Parent $uninstallPath
      $fromUninstall = Join-Path $uninstallDir 'Minerva.exe'
      if (Test-Path -LiteralPath $fromUninstall) { return $fromUninstall }
    }
  }
  return $null
}

$install = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode -ne 0) { throw "El instalador falló con código $($install.ExitCode)." }

$exe = $null
$deadline = (Get-Date).AddSeconds(30)
do {
  Start-Sleep -Seconds 1
  $exe = Find-MinervaExe
} while (-not $exe -and (Get-Date) -lt $deadline)
if (-not $exe) { throw 'No se encontró Minerva.exe después de la instalación silenciosa.' }
Write-Host "Instalado en: $exe"

$metadata = Get-UninstallMetadata
if ($metadata) {
  Write-Host "DisplayName: $($metadata.DisplayName); DisplayVersion: $($metadata.DisplayVersion)"
}

$vi = (Get-Item -LiteralPath $exe).VersionInfo
Write-Host "Versión del binario: FileVersion=$($vi.FileVersion) ProductVersion=$($vi.ProductVersion)"
if ($vi.ProductVersion -and $vi.ProductVersion -notlike "*$expectedVersion*") {
  throw "ProductVersion inesperado: $($vi.ProductVersion) (esperado $expectedVersion)"
}

$dataDir = Join-Path $env:APPDATA 'minerva'
if (Test-Path -LiteralPath $dataDir) { Remove-Item -LiteralPath $dataDir -Recurse -Force }
$app = Start-Process -FilePath $exe -PassThru
try {
  $deadline = (Get-Date).AddSeconds(90)
  $ready = $false
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    if ($app.HasExited) { throw "Minerva se cerró al arrancar (código $($app.ExitCode))." }
    $books = Test-Path -LiteralPath (Join-Path $dataDir 'books')
    $covers = Test-Path -LiteralPath (Join-Path $dataDir 'covers')
    $entities = Test-Path -LiteralPath (Join-Path $dataDir 'entities')
    $db = Join-Path $dataDir 'minerva.db'
    $hasDb = (Test-Path -LiteralPath $db) -and ((Get-Item -LiteralPath $db).Length -gt 0)
    if ($books -and $covers -and $entities -and $hasDb) { $ready = $true; break }
  }
  if (-not $ready) {
    throw "Minerva no inicializó el almacén en 90s: dataDir=$dataDir books=$books covers=$covers entities=$entities db=$hasDb"
  }
  Start-Sleep -Seconds 3
  if ($app.HasExited) { throw "Minerva se cerró tras inicializar (código $($app.ExitCode))." }
  Write-Host "Arranque OK: proceso vivo y almacén creado en $dataDir (SQLite presente)."
} finally {
  if ($app -and -not $app.HasExited) {
    Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue
    $app.WaitForExit(10000) | Out-Null
  }
  Start-Sleep -Seconds 2
}

$uninstaller = Join-Path (Split-Path -Parent $exe) 'uninstall.exe'
if (-not (Test-Path -LiteralPath $uninstaller)) { throw "No se encontró el desinstalador en $uninstaller." }
$uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -PassThru
if ($uninstall.ExitCode -ne 0) { throw "El desinstalador falló con código $($uninstall.ExitCode)." }
$deadline = (Get-Date).AddSeconds(60)
while ((Test-Path -LiteralPath $exe) -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 1 }
if (Test-Path -LiteralPath $exe) { throw "El desinstalador no eliminó $exe." }
Write-Host "Desinstalación OK."
Write-Host "Verificación Windows completada: $name"
