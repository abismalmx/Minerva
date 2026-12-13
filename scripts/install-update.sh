#!/usr/bin/env bash
# Instala la versión compilada de Minerva como actualización EN SITIO, sin
# tocar los datos del usuario (libros, notas, resaltados, entidades, progreso).
# Los paquetes los produce `npm run release:local`.
#
#   AppImage: reemplaza el binario instalado; los datos viven fuera, en
#             ${XDG_DATA_HOME:-~/.local/share}/minerva.
#   APK:      adb install -r con el mismo identificador, la misma firma y un
#             versionCode mayor; Android conserva la base local de la app.
set -euo pipefail

usage() {
  printf 'Uso: npm run install:update -- [all|appimage|apk] [--check]\n'
}

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

step() {
  printf '\n== %s ==\n' "$*"
}

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
output="$root/out/releases"
config="$root/src-tauri/tauri.conf.json"
version=$(node -p "require('$config').version")
identifier=$(node -p "require('$config').identifier")
appimage_artifact="$output/Minerva_${version}_amd64.AppImage"
apk_artifact="$output/Minerva_${version}_arm64-v8a.apk"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}/minerva"

target=all
check=0
for arg in "$@"; do
  case "$arg" in
    all|appimage|apk) target=$arg ;;
    --check) check=1 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

sdk_home=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Android/Sdk"}}
aapt2=${MINERVA_AAPT2:-"$sdk_home/build-tools/36.0.0/aapt2"}
apksigner=${MINERVA_APKSIGNER:-"$sdk_home/build-tools/36.0.0/apksigner"}

thumb_print() {
  "$apksigner" verify --print-certs "$1" |
    awk '/^Signer #[0-9]+ certificate SHA-256 digest:/ {print $NF}' | sort -u
}

version_code() {
  "$aapt2" dump badging "$1" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -n 1
}

# Ruta del AppImage instalado: variable explícita, entrada de escritorio o
# la carpeta habitual de AppImages del usuario.
appimage_target() {
  if [[ -n ${MINERVA_APPIMAGE_PATH:-} ]]; then
    printf '%s\n' "$MINERVA_APPIMAGE_PATH"
    return
  fi
  local entry=${MINERVA_DESKTOP_ENTRY:-"$HOME/.local/share/applications/minerva.desktop"}
  if [[ -f $entry ]]; then
    local exec_line
    exec_line=$(sed -n 's/^Exec=//p' "$entry" | head -n 1)
    exec_line=$(printf '%s\n' "$exec_line" | sed -E \
      -e 's/^env[[:space:]]+//' \
      -e 's/^[A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+//' \
      -e 's/^"//' -e 's/".*$//')
    local binary=${exec_line%% *}
    if [[ -n $binary ]]; then
      printf '%s\n' "$binary"
      return
    fi
  fi
  printf '%s\n' "$HOME/AppImages/minerva.appimage"
}

install_appimage() {
  step "AppImage ${version}"
  local target_path
  target_path=$(appimage_target)
  printf 'Artefacto: %s\n' "$appimage_artifact"
  printf 'Destino:   %s\n' "$target_path"
  printf 'Datos:     %s (no se tocan)\n' "$data_dir"
  [[ -d $data_dir ]] || printf 'Aviso: aún no hay datos en esa ruta; el primer arranque los creará.\n'
  if [[ ! -x $appimage_artifact ]]; then
    if (( check )); then
      printf 'Falta el AppImage compilado. Compílalo con: npm run release:local -- appimage\n'
      return
    fi
    fail "Falta el AppImage compilado: $appimage_artifact. Ejecuta: npm run release:local -- appimage"
  fi
  if pgrep -f -- "$target_path" >/dev/null 2>&1; then
    fail "Minerva está en ejecución desde $target_path. Ciérrala y repite la actualización."
  fi
  if (( check )); then
    printf 'Simulación: reemplazaría el binario en esa ruta y conservaría los datos.\n'
    return
  fi
  mkdir -p -- "$(dirname -- "$target_path")"
  install -m 755 -- "$appimage_artifact" "$target_path.new"
  mv -f -- "$target_path.new" "$target_path"
  printf 'Actualizado: %s\n' "$target_path"
  printf 'El paquete anterior sigue en %s por si necesitas revertir.\n' "$output"
}

