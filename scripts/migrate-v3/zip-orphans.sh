#!/usr/bin/env bash
# Build a verified archive of the unattributed files, for the droplet (or any host that has the V3 volume).
#
#   ./scripts/migrate-v3/zip-orphans.sh \
#       data/orphan-unique-files-20261125.txt \
#       data/orphan-unique-sha256-20261125.txt \
#       /var/backups
#
# Every file is hash-checked against the manifest before it is archived, so the archive cannot silently contain a
# different file. Missing or mismatched files are listed and left out. Nothing is deleted or moved.
#
# For the client's "keep 2025 onward" policy, pass data/orphan-2025-plus-<date>.txt as the list instead.
set -euo pipefail

list=${1:?usage: zip-orphans.sh <files.txt> <sha256.txt> [outdir]}
hashes=${2:?usage: zip-orphans.sh <files.txt> <sha256.txt> [outdir]}
outdir=${3:-.}
docsdir=${DOCS_DIR:-/mnt/volume_sgp1_01/aasb/docs}

[[ -d "$docsdir" ]] || { echo "docs dir not found: $docsdir (set DOCS_DIR)" >&2; exit 1; }
[[ -d "$outdir" ]] || { echo "output dir not found: $outdir" >&2; exit 1; }

declare -A want=()
while read -r hash name; do
  hash=${hash%$'\r'}
  name=${name%$'\r'}
  [[ -n "${hash:-}" && -n "${name:-}" ]] || continue
  want["$name"]=$hash
done < "$hashes"

missing=()
mismatch=()
verified=()
while read -r name; do
  name=${name%$'\r'}
  [[ -n "$name" ]] || continue
  src="$docsdir/$name"
  if [[ ! -f "$src" ]]; then
    missing+=("$name")
    continue
  fi
  actual=$(sha256sum "$src" | cut -d' ' -f1)
  if [[ "$actual" != "${want[$name]:-}" ]]; then
    mismatch+=("$name")
    continue
  fi
  verified+=("$name")
done < "$list"

printf 'verified %d · missing %d · mismatch %d\n' "${#verified[@]}" "${#missing[@]}" "${#mismatch[@]}"

if (( ${#verified[@]} == 0 )); then
  echo "nothing verified; no archive written" >&2
  exit 1
fi

outfile="$outdir/orphan-files-$(date +%Y%m%d).tar.gz"
if [[ -e "$outfile" ]]; then
  echo "refusing to overwrite $outfile" >&2
  exit 1
fi

worklist=$(mktemp)
printf '%s\n' "${verified[@]}" > "$worklist"
tar -czf "$outfile" -C "$docsdir" --files-from "$worklist"
rm -f "$worklist"

sha256sum "$outfile" > "$outfile.sha256"
ls -lh "$outfile" "$outfile.sha256"

if (( ${#missing[@]} + ${#mismatch[@]} > 0 )); then
  echo "not archived:" >&2
  printf '  missing  %s\n' "${missing[@]}" >&2
  printf '  mismatch %s\n' "${mismatch[@]}" >&2
fi

echo "done — the archive holds ${#verified[@]} files; nothing on the volume was changed"
