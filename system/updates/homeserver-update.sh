#!/usr/bin/env bash
# Jobs for the dashboard's Updates page (#updates), run as root by homeserver-update.service: when the updates
# container leaves a request in /run/homeserver-update (homeserver-update.path), and every morning from
# homeserver-update.timer with no request, which is a check only. README.md lists the jobs and their checks.
# A request is an empty file named after a job. Only names are ever looked at, never what's in a file. Everything
# in the folder is deleted; a name that isn't a job runs nothing. One job per run, and systemd never runs two.
# Installed as a root-owned copy at /usr/local/sbin/homeserver-update, so nothing myserver or a container can
# write ever runs as root. Reinstall after changing this file (README.md, Install).
# Abort a run (apt finishes by itself first): sudo systemctl kill --kill-whom=main homeserver-update.service
set -euo pipefail

ROOT=${HOMESERVER_UPDATE_TEST_ROOT:-}   # tests only (test_homeserver_update.py): systemd gives the unit a clean environment
SPOOL=$ROOT/run/homeserver-update       # requests: its own tiny tmpfs, owned by the updates container's uid (fstab.line)
STATE=$ROOT/var/lib/homeserver-update   # StateDirectory=: step, <job>.last, pending, apps, held (health-status reads them)
REBOOT=$ROOT/run/reboot-required
REPO=$ROOT/home/myserver/homeserver
JOBS=(all system apps check reboot)     # with several requests, the first of these runs and the rest are dropped
# Moving tags, refreshed by "apps" as their READMEs' Updating sections say. Everything else is pinned or built
# here, and updated by hand. The dashboard goes last: recreating it drops this page for a moment.
APP_DIRS=(whoami jellyfin dashboard)
# No prompts; config files edited here keep the local copy; needrestart restarts what needs it (never Docker,
# and never this job: RefuseManualStop= in the unit).
export DEBIAN_FRONTEND=noninteractive UCF_FORCE_CONFFOLD=1 NEEDRESTART_MODE=a
APT=(-q -o DPkg::Lock::Timeout=600)     # the upgrade waits up to 10 min for unattended-upgrades to finish

