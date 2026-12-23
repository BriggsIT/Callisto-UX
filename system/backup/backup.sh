#!/usr/bin/env bash
# Nightly off-site backup with restic, run as root by restic-backup.service, which loads
# /etc/restic/restic.env (repository, password file, provider keys).
# Installed as a root-owned copy at /usr/local/sbin/restic-backup, so nothing writable by
# myserver or a container ever runs as root. Reinstall after changing this file.
set -euo pipefail

# The repo holds every service's data/ and secrets; the Docker volumes hold Caddy's certificates.
# Not the media filesystem (/mnt/media, its own drive): Jellyfin's rips and transcodes are too big for
# off-site storage.
# See system/backup/README.md, "The films aren't backed up".
PATHS=(/home/myserver/homeserver /var/lib/docker/volumes)

# Containers with SQLite databases in their data/. They're frozen (docker pause) while restic
# reads, so each database and its -wal/-journal file are copied in one unchanging state, the
# same as after a power cut, which SQLite recovers from on first open. Chosen over docker stop,
# which leaves them down if the server reboots mid-backup (unless-stopped skips containers
# stopped by hand), and over sqlite3 .backup, which needs sqlite3 on the host plus a staging
# copy of each database, with the live files excluded from the backup.
# Add any new service that keeps SQLite. Project Zomboid's world has SQLite files too (players and
# vehicles) next to its map files, and is saved first (below). Jellyfin's is data/data/jellyfin.db.
SQLITE_CONTAINERS=(authelia vaultwarden filebrowser zomboid jellyfin)

frozen=()
thaw() {
  if ((${#frozen[@]})); then docker unpause "${frozen[@]}" >/dev/null; fi
  frozen=()
}

# Unfreeze, then record the outcome for the dashboard's Health section (system/health-status/):
# last-run holds the exit code, and the files' times are when the run ended. /var/lib/restic is
# made by restic-backup.service (StateDirectory). The thaw comes first and can't stop the trap.
finish() {
  local rc=$?
  thaw || rc=1
  echo "$rc" > /var/lib/restic/last-run
  if ((rc == 0)); then touch /var/lib/restic/last-success; fi
  # Dead-man's switch (PING_URL in restic.env, optional): a failed or missing night emails you. Last, so a slow or
  # failed ping changes nothing above; --retry-max-time, so a server's Retry-After can't hold the unit up for long.
  if [[ -n ${PING_URL:-} ]]; then curl -fsS -m 10 --retry 3 --retry-max-time 60 "$PING_URL/$rc" >/dev/null || true; fi
  exit "$rc"
}
trap finish EXIT   # even if the backup fails or the unit is stopped
trap 'exit 143' TERM   # without this, a stopped run would reach finish with $? = 0

# A power cut mid-run leaves a stale lock, and restic doesn't skip stale locks: forget and check
# would then fail every night. This removes only stale locks (dead process on this host, or
# not refreshed for 30 minutes), never a live run's.
restic unlock

# Project Zomboid keeps the world in memory and writes it out bit by bit: have it save everything first
# (supervisor.py waits for the game to say it has finished), then it's frozen with the others. Does
# nothing when the game or its container isn't running.
docker exec zomboid python3 /app/supervisor.py save >/dev/null 2>&1 || true

for c in "${SQLITE_CONTAINERS[@]}"; do
  case $(docker container inspect --format '{{.State.Status}}' "$c" 2>/dev/null) in
    running) frozen+=("$c"); docker pause "$c" >/dev/null ;;
    paused) frozen+=("$c") ;;   # left frozen by an interrupted run: thaw it this time
  esac                          # not deployed yet or stopped by hand: leave it alone
done

# Stremio's streaming cache, FileBrowser's search index and thumbnails, and Project Zomboid's game
# files: large or busy, and rebuilt or downloaded again on demand. Also the game's own zip copies of
# the world, and Jellyfin's own backup zips: the snapshots already keep both. And Jellyfin's subtitles
# and attachments extracted from the rips: made again on demand (stremio/README.md, files/README.md,
# zomboid/README.md, jellyfin/README.md).
restic backup --exclude /home/myserver/homeserver/stremio/data/stremio-cache \
  --exclude /home/myserver/homeserver/files/data/cache \
  --exclude /home/myserver/homeserver/zomboid/data/server \
  --exclude /home/myserver/homeserver/zomboid/data/Zomboid/backups \
  --exclude /home/myserver/homeserver/jellyfin/data/data/backups \
  --exclude /home/myserver/homeserver/jellyfin/data/data/subtitles \
  --exclude /home/myserver/homeserver/jellyfin/data/data/attachments "${PATHS[@]}"
thaw

restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune

# Weekly check, timed from the last one so nights with the server off can't skip it.
# +5 (6 whole days): the timer's random delay can't stretch a week to 8 days.
stamp=/var/lib/restic/last-check
if [[ ! -e $stamp || -n $(find "$stamp" -mtime +5) ]]; then
  restic check
  touch "$stamp"
fi
