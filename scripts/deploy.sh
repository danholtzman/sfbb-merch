#!/usr/bin/env bash
# One-step app update, run from the Mac: publish main, build the release,
# check the Pi's env keys, copy everything over, deploy, confirm health,
# and remove old releases and backups on the Pi and the Mac.
#
#   scripts/deploy.sh
#
# The Pi's SSH destination comes from PI_SSH_DEST, or from the Git-ignored
# .deploy-target file in the repository root. The first run asks for it and
# saves it there. Written for the macOS system bash (3.2).
set -euo pipefail
umask 077
sfbb_source=$(cd "$(dirname "$0")/.." && pwd)
source "$sfbb_source/scripts/lib/runtime.sh"
[[ $# -eq 0 ]] || sfbb_die 'Usage: scripts/deploy.sh (set PI_SSH_DEST or .deploy-target for the Pi).'
sfbb_need git; sfbb_need ssh; sfbb_need scp; sfbb_need python3; sfbb_need docker
# Each step prints how long it took, and the end of the run lists them all.
sfbb_step_name=''; sfbb_step_start=$SECONDS; sfbb_run_start=$SECONDS; sfbb_timings=''
sfbb_duration() { if (( $1 >= 60 )); then printf '%dm %02ds' $(($1 / 60)) $(($1 % 60)); else printf '%ds' "$1"; fi; }
sfbb_step_done() {
  [[ -n "$sfbb_step_name" ]] || return 0
  sfbb_took=$(sfbb_duration $((SECONDS - sfbb_step_start)))
  printf '    Took %s.\n' "$sfbb_took"
  sfbb_timings+=$(printf '  %-9s %s' "$sfbb_took" "$sfbb_step_name")$'\n'
  sfbb_step_name=''
}
sfbb_step() { sfbb_step_done; sfbb_step_name=$*; sfbb_step_start=$SECONDS; printf '\n==> %s\n' "$*"; }
cd "$sfbb_source"

# The Pi's SSH destination, remembered between runs.
sfbb_target_file="$sfbb_source/.deploy-target"
sfbb_dest=${PI_SSH_DEST:-}
if [[ -z "$sfbb_dest" && -f "$sfbb_target_file" ]]; then
  sfbb_dest=$(sed -n '1s/[[:space:]]*$//p' "$sfbb_target_file")
fi
if [[ -z "$sfbb_dest" ]]; then
  [[ -t 0 ]] || sfbb_die 'Set PI_SSH_DEST (for example me@my-pi) or write it to .deploy-target.'
  printf 'SSH destination of the Pi (for example me@my-pi): '
  read -r sfbb_dest
  [[ -n "$sfbb_dest" ]] || sfbb_die 'No SSH destination given.'
  printf '%s\n' "$sfbb_dest" > "$sfbb_target_file"
  printf 'Saved to .deploy-target for next time.\n'
fi
[[ "$sfbb_dest" =~ ^[A-Za-z0-9._@:-]+$ && "$sfbb_dest" != -* ]] || sfbb_die 'The SSH destination looks wrong; use a form like me@my-pi.'

sfbb_root=${SFBB_REMOTE_ROOT:-/srv/sfbb-merch}
[[ "$sfbb_root" =~ ^/[A-Za-z0-9._/-]+$ ]] || sfbb_die 'SFBB_REMOTE_ROOT must be a plain absolute path.'
sfbb_remote_env=''
if [[ "$sfbb_root" != /srv/sfbb-merch ]]; then
  # An alternate root is only for rehearsals and needs its own Compose project.
  [[ "${SFBB_COMPOSE_PROJECT:-}" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || sfbb_die 'Set a distinct SFBB_COMPOSE_PROJECT for an alternate SFBB_REMOTE_ROOT.'
  sfbb_remote_env="SFBB_ROOT=$sfbb_root SFBB_COMPOSE_PROJECT=$SFBB_COMPOSE_PROJECT "
fi

# Reuse one SSH connection, so a password or passphrase is asked for at most once.
sfbb_tmp=$(mktemp -d /tmp/sfbb-deploy.XXXXXX)
sfbb_ssh_opts=(-o ControlMaster=auto -o "ControlPath=$sfbb_tmp/%C" -o ControlPersist=120)
sfbb_cleanup() { ssh "${sfbb_ssh_opts[@]}" -O exit "$sfbb_dest" >/dev/null 2>&1 || true; rm -rf "$sfbb_tmp"; }
trap sfbb_cleanup EXIT
sfbb_ssh() { ssh "${sfbb_ssh_opts[@]}" "$sfbb_dest" "$@"; }

sfbb_step "Checking the Pi at $sfbb_dest"
sfbb_ssh "test -d '$sfbb_root' && test -f '$sfbb_root/.env'" \
  || sfbb_die "Cannot reach $sfbb_root/.env on $sfbb_dest. Check the SSH destination and the Pi setup in docs/DEPLOYMENT.md."

sfbb_step 'Publishing main'
[[ -z $(git status --porcelain) ]] || sfbb_die 'Commit or stash your changes first: the release source must be clean.'
if [[ $(git rev-parse --abbrev-ref HEAD) != main ]]; then
  printf 'Switching from %s to main.\n' "$(git rev-parse --abbrev-ref HEAD)"
  git checkout main
fi
git pull --ff-only origin main
git push origin main
[[ -z $(git status --porcelain) ]] || sfbb_die 'The working tree changed during the pull; check git status.'
sfbb_tag=$(git rev-parse --short=12 HEAD)
printf 'Deploying %s: %s\n' "$sfbb_tag" "$(git log -1 --format=%s)"

sfbb_step 'Checking the Pi env file for new keys'
sfbb_keys() { sed -n 's/^[[:space:]]*\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' | sort -u; }
sfbb_keys < "$sfbb_source/deploy/.env.example" > "$sfbb_tmp/wanted"
# Only key names leave the Pi, never values.
sfbb_ssh "sed -n 's/^[[:space:]]*\\([A-Za-z_][A-Za-z0-9_]*\\)=.*/\\1/p' '$sfbb_root/.env'" | sort -u > "$sfbb_tmp/present"
sfbb_missing=$(comm -23 "$sfbb_tmp/wanted" "$sfbb_tmp/present")
if [[ -n "$sfbb_missing" ]]; then
  printf 'The Pi env file %s/.env is missing these keys from deploy/.env.example:\n' "$sfbb_root" >&2
  printf '  %s\n' $sfbb_missing >&2
  sfbb_die 'Add them to the Pi env file (see the comments in deploy/.env.example), then run scripts/deploy.sh again. Nothing on the Pi was changed.'
fi
printf 'All keys are present.\n'

sfbb_step 'Building the release'
sfbb_out="$sfbb_source/releases/$sfbb_tag"
sfbb_archive="$sfbb_out/sfbb-merch-$sfbb_tag.tar"
if [[ -d "$sfbb_out" ]] && python3 "$sfbb_source/scripts/lib/release.py" verify "$sfbb_archive" "$sfbb_tag" 2>/dev/null; then
  printf 'Release %s is already built and verified; reusing it.\n' "$sfbb_tag"
else
  if [[ -e "$sfbb_out" ]]; then
    # Left by a failed or interrupted build of this same commit; it never verified.
    printf 'Removing an unfinished build in releases/%s.\n' "$sfbb_tag"
    rm -rf "$sfbb_out"
  fi
  "$sfbb_source/scripts/build-release.sh" "$sfbb_tag"
fi

# Migrations this release adds compared with the live one, for the release notes check.
sfbb_ssh "cat '$sfbb_root/active-release.json' 2>/dev/null || true" > "$sfbb_tmp/live.json"
sfbb_new_migrations=$(python3 - "$sfbb_archive.manifest.json" "$sfbb_tmp/live.json" <<'PY'
import json,sys
new=json.load(open(sys.argv[1]))['migrations']
try: live=set(json.load(open(sys.argv[2]))['migrations'])
except (ValueError,KeyError,OSError): live=set()
print('\n'.join(m for m in new if m not in live))
PY
)

sfbb_step 'Copying the release and deployment files to the Pi'
scp "${sfbb_ssh_opts[@]}" "$sfbb_archive" "$sfbb_archive.sha256" "$sfbb_archive.manifest.json" "$sfbb_dest:$sfbb_root/releases/"
scp "${sfbb_ssh_opts[@]}" -r "$sfbb_source/deploy" "$sfbb_source/scripts" "$sfbb_dest:$sfbb_root/"

sfbb_step 'Deploying on the Pi: load, stop, back up, migrate, start, wait for health'
sfbb_tty=()
[[ ! -t 0 ]] || sfbb_tty=(-t)
ssh "${sfbb_ssh_opts[@]}" ${sfbb_tty[@]+"${sfbb_tty[@]}"} "$sfbb_dest" \
  "${sfbb_remote_env}'$sfbb_root/scripts/deploy-release.sh' '$sfbb_root/releases/sfbb-merch-$sfbb_tag.tar' '$sfbb_tag'"

sfbb_step 'Confirming the active release and health'
sfbb_ssh "python3 -c 'import json,sys; m=json.load(open(sys.argv[1])); print(\"Active release:\", m[\"releaseTag\"], m[\"commit\"])' '$sfbb_root/active-release.json' && curl -fsS http://127.0.0.1:3000/api/health && echo"

sfbb_step 'Cleaning up old releases and backups'
# The deploy has already succeeded, so a cleanup problem is only a warning.
# The Pi keeps the live release, the newest 3 releases and the newest 5 backups (see scripts/cleanup.sh).
ssh "${sfbb_ssh_opts[@]}" "$sfbb_dest" "${sfbb_remote_env}'$sfbb_root/scripts/cleanup.sh' --apply" \
  || printf 'sfbb: Cleanup on the Pi did not finish; the new release is still live. Run scripts/cleanup.sh there to retry.\n' >&2
# On the Mac, keep this release and the 2 newest other builds, with their images.
sfbb_keep_local=" $sfbb_tag "
sfbb_local_count=0
while IFS= read -r sfbb_dir; do
  [[ -n "$sfbb_dir" ]] || continue
  sfbb_old=${sfbb_dir##*/}
  [[ "$sfbb_old" =~ ^[a-f0-9]{7,40}$ && "$sfbb_old" != "$sfbb_tag" ]] || continue
  if (( sfbb_local_count < 2 )); then sfbb_local_count=$((sfbb_local_count + 1)); sfbb_keep_local+="$sfbb_old "; continue; fi
  printf 'Removing the old Mac build releases/%s.\n' "$sfbb_old"
  rm -rf -- "$sfbb_dir"
done < <(ls -1dt "$sfbb_source/releases"/*/ 2>/dev/null | sed 's#/$##' || true)
while IFS= read -r sfbb_image; do
  [[ -n "$sfbb_image" ]] || continue
  sfbb_old=${sfbb_image##*:}
  [[ "$sfbb_old" =~ ^[a-f0-9]{7,40}$ && "$sfbb_keep_local" != *" $sfbb_old "* ]] || continue
  docker image rm "$sfbb_image" >/dev/null 2>&1 && printf 'Removed the old Mac image %s.\n' "$sfbb_image" || true
done < <(docker image ls --format '{{.Repository}}:{{.Tag}}' 2>/dev/null | grep -E '^sfbb-merch(-migrate)?:' || true)

sfbb_step_done
printf '\nStep timings (total %s):\n%s' "$(sfbb_duration $((SECONDS - sfbb_run_start)))" "$sfbb_timings"
printf '\nDone. Release %s is live.\n' "$sfbb_tag"
printf 'The backup this deploy made is in %s/backups and is kept: it is the only way to undo a database migration.\n' "$sfbb_root"
if [[ -n "$sfbb_new_migrations" ]]; then
  printf '\nThis release adds these database migrations. Check "Release-specific steps" in docs/DEPLOYMENT.md for each:\n'
  printf '  %s\n' $sfbb_new_migrations
fi
printf 'Then sign in as admin and check the changed screens.\n'
