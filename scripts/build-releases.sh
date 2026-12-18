#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf 'Uso: npm run release:both  (AppImage + APK)\n'
  printf '     npm run release:local -- [all|appimage|apk|--check]\n'
}

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

# Informe de preparación para `--check`: no compila y no falla por requisitos
# ausentes; solo dice qué hay y qué falta antes de lanzar un build largo.
report_requisites() {
  local missing=0
  probe() {
    local label=$1 detail=$2
    shift 2
    if "$@" >/dev/null 2>&1; then
      printf '  [OK]    %s%s\n' "$label" "$detail"
    else
      printf '  [FALTA] %s%s\n' "$label" "$detail"
      missing=$((missing + 1))
    fi
  }
  local java_home android_home ndk_home apksigner aapt2
  java_home=${JAVA_HOME:-"$HOME/.jdks/jbr-21.0.11"}
  android_home=${ANDROID_HOME:-"${ANDROID_SDK_ROOT:-"$HOME/Android/Sdk"}"}
  ndk_home=${NDK_HOME:-"${ANDROID_NDK_HOME:-"$android_home/ndk/28.2.13676358"}"}
  apksigner=${MINERVA_APKSIGNER:-"$android_home/build-tools/36.0.0/apksigner"}
  aapt2=${MINERVA_AAPT2:-"$(dirname -- "$apksigner")/aapt2"}

  printf '\nRequisitos del host\n'
  if [[ $(uname -m) == x86_64 ]]; then
    printf '  [OK]    arquitectura x86_64 (AppImage)\n'
  else
    printf '  [FALTA] arquitectura x86_64 (AppImage): %s\n' "$(uname -m)"
    missing=$((missing + 1))
  fi
  probe 'python3' '' command -v python3
  probe 'Pillow (python3-pil)' '' python3 -c 'import PIL'
  probe 'logo 1254x1254' ": Minerva (log).png" test -f "$root/Minerva (log).png"
  probe 'rsync' '' command -v rsync
  probe 'flock' '' command -v flock
  probe 'podman' '' command -v podman
  if command -v podman >/dev/null 2>&1; then
    probe "imagen Podman $linux_image" '' podman image exists "$linux_image"
  fi
  probe 'Java (JAVA_HOME)' ": $java_home" test -x "$java_home/bin/java"
  probe 'SDK Android' ": $android_home" test -d "$android_home/platforms"
  probe 'NDK Android' ": $ndk_home" test -f "$ndk_home/source.properties"
  probe 'apksigner' ": $apksigner" test -x "$apksigner"
  probe 'aapt2' ": $aapt2" test -x "$aapt2"
  probe 'unzip' '' command -v unzip

  if (( missing == 0 )); then
    printf '\nTodo listo para compilar AppImage y APK.\n'
  else
    printf '\n%d requisito(s) pendientes (cada uno solo afecta al paquete que lo usa).\n' "$missing"
  fi
}

