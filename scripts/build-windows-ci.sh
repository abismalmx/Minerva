#!/usr/bin/env bash
# Descarga y verifica el instalador Windows beta compilado por GitHub Actions
# (workflow windows-beta.yml, runner windows-latest) y lo publica en out/releases.
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd -- "$root"

branch=${1:-$(git branch --show-current)}
workflow=windows-beta.yml
artifact=windows-beta-installer

command -v gh >/dev/null || { echo "Falta gh (GitHub CLI)." >&2; exit 1; }
head_sha=$(git rev-parse HEAD)

run_id=""
echo "Buscando ejecución de $workflow para $branch @ ${head_sha:0:12}..."
for _ in $(seq 1 30); do
  run_id=$(gh run list --workflow "$workflow" --branch "$branch" --limit 30 \
    --json databaseId,headSha \
    --jq ".[] | select(.headSha == \"$head_sha\") | .databaseId" | head -n 1 || true)
  [[ -n "$run_id" ]] && break
  sleep 5
done
if [[ -z "$run_id" ]]; then
  echo "No se encontró ejecución del workflow para $branch @ $head_sha." >&2
  exit 1
fi

repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
echo "Ejecución: https://github.com/$repo/actions/runs/$run_id"

last_status=""
while true; do
  if ! info=$(gh run view "$run_id" --json status,conclusion --jq '[.status, (.conclusion // "")] | @tsv'); then
    sleep 20
    continue
  fi
  IFS=$'\t' read -r status conclusion <<< "$info"
  if [[ "$status" != "$last_status" ]]; then
    echo "Estado: $status${conclusion:+ ($conclusion)}"
    last_status=$status
  fi
  if [[ "$status" == "completed" ]]; then
    break
  fi
  sleep 20
done

if [[ "$conclusion" != "success" ]]; then
  echo "La compilación Windows falló: $conclusion" >&2
  gh run view "$run_id" --log-failed | tail -n 250 >&2 || true
  exit 1
fi

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
gh run download "$run_id" -n "$artifact" -D "$tmp"
mkdir -p out/releases
mapfile -t downloaded < <(find "$tmp" -type f \( -name '*x64-setup.exe' -o -name '*x64-setup.exe.sha256' \))
if (( ${#downloaded[@]} < 2 )); then
  echo "El artefacto descargado no contiene instalador y checksum." >&2
  exit 1
fi
for file in "${downloaded[@]}"; do
  cp -f -- "$file" "out/releases/$(basename -- "$file")"
done
installer=$(find out/releases -maxdepth 1 -type f -name 'Minerva_*x64-setup.exe' | sort | tail -n 1)
if [[ -z "$installer" ]]; then
  echo "No quedó instalador en out/releases." >&2
  exit 1
fi
(cd out/releases && sha256sum -c "$(basename -- "$installer").sha256")
printf 'Instalador Windows: %s\n' "$root/out/releases/$(basename -- "$installer")"
