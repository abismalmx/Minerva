#!/usr/bin/env bash
# Compila los tres empaquetados de Minerva en segundo plano:
#   - AppImage x86_64 y APK ARM64 (local, scripts/build-releases.sh all)
#   - Instalador NSIS Windows x64 (GitHub Actions, scripts/build-windows-ci.sh)
# Requiere que el commit actual ya esté empujado a la rama windows-beta para
# que exista la ejecución del workflow. Uso: bash scripts/build-all-releases.sh [rama]
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd -- "$root"

branch=${1:-windows-beta}
printf 'Compilando AppImage + APK locales y Windows CI (%s)...\n' "$branch"

bash scripts/build-windows-ci.sh "$branch" &
win_pid=$!

local_status=0
bash scripts/build-releases.sh all || local_status=$?

win_status=0
wait "$win_pid" || win_status=$?

if (( local_status != 0 )); then
  printf 'Falló la compilación local de AppImage/APK (código %s).\n' "$local_status" >&2
fi
if (( win_status != 0 )); then
  printf 'Falló la compilación/descarga de Windows (código %s).\n' "$win_status" >&2
fi
(( local_status == 0 && win_status == 0 ))
