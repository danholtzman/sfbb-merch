#!/usr/bin/env bash
# Frees space on the Pi by removing old release archives, their loaded Docker
# images, and old backups. Run on the Pi:
#
#   /srv/sfbb-merch/scripts/cleanup.sh            # show what would be removed
#   /srv/sfbb-merch/scripts/cleanup.sh --apply    # remove it
#
# Keeps the live release, the newest SFBB_KEEP_RELEASES releases (default 3)
# and the newest SFBB_KEEP_BACKUPS backups (default 5). Restored-away data
# folders (.previous-data-*) are listed but never removed.
set -euo pipefail
umask 077
sfbb_scripts=$(cd "$(dirname "$0")" && pwd)
source "$sfbb_scripts/lib/runtime.sh"
sfbb_apply=0
case "${1:-}" in
  '') ;;
  --apply) sfbb_apply=1 ;;
  *) sfbb_die 'Usage: scripts/cleanup.sh [--apply]' ;;
esac
[[ $# -le 1 ]] || sfbb_die 'Usage: scripts/cleanup.sh [--apply]'
sfbb_keep_releases=${SFBB_KEEP_RELEASES:-3}
sfbb_keep_backups=${SFBB_KEEP_BACKUPS:-5}
[[ "$sfbb_keep_releases" =~ ^[1-9][0-9]*$ && "$sfbb_keep_backups" =~ ^[1-9][0-9]*$ ]] || sfbb_die 'Keep counts must be whole numbers of at least 1.'
sfbb_init
sfbb_lock_acquire
trap sfbb_lock_release EXIT

sfbb_active=''
if [[ -f "$SFBB_ROOT/active-release.json" ]]; then
  sfbb_active=$(python3 - "$SFBB_ROOT/active-release.json" <<'PY'
import json,sys
print(json.load(open(sys.argv[1]))['releaseTag'])
PY
)
  sfbb_tag "$sfbb_active"
fi

sfbb_freed=0
sfbb_remove() { # path...
  local size
  for path in "$@"; do
    [[ -e "$path" && ! -L "$path" ]] || continue
    size=$(du -sk "$path" | cut -f1); sfbb_freed=$((sfbb_freed + size))
    printf '  remove %s (%s MB)\n' "${path#"$SFBB_ROOT"/}" "$((size / 1024))"
    [[ "$sfbb_apply" == 0 ]] || rm -f -- "$path"
  done
}

# Releases: newest first by archive time; the live one is always kept.
printf 'Releases (keeping the live one%s and the newest %s):\n' "${sfbb_active:+, $sfbb_active,}" "$sfbb_keep_releases"
sfbb_kept=" $sfbb_active "
sfbb_count=0
while IFS= read -r archive; do
  [[ -n "$archive" ]] || continue
  tag=${archive##*/sfbb-merch-}; tag=${tag%.tar}
  [[ "$tag" =~ ^[a-f0-9]{7,40}$ ]] || continue
  if [[ "$tag" == "$sfbb_active" ]]; then printf '  keep   %s (live)\n' "$tag"; continue; fi
  if (( sfbb_count < sfbb_keep_releases )); then
    sfbb_count=$((sfbb_count + 1)); sfbb_kept+="$tag "; printf '  keep   %s\n' "$tag"; continue
  fi
  sfbb_remove "$archive" "$archive.sha256" "$archive.manifest.json"
done < <(ls -1t "$SFBB_ROOT/releases"/sfbb-merch-*.tar 2>/dev/null || true)

# Loaded images whose release is not kept. Only commit-tagged images are touched.
printf 'Docker images:\n'
while IFS= read -r image; do
  [[ -n "$image" ]] || continue
  tag=${image##*:}
  [[ "$tag" =~ ^[a-f0-9]{7,40}$ ]] || continue
  if [[ "$sfbb_kept" == *" $tag "* ]]; then printf '  keep   %s\n' "$image"; continue; fi
  printf '  remove %s\n' "$image"
  if [[ "$sfbb_apply" == 1 ]]; then
    docker image rm "$image" >/dev/null || printf '  (could not remove %s; it may still be in use)\n' "$image" >&2
  fi
done < <(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^sfbb-merch(-migrate)?:' | sort || true)

# Backups: names start with the UTC time, so name order is age order.
printf 'Backups (keeping the newest %s):\n' "$sfbb_keep_backups"
sfbb_count=0
while IFS= read -r backup; do
  [[ -n "$backup" ]] || continue
  if (( sfbb_count < sfbb_keep_backups )); then
    sfbb_count=$((sfbb_count + 1)); printf '  keep   %s\n' "${backup##*/}"; continue
  fi
  sfbb_remove "$backup" "$backup.sha256" "$backup.manifest.json"
done < <(ls -1 "$SFBB_ROOT/backups"/sfbb-backup-*.tar.gz 2>/dev/null | sort -r || true)

for previous in "$SFBB_ROOT"/.previous-data-*; do
  [[ -e "$previous" ]] || continue
  printf 'Note: %s is data kept from an earlier restore (%s). Remove it yourself once you are sure you do not need it.\n' "${previous##*/}" "$(du -sh "$previous" 2>/dev/null | cut -f1)"
done

if [[ "$sfbb_apply" == 1 ]]; then
  printf '\nFreed about %s MB of files, plus the removed images.\n' "$((sfbb_freed / 1024))"
else
  printf '\nThis would free about %s MB of files, plus the images. Nothing was removed; run again with --apply.\n' "$((sfbb_freed / 1024))"
fi