target=${1:-all}
[[ $# -le 1 ]] || { usage >&2; exit 2; }
case "$target" in
  all|appimage|apk|--check) ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
root=$PWD
output="$root/out/releases"
cache="$root/out/.build-cache"
linux_image=${MINERVA_LINUX_IMAGE:-localhost/minerva-wry-linux:latest}
config='{"build":{"beforeBuildCommand":""}}'
logo="$root/Minerva (log).png"

version=$(node <<'NODE'
const tauri = require("./src-tauri/tauri.conf.json");
const app = require("./package.json");
const lock = require("./package-lock.json");
if ([app.version, lock.version, lock.packages[""].version].some((value) => value !== tauri.version)) {
  console.error("La versión de Tauri debe coincidir con package.json y package-lock.json.");
  process.exit(1);
}
console.log(tauri.version);
NODE
)
cargo_version=$(awk -F'"' '/^\[package\]$/ {active=1; next} /^\[/ {active=0} active && /^version *=/ {print $2; exit}' src-tauri/Cargo.toml)
[[ "$cargo_version" == "$version" ]] || fail "La versión de Cargo debe coincidir con la de Tauri."
printf 'Minerva %s\n' "$version"
appimage_name="Minerva_${version}_amd64.AppImage"
apk_name="Minerva_${version}_arm64-v8a.apk"
if [[ "$target" == --check ]]; then
  printf 'Paquetes previstos\n  %s\n  %s\n' "$output/$appimage_name" "$output/$apk_name"
  report_requisites
  exit 0
fi

if [[ "$target" != apk ]]; then
  appimage_runtime="$cache/appimage-runtime-x86_64"
  runtime_sha256=617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46
  if [[ ! -s "$appimage_runtime" ]]; then
    command -v curl >/dev/null || fail "Falta curl para descargar el runtime de AppImage."
    curl -fL --retry 2 --connect-timeout 15 \
      https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64 \
      -o "$appimage_runtime.tmp"
    printf '%s  %s\n' "$runtime_sha256" "$appimage_runtime.tmp" | sha256sum -c - >/dev/null || fail "La suma del runtime de AppImage no coincide."
    mv -f -- "$appimage_runtime.tmp" "$appimage_runtime"
  fi
  printf '%s  %s\n' "$runtime_sha256" "$appimage_runtime" | sha256sum -c - >/dev/null || fail "La suma del runtime de AppImage no coincide."
  [[ $(uname -m) == x86_64 ]] || fail "El AppImage requiere un host Linux x86_64."
  command -v rsync >/dev/null || fail "Falta rsync."
  command -v podman >/dev/null || fail "Falta Podman."
  podman image exists "$linux_image" || fail "No está disponible la imagen local $linux_image."
fi

if [[ "$target" != appimage ]]; then
  export JAVA_HOME=${JAVA_HOME:-"$HOME/.jdks/jbr-21.0.11"}
  export ANDROID_HOME=${ANDROID_HOME:-"${ANDROID_SDK_ROOT:-"$HOME/Android/Sdk"}"}
  export ANDROID_SDK_ROOT="$ANDROID_HOME"
  export NDK_HOME=${NDK_HOME:-"${ANDROID_NDK_HOME:-"$ANDROID_HOME/ndk/28.2.13676358"}"}
  export ANDROID_NDK_HOME="$NDK_HOME"
  export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
  apksigner=${MINERVA_APKSIGNER:-"$ANDROID_HOME/build-tools/36.0.0/apksigner"}
  aapt2=${MINERVA_AAPT2:-"$(dirname -- "$apksigner")/aapt2"}
  [[ -x "$JAVA_HOME/bin/java" ]] || fail "No se encontró Java en JAVA_HOME."
  [[ -d "$ANDROID_HOME/platforms" ]] || fail "No se encontró el SDK en ANDROID_HOME."
  [[ -f "$NDK_HOME/source.properties" ]] || fail "No se encontró el NDK en NDK_HOME."
  [[ -x "$apksigner" ]] || fail "No se encontró apksigner. Puedes indicar MINERVA_APKSIGNER."
  [[ -x "$aapt2" ]] || fail "No se encontró aapt2. Puedes indicar MINERVA_AAPT2."
  command -v unzip >/dev/null || fail "Falta unzip."
fi

mkdir -p "$output" "$cache"
exec 9>"$cache/releases.lock"
flock -n 9 || fail "Ya hay otra compilación de Minerva en curso."

# Sincroniza los recursos de marca antes de cualquier compilación. Android recibe
# iconos con alfa en todas las densidades; Tauri usa el icono de alta resolución.
command -v python3 >/dev/null || fail "Falta python3 para preparar los iconos."
python3 - "$logo" "$root" "$target" <<'PY'
from pathlib import Path
import sys
try:
    from PIL import Image
except ImportError:
    raise SystemExit("Falta Pillow (python3-pil) para preparar los iconos.")

source_path, root_path, target = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
if not source_path.is_file():
    raise SystemExit(f"No se encontró el logo fuente: {source_path}")
logo = Image.open(source_path).convert("RGBA")
if logo.size != (1254, 1254):
    raise SystemExit(f"El logo fuente debe ser 1254x1254; se encontró {logo.size}.")
root = root_path
logo.save(root / "public/minerva-logo.png", optimize=True)
icons = root / "src-tauri/icons"
logo.save(icons / "icon.png", optimize=True)
if target != "appimage":
    for density, pixels in (("mdpi",108),("hdpi",162),("xhdpi",216),("xxhdpi",324),("xxxhdpi",432)):
        folder = root / "src-tauri/gen/android/app/src/main/res" / f"mipmap-{density}"
        scaled = logo.resize((pixels,pixels), Image.Resampling.LANCZOS)
        for name in ("ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"):
            scaled.save(folder / name, optimize=True)
print(f"Logo preparado: {source_path} ({logo.width}x{logo.height}, RGBA)")
PY

if [[ ! -x node_modules/.bin/tauri || ! -x node_modules/.bin/vite ]]; then
  npm ci --no-audit --no-fund
fi

# Publica cada paquete verificado mediante un renombrado en el mismo directorio.
pending=$(mktemp -d "$output/.pending.XXXXXX")
trap 'rm -rf -- "$pending"' EXIT

# Publica el paquete ya verificado y deja su SHA-256 junto al artefacto.
publish() {
  local staged=$1 name=$2
  mv -f -- "$staged" "$output/$name"
  ( cd "$output" && sha256sum -- "$name" >"$name.sha256" )
  if [[ -d "$root/github/.git" ]]; then
    mkdir -p "$root/github/out/releases"
    cp -f -- "$output/$name" "$output/$name.sha256" "$root/github/out/releases/"
  fi
  printf 'SHA-256 %s  %s\n' "$(cut -d' ' -f1 "$output/$name.sha256")" "$output/$name"
}

# El clon GitHub anidado conserva su historial, pero recibe el mismo código y
# configuración que se empaquetan desde este directorio.
sync_github_source() {
  local destination="$root/github"
  [[ -d "$destination/.git" ]] || return 0
  rsync -a --delete "$root/src/" "$destination/src/"
  rsync -a --delete "$root/src-tauri/src/" "$destination/src-tauri/src/"
  rsync -a --delete "$root/src-tauri/capabilities/" "$destination/src-tauri/capabilities/"
  rsync -a --delete "$root/public/" "$destination/public/"
  rsync -a --delete "$root/src-tauri/icons/" "$destination/src-tauri/icons/"
  cp -f -- "$root/package.json" "$root/package-lock.json" "$root/index.html" "$destination/"
  cp -f -- "$root/src-tauri/Cargo.toml" "$root/src-tauri/Cargo.lock" "$root/src-tauri/tauri.conf.json" "$destination/src-tauri/"
  for file in vite.config.ts tsconfig.json tsconfig.test.json; do
    [[ ! -f "$root/$file" ]] || cp -f -- "$root/$file" "$destination/$file"
  done
  cp -f -- "$root/scripts/build-releases.sh" "$destination/scripts/build-releases.sh"
  printf 'Código sincronizado en %s\n' "$destination"
}

printf '\n== Interfaz compartida ==\n'
npm run build

# Android requiere que versionCode aumente incluso cuando se reconstruye la
# misma versionName para corregir un paquete ya publicado.
if [[ "$target" != appimage ]]; then
  android_config="src-tauri/tauri.conf.json"
  previous_code=0
  shopt -s nullglob
  previous_apks=("$output"/Minerva_*_arm64-v8a.apk)
  if (( ${#previous_apks[@]} )); then
    previous=$(printf '%s\n' "${previous_apks[@]}" | sort -V | tail -n 1)
    previous_code=$("$aapt2" dump badging "$previous" | sed -n "s/.*versionCode='\\([0-9]*\\)'.*/\\1/p" | head -n 1)
  fi
  if [[ -z "$previous_code" || "$previous_code" == 0 ]]; then
    next_code=$(node -e 'const [major, minor, patch] = process.argv[1].split(".").map(Number); console.log(major * 1000000 + minor * 1000 + patch)' "$version")
  else
    next_code=$((previous_code + 1))
  fi
  node - "$android_config" "$next_code" <<'NODE'
const fs = require("node:fs");
const [file, code] = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(file, "utf8"));
config.bundle ??= {};
config.bundle.android ??= {};
config.bundle.android.versionCode = Number(code);
fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
NODE
  printf 'Android versionName %s, versionCode %s\n' "$version" "$next_code"
fi

sync_github_source

if [[ "$target" != apk ]]; then
  printf '\n== AppImage x86_64 ==\n'
  linux="$cache/linux-x86_64"
  mkdir -p "$linux"/{dist,node_modules,src-tauri,home,cargo}
  cp package.json package-lock.json "$linux/"
  rsync -a --delete dist/ "$linux/dist/"
  rsync -a --delete node_modules/ "$linux/node_modules/"
  rsync -a --delete --exclude=/target/ --exclude=/gen/ src-tauri/ "$linux/src-tauri/"

  podman run --rm --pull=never --userns=keep-id --cap-drop=all \
    --security-opt=no-new-privileges -v "$linux:/work:Z" \
    -v "$appimage_runtime:/work/appimage-runtime:ro,Z" -w /work \
    -e HOME=/work/home -e CARGO_HOME=/work/cargo \
    -e APPIMAGETOOL_RUNTIME_FILE=/work/appimage-runtime \
    -e "CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-3}" -e APPIMAGE_EXTRACT_AND_RUN=1 \
    "$linux_image" npm run tauri -- build --ci --bundles appimage --config "$config"

  name="$appimage_name"
  install -m 755 "$linux/src-tauri/target/release/bundle/appimage/$name" "$pending/$name"
  "$pending/$name" --appimage-version
  publish "$pending/$name" "$name"
  printf 'AppImage verificado: %s\n' "$output/$name"
fi

if [[ "$target" != appimage ]]; then
  printf '\n== APK ARM64 ==\n'
  npm run android:build -- --ci --apk --config "$config"

  name="$apk_name"
  apk="src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk"
  install -m 644 "$apk" "$pending/$name"
  badging=$("$aapt2" dump badging "$pending/$name")
  manifest=${badging%%$'\n'*}
  identifier=$(node -p "require('./src-tauri/tauri.conf.json').identifier")
  [[ "$manifest" == "package: name='$identifier' "* && "$manifest" == *" versionName='$version' "* ]] ||
    fail "El identificador o la versión del APK generado difieren de la configuración."
  abis=$(unzip -Z1 "$pending/$name" | awk -F/ '$1 == "lib" && $NF ~ /\.so$/ {print $2}' | sort -u)
  [[ "$abis" == arm64-v8a ]] || fail "El APK generado no contiene exclusivamente bibliotecas ARM64."

  signer_digests() {
    "$apksigner" verify --print-certs "$1" |
      awk '/^Signer #[0-9]+ certificate SHA-256 digest:/ {print $NF}' | sort -u
  }

  new_signers=$(signer_digests "$pending/$name")
  [[ -n "$new_signers" ]] || fail "No se encontró un certificado válido en el APK."
  shopt -s nullglob
  previous_apks=("$output"/Minerva_*_arm64-v8a.apk)
  if (( ${#previous_apks[@]} )); then
    previous=$(printf '%s\n' "${previous_apks[@]}" | sort -V | tail -n 1)
    [[ "$new_signers" == "$(signer_digests "$previous")" ]] ||
      fail "La firma del APK difiere de la versión anterior. Se conservó el paquete previo."
    # Un versionCode menor o igual obligaría a desinstalar (y perder datos)
    # al instalar el paquete como actualización.
    previous_code=$("$aapt2" dump badging "$previous" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -n 1)
    new_code=$("$aapt2" dump badging "$pending/$name" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -n 1)
    [[ -n "$previous_code" && -n "$new_code" ]] || fail "No se pudo leer el versionCode del APK."
    (( new_code > previous_code )) ||
      fail "El versionCode ($new_code) debe ser mayor que el de la versión anterior ($previous_code) para actualizar sin desinstalar."
  fi

  publish "$pending/$name" "$name"
  printf 'APK verificado: %s\n' "$output/$name"
fi