# The request: names only (the glob never opens a file). A plain file counts; a symlink is never followed.
shopt -s nullglob dotglob
queued=("$SPOOL"/*)
shopt -u nullglob dotglob
job=
for j in "${JOBS[@]}"; do
  for q in "${queued[@]}"; do
    if [[ $q == "$SPOOL/$j" && ! -L $q && -f $q ]]; then job=$j; break 2; fi
  done
done
if ((${#queued[@]})); then rm -rf -- "${queued[@]}"; fi   # rm removes a symlink itself, never what it points to
if [[ -z $job ]]; then
  # Junk alone runs nothing and exits 0: otherwise it would start a check, and quick failures hit systemd's start limit.
  if ((${#queued[@]})); then echo "Ignored ${#queued[@]} file(s) in $SPOOL: no job name among them"; exit 0; fi
  job=check   # no request: the morning timer
fi
echo "== job: $job"

started=$(date +%s)
step() {   # what the page shows: a fixed name from this file, never anything from a request or a command
  echo "== $1"
  printf '%s %s\n' "$job" "$1" > "$STATE/step"
  systemctl start --no-block health-status.service || true
}
finish() {
  local rc=$?
  printf '%s %s %s\n' "$rc" "$started" "$(cut -d' ' -f2- "$STATE/step" 2>/dev/null)" > "$STATE/$job.last"
  rm -f "$STATE/step"   # so a step file left over always means "interrupted" (killed, or a power cut)
  systemctl start --no-block health-status.service || true
  exit "$rc"
}
trap finish EXIT
trap 'exit 143' TERM   # as backup.sh: without it a stopped run would record exit 0

as_user() { runuser -u myserver -- env HOME=/home/myserver "$@"; }   # Docker steps run as myserver, as the READMEs do
compose() { local dir=$1; shift; (cd "$REPO/$dir" && as_user docker compose "$@"); }
free_mb() { df -Pm "$1" | awk 'NR == 2 { n = $4 + 0 } END { print n + 0 }'; }   # 0 if df can't tell: refuse
running_names() { docker ps --format '{{.Names}}' | sort; }
# As backup.sh: a stopping Docker waits 90 s, and the game's save can take longer.
save_game() { step zomboid; docker exec zomboid python3 /app/supervisor.py save >/dev/null 2>&1 || true; }

# Every job first: never during a backup (backup.sh pauses five containers and unpauses them by name), and no 03:30
# backup starting halfway through. The unit's ExecStopPost starts the timer again however this ends (the held file
# says to); Persistent=true then catches up a missed run. Then free space: a full /boot breaks a kernel install
# halfway, on a headless machine, and a full / stops every app.
prepare() {
  step backup
  if systemctl is-active --quiet restic-backup.timer; then
    touch "$STATE/held"
    systemctl stop restic-backup.timer
  fi
  # Not is-active: it says no while a oneshot service runs ("activating").
  case $(systemctl show -P ActiveState restic-backup.service) in
    activating | active | deactivating | reloading) echo 'A backup is running: try again when it has finished.'; exit 75 ;;
  esac
  step space
  if (($(free_mb /) < 2048 || $(free_mb /boot) < 300)); then
    echo 'Not enough free space: 2 GB on / and 300 MB on /boot are needed.'
    exit 65
  fi
}

# Caddy, Authelia and the dashboard start with whatever is on disk when Docker or the server restarts, so a bad
# file would take every site down. Checked as their READMEs do: a fresh container sees each file as it is now.
validate() {
  step configs
  compose proxy run -T --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  compose authelia run -T --rm --no-deps authelia authelia config validate
  compose dashboard run -T --rm --no-deps dashboard caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
}

# dpkg never waits for a lock, and apt-get update doesn't wait for the lists' lock (DPkg::Lock::Timeout covers only
# apt's own installs): while apt's daily jobs hold them, try for 5 minutes.
retry() {
  local i
  for i in {1..10}; do
    "$@" && return 0
    sleep 30
  done
  return 1
}
apt_update() { retry apt-get "${APT[@]}" update; }

# Does container $1 run an older image than its tag now names (a pull already made)? Can't tell: yes.
# Explicit templates only: inspect's default output includes the environment, which can hold secrets.
waiting() {
  local ref running tagged
  ref=$(docker container inspect --format '{{.Config.Image}}' "$1") &&
    running=$(docker container inspect --format '{{.Image}}' "$1") &&
    tagged=$(docker image inspect --format '{{.Id}}' "$ref") || return 0
  [[ $running != "$tagged" ]]
}

# 1 if Docker Hub has a newer build of image $2 than container $1 runs, 0 if not, ? if it didn't answer. Never
# downloads it: a pulled image would go live at any later "docker compose up -d", skipping Jellyfin's backup.
newer() {
  local digest
  digest=$(as_user timeout 60 docker buildx imagetools inspect "$2" | awk '$1 == "Digest:" { print $2; exit }') || true
  if [[ $digest != sha256:* ]]; then echo '?'; return; fi
  if docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' \
    "$(docker container inspect --format '{{.Image}}' "$1")" | grep -qF "@$digest"; then echo 0; else echo 1; fi
}

# What the page lists: apt's would-be installs (its whole simulated run), and each moving-tag container.
list() {
  step listing
  apt-get -s -o Debug::NoLocking=1 --with-new-pkgs upgrade > "$STATE/pending.new"
  mv "$STATE/pending.new" "$STATE/pending"
  local dir c ref
  for dir in "${APP_DIRS[@]}"; do
    for c in $(compose "$dir" ps -q 2>/dev/null); do
      ref=$(docker container inspect --format '{{.Config.Image}}' "$c")
      printf '%s\t%s\t%s\n' "$(docker container inspect --format '{{.Name}}' "$c" | tr -d /)" "$ref" "$(newer "$c" "$ref")"
    done
  done > "$STATE/apps.new"
  mv "$STATE/apps.new" "$STATE/apps"
}

install_system() {
  validate
  save_game
  local before missing i
  before=$(running_names || true)   # Docker already broken: nothing to wait for
  step apt
  retry dpkg --configure -a   # finishes an install a power cut interrupted
  apt_update
  # Never full-upgrade or autoremove; --with-new-pkgs lets new kernels in. --no-remove: if apt (3's new solver can)
  # wants to remove a package, it stops instead. Anything apt keeps back is left for SSH.
  apt-get "${APT[@]}" -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold --no-remove --with-new-pkgs upgrade
  "$ROOT/usr/lib/update-notifier/update-motd-updates-available" --force || true   # Home's count, straight away
  # A Docker update restarts every app: the ones running before must all be running again within 3 minutes.
  step apps-back
  for i in {1..36}; do
    missing=$(comm -23 <(printf '%s\n' "$before") <(running_names || true))
    if [[ -z $missing ]]; then return 0; fi
    sleep 5
  done
  echo "Not running again: $(tr '\n' ' ' <<< "$missing")(README.md, Rolling back)"
  exit 69
}

refresh_apps() {
  local dir
  for dir in "${APP_DIRS[@]}"; do
    # Never start an app that isn't deployed or was stopped on purpose (a server without Jellyfin set up can't even
    # run compose there: no jellyfin/.env). errexit ignores a failing substitution inside [[ ]].
    [[ -n $(compose "$dir" ps -q 2>/dev/null) ]] || { echo "$dir: not running here, skipped"; continue; }
    step "pull $dir"
    compose "$dir" pull --quiet --ignore-buildable   # never a homeserver/* image from Docker Hub (those are built here)
    if [[ $dir == jellyfin ]] && waiting jellyfin; then
      step jellyfin-backup   # a new build can upgrade its database: only a restore undoes that
      systemctl start restic-backup.service
    fi
    if [[ $dir == dashboard ]]; then
      step dashboard-config   # its config, checked by the Caddy build just pulled
      compose dashboard run -T --rm --no-deps dashboard caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
    fi
    step "restart $dir"
    compose "$dir" images   # the image IDs running now, in the journal: what a rollback goes back to
    compose "$dir" up -d    # recreates only containers whose image (or compose.yaml) changed
  done
}

job_check() { prepare; step apt-update; apt_update; list; }
job_system() { prepare; install_system; list; }
job_apps() { prepare; refresh_apps; list; }
job_all() { prepare; install_system; refresh_apps; list; }   # one job: if the system part fails, the apps are left alone

job_reboot() {
  step reboot-needed
  [[ -e $REBOOT ]] || exit 64   # only when Ubuntu asks; the flag is gone after the restart, so a request can't loop
  prepare
  validate
  retry dpkg --configure -a   # waits for any apt run (over SSH, or the daily jobs) and finishes an interrupted one
  save_game                   # then the world is saved just before the restart
  step restarting
  trap - EXIT TERM   # recorded here: systemd stops this script any moment now
  printf '0 %s restarting\n' "$started" > "$STATE/reboot.last"
  rm -f "$STATE/step"
  systemctl start --no-block health-status.service || true
  systemctl reboot || { rc=$?; printf '%s %s restarting\n' "$rc" "$started" > "$STATE/reboot.last"; exit "$rc"; }
}

"job_$job"
