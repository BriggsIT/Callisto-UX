# Updates page jobs

Part of [Callisto](../../README.md). The root side of the dashboard's **Updates** page (`#updates`, [dashboard/README.md](../../dashboard/README.md#updates)): system updates, new builds of the apps on moving tags, and a restart when Ubuntu asks for one, without SSH.

## How it works

- The page's buttons go to `/api/updates/<job>` on `example.com`. The main Caddy lets that through only from Tailscale (`100.64.0.0/10`) and the trusted desktop (`192.168.0.20`), checked by the connection's own address, and Authelia only after two-factor sign-in from the same two (the `/api/zomboid` rule). So the buttons are gated like the browser terminal, which is already a root shell, and can do far less.
- Caddy passes the request on to the `updates` container ([dashboard/updates/updates.py](../../dashboard/updates/updates.py)), on a Docker network only Caddy shares. It refuses anything another site, or another app on `*.example.com`, started (`Origin` and `Sec-Fetch-Site`). Then it makes an empty file named after the job in `/run/homeserver-update` and logs who asked (`docker logs updates`). That's all it can do: it runs as uid 2001, read-only, with no capabilities, no internet, no Docker socket and nothing from `~/homeserver` but its own code.
- `/run/homeserver-update` is a tmpfs of its own (`fstab.line`): 64 KB, at most 15 files, owned by uid 2001. uid 2001 has no account here, so neither myserver nor a Claude session can queue a job with `touch`. (Anyone in the `docker` group still could, through `docker exec`; they're root-equivalent already, as [terminal/README.md](../../terminal/README.md) says.) It's in `/run`, so a restart never replays a request.
- `homeserver-update.path` notices the file and starts `homeserver-update.service`, which runs `/usr/local/sbin/homeserver-update`, a root-owned copy of `homeserver-update.sh`. **It only ever looks at file names, never what's in a file.** It deletes everything in the folder, then runs one job if a name was one of `all`, `system`, `apps`, `check` or `reboot`. Anything else runs nothing. A symlink is never followed. systemd never runs two jobs at once.
- `homeserver-update.timer` runs a check every morning at about 07:45, with no request.
- The job writes small files to `/var/lib/homeserver-update`: the step it's on, each job's last result, apt's list and the apps' state. `health-status` puts them into `health.json` ([system/README.md](../README.md#health-status-for-the-dashboard-health-status)), straight away after every step, and the page reads that every 5 s. The page shows only fixed step names and exit codes. Everything else goes to the journal: `journalctl -u homeserver-update`.

## The jobs

| Button | Job | What it does, in order |
|---|---|---|
| **Check now** (and every morning) | `check` | Refreshes apt's package list and lists what apt would install. For each app on a moving tag, asks Docker Hub for its newest build's digest and compares it with the one running (a minute at most per app), **without downloading it** (a downloaded image would go live at any later `docker compose up -d`, skipping Jellyfin's backup). Installs and restarts nothing. |
| **Install system updates** | `system` | Checks the Caddy, Authelia and dashboard configs, saves the Zomboid world, finishes any install a power cut interrupted (`dpkg --configure -a`) and refreshes apt's list (each tries for 5 minutes while apt's own daily jobs hold the lock), then `apt-get --no-remove --with-new-pkgs upgrade` (which waits up to 10 minutes for them). It lets new kernels in and never removes a package: if apt wants to, it stops instead. Then waits up to 3 minutes for every container that was running before to run again. |
| **Refresh apps** | `apps` | For `whoami`, `jellyfin`, then `dashboard` (the dashboard, Keys, Glances and updates), as each README's Updating section says, skipping a folder with nothing running (an app that isn't set up here, or was stopped on purpose, is never started): `docker compose pull`; **Jellyfin only:** a backup first if a new build came (a new build can upgrade its database, and only a restore undoes that; without the backup unit, [system/backup/](../backup/README.md), the job stops there); **dashboard only:** its config checked with the new Caddy build; the old image IDs to the journal; `docker compose up -d`, which recreates only the containers whose image changed. The dashboard goes last: that reloads the page. |
| **Install everything** | `all` | `system`, then `apps`, as one job. If the system part fails, the apps are left alone. |
| **Restart now** | `reboot` | Only when `/run/reboot-required` exists (the flag is gone after the restart, so a request can't loop). Checks the configs, waits for any apt run to finish (up to 5 minutes), saves the Zomboid world, then restarts. The button only shows when a restart is needed. |

Every job, first:

- refuses to start while a backup runs (exit 75). `backup.sh` pauses five containers and unpauses them by name, and a job in the middle would break that;
- stops `restic-backup.timer` until it ends, so no 03:30 backup starts halfway through. The unit's `ExecStopPost` starts the timer again however the job ends, even killed (the file `held` says to), and `Persistent=true` then catches up a missed backup;
- refuses with less than 2 GB free on `/` or 300 MB on `/boot`, or if `df` can't tell (exit 65). A full `/boot` breaks a kernel install halfway, on a headless machine (no keyboard or screen);
- stops at the first failure and leaves everything after it alone.

Other exit codes: 64, no restart was needed; 69, apps didn't come back after a system update (below). Anything else is the failing command's own code: the journal has the rest.

What it never does: new versions of pinned apps, builds (Caddy, Stremio's web app and server, the terminal, Zomboid's image), `git pull`, `full-upgrade`, `autoremove`, release upgrades, `tailscale update`. Those stay with SSH, or with Claude in the terminal, because each needs a change in the repo or downloads and runs other people's code.

`docker compose up -d` also applies any change to `compose.yaml` or `.env` already on disk. So don't press **Refresh apps** or **Install everything** between a `git pull` and its roll-out.

## Install (you, sudo)

Once. Read-only checks first (no sudo): the results settle what's left open.

```bash
ls /etc/apt/sources.list.d/; dpkg -s tailscale >/dev/null 2>&1 && echo "tailscale from apt"
apt-get -s -o Debug::NoLocking=1 --with-new-pkgs upgrade | grep -c '^Inst '            # about Home's "N pending"
apt-get -s -o Debug::NoLocking=1 --with-new-pkgs upgrade | grep -E '^Inst (docker|containerd|tailscale)'
apt-get -s -o Debug::NoLocking=1 --with-new-pkgs upgrade | grep -c '^Remv '            # 0: an upgrade removes nothing
df -h / /boot; grep -ri recordfail /etc/default/grub /etc/default/grub.d/ 2>/dev/null
docker compose version; docker compose pull --help | grep -c ignore-buildable          # 1
docker buildx imagetools inspect traefik/whoami | head -3                               # a "Digest: sha256:..." line
grep -c RefuseManualStop /usr/sbin/needrestart                                          # 1 or more: needrestart leaves the job alone
getent passwd 2001                                                                      # nothing
```

Then:

```bash
cd ~/homeserver/system/updates
sudo cp /etc/fstab /etc/fstab.before-updates
grep -q /run/homeserver-update /etc/fstab || grep -v '^#' fstab.line | sudo tee -a /etc/fstab
sudo systemctl daemon-reload && sudo mkdir -p /run/homeserver-update && sudo mount /run/homeserver-update
findmnt /run/homeserver-update; sudo ls -ld /run/homeserver-update    # tmpfs; drwx------ 2001 2001
sudo install -m 755 homeserver-update.sh /usr/local/sbin/homeserver-update   # a root-owned copy, so root never runs files from the repo
sudo install -m 644 homeserver-update.service homeserver-update.path homeserver-update.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now homeserver-update.path homeserver-update.timer
cd ../health-status && sudo install -m 755 health_status.py /usr/local/sbin/health-status
sudo systemctl start homeserver-update.service; journalctl -u homeserver-update -n 20   # the first check: about a minute
```

If the GRUB check printed `GRUB_RECORDFAIL_TIMEOUT=-1`, also run `echo 'GRUB_RECORDFAIL_TIMEOUT=10' | sudo tee -a /etc/default/grub && sudo update-grub`. Otherwise a restart that once failed waits forever at a boot menu nobody can see. Not set means 30 seconds, which boots by itself.

If the `Remv` count wasn't 0, apt's new solver would remove packages in an upgrade. The system jobs then stop at "apt" instead (`--no-remove`): sort it out over SSH first.

The container comes with the dashboard ([dashboard/README.md](../../dashboard/README.md#updates)): the folder must be mounted first, or Docker makes a root-owned one and the buttons say "can't write /run/homeserver-update".

- Check: `systemctl list-timers homeserver-update.timer` shows the next morning; `systemctl is-active homeserver-update.path` says `active`; `ls /var/lib/homeserver-update` lists `check.last`, `pending` and `apps` (and no `held`); `systemctl is-active restic-backup.timer` says `active` (every job stops it and starts it again; on a new server, `inactive` until the backups are installed in docs/setup.md step 16); `ls -A /run/homeserver-update` is empty.
- After changing the script or the units, repeat the two `install` lines (and `daemon-reload` for the units).
- Tests (anywhere with Python): `python3 -m unittest discover -s system/updates`. They run the script against stand-ins for apt, Docker and systemd.

## Day to day

- **Who pressed what:** `docker logs updates`. It starts afresh when Refresh apps recreates the container (a new Python build); the journal keeps what each job did. **What a job did:** `journalctl -u homeserver-update -n 200`.
- **Abort a job:** `sudo systemctl kill --kill-whom=main homeserver-update.service`. The script stops after the command running now; apt finishes by itself first (plain `systemctl kill` would kill dpkg too). `systemctl stop` is refused on purpose (`RefuseManualStop=yes`): Ubuntu's needrestart would otherwise restart the job in the middle of apt.
- **Interrupted:** a job killed by its time limit (90 minutes) or a power cut leaves its step file, and the page says "was stopped while …". After a power cut during apt, run `sudo dpkg --configure -a` (the next system job does it too). After the time limit, apt may still be running (`pgrep -a dpkg`) while the backup timer is already back on: if a backup runs meanwhile and fails, Backups on Home says so.
- **Reset** (the page says a job "hasn't started after a minute", or `systemctl status homeserver-update.path` shows a failure): `sudo systemctl reset-failed homeserver-update.service homeserver-update.path && sudo systemctl restart homeserver-update.path`.
- **Kill switch:** `sudo systemctl disable --now homeserver-update.path homeserver-update.timer` stops every job from the page (a request then waits, and the page says it hasn't started). `cd ~/homeserver/dashboard && docker compose stop updates` takes the buttons away too. Undo with `enable --now` and `docker compose up -d`.

## Rolling back

- **Docker** (for example the 29.4.2 seccomp break that stopped SteamCMD, [zomboid/README.md](../../zomboid/README.md)): `apt-cache policy docker-ce` lists the versions apt has. Then `sudo apt-get install --allow-downgrades docker-ce=<old> docker-ce-cli=<old> containerd.io=<old>` (`apt-cache policy containerd.io` for its version), and `sudo apt-mark hold docker-ce docker-ce-cli containerd.io` until a fixed version is out (`apt-mark unhold` then). While held, apt lists them as kept back and the page leaves them.
- **An app's new build:** the journal has `docker compose images` from just before each restart. `docker tag <old IMAGE ID> <its tag, e.g. jellyfin/jellyfin:12.4>`, then `docker compose up -d` in its folder. The old image stays on disk until something prunes it; no job does ([system/README.md](../README.md#docker-logs-dockerdaemonjson) says when to).
- **Jellyfin's database**, if a new build upgraded it and the rollback won't start: with Jellyfin stopped, restore `jellyfin/data` from the snapshot the job took just before the update, by its ID from `restic snapshots` (the journal's `jellyfin-backup` step gives the time), not `latest`: every later backup has the upgraded database. Nightly retention keeps one snapshot per day, so if the update ran between midnight and that night's backup, use the previous day's last one ([system/backup/README.md](../backup/README.md)).

## Tailscale

Home's "Tailscale x is available" is answered on the page. If Tailscale came from Tailscale's apt repository, apt offers the new version (Tailscale's repository can lag their announcement by a day or so) and **Install system updates** brings it in: Tailscale drops for a few seconds. If Tailscale isn't installed from apt, the page says so and offers nothing for it: `tailscale update` downloads and runs a file outside apt's signed repositories. Then update it over SSH, or move it to Tailscale's apt repository (Tailscale's Linux install page; Claude in the terminal can do it for you).

A failed Tailscale update or restart while you're away locks you out until you're home. A failed Docker update doesn't: SSH over Tailscale keeps working.

## Not checked

Tested on the reference build: the read-only checks under Install, Check, Refresh apps, Install everything (including a Docker, containerd and Tailscale upgrade) and Restart now onto a new kernel. Tested only against the stand-ins: Install system updates on its own, a job stopped by its 90-minute limit, systemd's path-unit start limits, a `containerd.io`-only update, and Refresh apps skipping a folder with nothing running.
