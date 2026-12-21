#!/usr/bin/env bash
set -euo pipefail
umask 077
sfbb_scripts=$(cd "$(dirname "$0")" && pwd)
source "$sfbb_scripts/lib/runtime.sh"
[[ $# -eq 2 ]] || sfbb_die 'Usage: scripts/deploy-release.sh <archive-path> <commit-prefix>'
sfbb_tag "$2"
sfbb_need python3; sfbb_need docker
[[ $(uname -m) == aarch64 || $(uname -m) == arm64 ]] || sfbb_die 'Deployment requires a 64-bit ARM host.'
sfbb_init
export SFBB_RELEASE_TAG=$2
sfbb_manifest="$1.manifest.json"
# Print how long each part takes, so slow steps on the Pi are easy to spot.
sfbb_mark_start=$SECONDS
sfbb_mark() { printf 'sfbb: %s took %ss.\n' "$1" $((SECONDS - sfbb_mark_start)); sfbb_mark_start=$SECONDS; }
python3 "$sfbb_scripts/lib/release.py" verify "$1" "$2"
sfbb_mark 'Checking the archive checksum'
[[ -x "$SFBB_ROOT/scripts/backup.sh" ]] || sfbb_die 'Install and verify Stage 12 backup scripts before deployment.'
[[ -f "$SFBB_ROOT/deploy/compose.yaml" && -d "$SFBB_ROOT/data" ]] || sfbb_die 'Install deployment files and prepare the private data directory first.'
sfbb_private_env
# A single deployment/backup/restore may operate on this data directory at once.
sfbb_lock="$SFBB_ROOT/.operation-lock"
mkdir "$sfbb_lock" 2>/dev/null || sfbb_die 'Another operation is running; inspect .operation-lock before retrying.'
trap 'rmdir "$sfbb_lock"' EXIT
# compose.yaml's health check uses start_interval, which needs Docker Engine 25
# (API 1.44). Check now, before anything is stopped.
sfbb_api=$(docker version --format '{{.Server.APIVersion}}' 2>/dev/null || true)
python3 -c 'import sys; v=tuple(int(x) for x in sys.argv[1].split(".")); sys.exit(0 if v>=(1,44) else 1)' "$sfbb_api" 2>/dev/null \
  || sfbb_die "Docker Engine 25 or later is needed (API 1.44; found '${sfbb_api:-unknown}'). Nothing was stopped."
# Load and verify the candidate images while the current release keeps serving,
# so the site is only down for the backup, migration and startup. Loading only
# adds images under this release's own tags: it opens no listener, changes no
# data and leaves the active release's images in place, so the backup below
# still runs with the active maintenance image. A bad archive now fails here,
# before anything is stopped. Redeploying the active tag would retag the
# images the backup needs, so that case keeps the old order: back up, then load.
sfbb_active_tag=''
if [[ -f "$SFBB_ROOT/active-release.json" ]]; then
  sfbb_active_tag=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("releaseTag",""))' "$SFBB_ROOT/active-release.json" 2>/dev/null || true)
fi
sfbb_load_later=0
[[ "$sfbb_active_tag" != "$2" ]] || sfbb_load_later=1
sfbb_load() {
  docker load --input "$1"
  python3 "$sfbb_scripts/lib/release.py" images "$sfbb_manifest"
}
if [[ "$sfbb_load_later" == 0 ]]; then
  printf 'Loading release %s while the current release keeps serving...\n' "$2"
  sfbb_load "$1"
  sfbb_mark 'Loading the images (site still up)'
  # docker load returns before the SD card has finished writing the images.
  # Wait for that here, while the site is still up, so stopping the app and
  # the backup don't queue behind it.
  sync
  sfbb_mark 'Writing the images to disk (site still up)'
fi
# Stop before taking the backup so no write can slip between backup and migration.
# Stage 12 backup detects an already stopped app and leaves it stopped.
sfbb_down_start=$SECONDS
sfbb_compose stop app
sfbb_mark 'Stopping the app'
SFBB_OPERATION_LOCK_HELD=1 "$SFBB_ROOT/scripts/backup.sh" "$SFBB_ROOT/backups"
sfbb_mark 'Backing up the data'
if [[ "$sfbb_load_later" == 1 ]]; then
  printf 'Loading release %s...\n' "$2"
  sfbb_load "$1"
  sfbb_mark 'Loading the images'
fi
if ! sfbb_compose run --rm --no-deps migrate; then
  sfbb_die 'Migration failed; app remains stopped. Retain the backup and previous release. Follow BACKUP-RESTORE.md; never start an older image against the changed database.'
fi
sfbb_mark 'Migrating the database'
if ! sfbb_compose up -d --no-deps --wait --wait-timeout 90 app; then
  sfbb_compose stop app || true
  sfbb_die 'Health check failed; app is stopped. Inspect private container logs and follow BACKUP-RESTORE.md. No automatic rollback was attempted.'
fi
sfbb_mark 'Starting the app and waiting for health'
printf 'sfbb: The site was down for %ss.\n' $((SECONDS - sfbb_down_start))
cp "$sfbb_manifest" "$SFBB_ROOT/active-release.json.pending"
mv "$SFBB_ROOT/active-release.json.pending" "$SFBB_ROOT/active-release.json"
printf 'Release %s is healthy on the loopback listener. Complete the HTTPS domain acceptance checks.\n' "$2"