install_apk() {
  step "APK ${version}"
  if [[ ! -f $apk_artifact ]]; then
    if (( check )); then
      printf 'Falta el APK compilado: %s\n' "$apk_artifact"
      printf 'Compílalo con: npm run release:local -- apk\n'
      return
    fi
    fail "Falta el APK compilado: $apk_artifact. Ejecuta: npm run release:local -- apk"
  fi
  local adb=${ADB:-}
  if [[ -z $adb ]]; then
    if command -v adb >/dev/null 2>&1; then
      adb=$(command -v adb)
    else
      adb="$sdk_home/platform-tools/adb"
    fi
  fi
  [[ -x $adb ]] || fail "No se encontró adb. Instala platform-tools o define ADB."
  [[ -x $aapt2 ]] || fail "No se encontró aapt2 en $aapt2."
  [[ -x $apksigner ]] || fail "No se encontró apksigner en $apksigner."

  local serial=${ANDROID_SERIAL:-}
  if [[ -z $serial ]]; then
    local devices
    devices=$("$adb" devices | awk 'NR > 1 && $2 == "device" {print $1}')
    local count
    count=$(printf '%s\n' "$devices" | grep -c . || true)
    (( count == 1 )) ||
      fail "Conecta exactamente un dispositivo por USB (o define ANDROID_SERIAL). Detectados: ${count}."
    serial=$devices
  fi

  local new_code
  new_code=$(version_code "$apk_artifact")
  [[ -n $new_code ]] || fail "No se pudo leer el versionCode del APK compilado."
  printf 'Dispositivo: %s\n' "$serial"
  printf 'Paquete:     %s\n' "$identifier"
  printf 'APK:         %s (versionCode %s)\n' "$apk_artifact" "$new_code"

  local work
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT

  local remote_path
  remote_path=$("$adb" -s "$serial" shell pm path "$identifier" 2>/dev/null | tr -d '\r' | sed -n 's/^package://p' | head -n 1)
  if [[ -n $remote_path ]]; then
    "$adb" -s "$serial" pull "$remote_path" "$work/installed.apk" >/dev/null
    local installed_code
    installed_code=$(version_code "$work/installed.apk")
    printf 'Instalado:   versionCode %s\n' "${installed_code:-?}"
    if [[ -n $installed_code ]] && (( new_code < installed_code )); then
      fail "El APK nuevo tiene versionCode $new_code y el instalado $installed_code: Android rechazaría la actualización. Sube la versión."
    fi
    if [[ $(thumb_print "$apk_artifact") != "$(thumb_print "$work/installed.apk")" ]]; then
      fail "La firma del APK no coincide con la instalada. Instalarlo exigiría desinstalar y borrar tus datos; compila con la misma clave."
    fi
    printf 'Firma:       coincide con la instalada\n'
  else
    printf 'Instalado:   no hay Minerva para el usuario principal; se instalará de cero.\n'
  fi

  if (( check )); then
    printf 'Simulación: ejecutaría adb install -r y conservaría los datos de la app.\n'
    return
  fi
  "$adb" -s "$serial" install -r "$apk_artifact"
  printf 'Actualizado en %s. Libros, notas y progreso se conservan.\n' "$serial"
}

[[ $target != apk ]] && install_appimage
[[ $target != appimage ]] && install_apk
if (( check )); then
  printf '\nSimulación completada: no se modificó nada.\n'
else
  printf '\nListo. Minerva %s instalada como actualización, con los datos intactos.\n' "$version"
fi