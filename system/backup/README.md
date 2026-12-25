# Backups: restic

Part of [Callisto](../../README.md).

Nightly encrypted backups with restic of `~/homeserver` (every service's `data/` and secrets) and `/var/lib/docker/volumes` (Caddy's certificates). Stremio's streaming cache (`stremio/data/stremio-cache`) and FileBrowser's cache (`files/data/cache`: search index and thumbnails) are left out: they rebuild themselves. So are Project Zomboid's game files (`zomboid/data/server`, about 10 GB, downloaded again on its next start), the game's own zip copies of its world (`zomboid/data/Zomboid/backups`), Jellyfin's own backup zips (`jellyfin/data/data/backups`), and the subtitles and attachments Jellyfin extracts from the rips (`jellyfin/data/data/subtitles` and `attachments`: made again on demand). `~/storage` (the file explorer's read-write folder) isn't in `PATHS`, so it isn't backed up. The backup runs at 03:30, or soon after the next boot if the server was off at that time. It keeps 7 daily, 4 weekly and 6 monthly snapshots and checks the repository once a week. Those of Authelia, Vaultwarden, FileBrowser, the Project Zomboid server and Jellyfin that are running are frozen (`docker pause`) while restic reads and uploads, so their SQLite databases are copied in one consistent state (`backup.sh` skips any that aren't deployed). Just before that, Project Zomboid is asked to save its world (`docker exec zomboid python3 /app/supervisor.py save`, which waits for the game to finish, up to 60 s); anyone playing at 03:30 freezes for the minute and may be disconnected. That's usually about a minute, but longer on the first run or when the storage is slow. While they're frozen, every page behind single sign-on, and the vault, waits instead of loading, and a film playing in Jellyfin pauses. A run still going after 3 hours (a stalled upload) is stopped, which unfreezes them too. Right after a run, `docker ps` can show one of them as `unhealthy` for up to a minute: a health check timed out while it was frozen, and the next one clears it. A new service that uses SQLite must be added to `SQLITE_CONTAINERS` in `backup.sh`. At the end of every run, success or failure (including a stopped run), `backup.sh` writes the exit code to `/var/lib/restic/last-run` and, on success, touches `/var/lib/restic/last-success`; the dashboard's Health section reads them ([system/README.md](../README.md#health-status-for-the-dashboard-health-status)). The rest of the OS isn't backed up: it's rebuilt from this README.

**The films aren't backed up.** The media filesystem (`/mnt/media`, the media drive: [system/README.md](../README.md#media-filesystem-mntmedia)) isn't in `PATHS`: hundreds of GB of films cost more off-site than they're usually worth. If they're rips of discs you own, the discs are their backup; if not, keep a second copy elsewhere. Jellyfin's own data is backed up (`jellyfin/data`: users, watch history and progress, library settings, artwork, the Custom CSS line). If the media drive fails, you lose the films themselves: copy them again from wherever you made them. Copied back into the same folders under the same names, Jellyfin finds them with their watch history. Its transcode cache (`/mnt/media/cache`) isn't needed.

- `backup.sh` → `/usr/local/sbin/restic-backup` (a root-owned copy, so root never runs files from the repo)
- `restic-backup.service`, `restic-backup.timer` → `/etc/systemd/system/`
- `restic.env.example` → `/etc/restic/restic.env` (repository and storage keys, root only, mode 600). The password goes in `/etc/restic/password` (root only, mode 600).

> **Save the restic password off the server.** Every snapshot is encrypted with it. If the server dies and the password was only on the server, the backups are useless. Keep it in a password manager that doesn't run on myserver (Vaultwarden here doesn't count: it's one of the things you'd be restoring), or on paper somewhere safe. The storage provider's login (with two-factor) must also work without the server.

**Storage provider:** pick one: Backblaze B2, a Hetzner Storage Box or any S3 (a block for each below). Until you have one, back up to the stopgap below. Before the media drive is set up, the temporary local repository (`/srv/restic-test`) can check that everything works. **It is not a backup**: it sits on the same SSD as the data.

Stopgap until then: a repository on the media drive (`/mnt/media/restic`) survives a dead system SSD, though not theft, fire or a power surge. Run `findmnt /mnt/media && sudo install -d -m 700 /mnt/media/restic`, put `RESTIC_REPOSITORY=/mnt/media/restic` in `/etc/restic/restic.env` in place of the local one, then repeat steps 3, 5 and 6. If the drive isn't mounted, the folder isn't there and the backup fails, rather than writing to the system SSD. If the media drive itself fails, the snapshots on it go too, and every night fails with exit code 10 ("repository does not exist"). Switch `restic.env` to the local repository straight away and repeat steps 3 and 5 (if `/srv/restic-test` is still there, `restic init` says so: carry on). Once the new drive is set up, repeat this paragraph. After a reinstall, mount it before restoring from it (part 2 of "Set it up again" in [system/README.md](../README.md#media-filesystem-mntmedia)).

First-time setup (SSH session on the server):

1. Install restic (Ubuntu 26.04 ships 0.18.1):

   ```bash
   sudo apt install -y restic && restic version
   ```

2. Generate a random password (32+ characters) **in your password manager** and save it there. Then create the settings files and paste the password into the password file (save with Ctrl+O, Enter, Ctrl+X; never paste it into a chat):

   ```bash
   sudo install -d -m 700 /etc/restic
   sudo install -m 600 ~/homeserver/system/backup/restic.env.example /etc/restic/restic.env
   sudo install -m 600 /dev/null /etc/restic/password
   sudo nano /etc/restic/password
   sudo nano /etc/restic/restic.env   # uncomment ONE RESTIC_REPOSITORY block (your provider's if you have one; otherwise the stopgap above, or the local one if the media drive isn't set up yet)
   ```

3. Create the repository. This step and the other restic commands below run in a root shell with the settings loaded:

   ```bash
   sudo -i
   set -a; . /etc/restic/restic.env; set +a   # loads RESTIC_REPOSITORY etc. into this shell
   restic init
   exit
   ```

4. Install the script and the timer:

   ```bash
   cd ~/homeserver/system/backup
   sudo install -m 755 backup.sh /usr/local/sbin/restic-backup
   sudo install -m 644 restic-backup.service restic-backup.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now restic-backup.timer
   ```

5. Run it once by hand. The command waits until the backup has finished. The first run uploads everything; to watch progress, run `sudo journalctl -fu restic-backup` in a second session.

   ```bash
   sudo systemctl start restic-backup.service
   sudo journalctl -u restic-backup -e   # should show "snapshot ... saved" and no errors
   ```

6. **Restore test.** This is part of setup; repeat it after switching provider:

   ```bash
   sudo -i
   set -a; . /etc/restic/restic.env; set +a
   restic snapshots
   restic restore latest --target /var/tmp/restore-test --verify
   diff -rq --exclude=data /var/tmp/restore-test/home/myserver/homeserver /home/myserver/homeserver   # no output, or only files changed since the backup
   apt install -y sqlite3
   find /var/tmp/restore-test \( -name '*.sqlite3' -o -name '*.sqlite' -o -path '*/zomboid/data/Zomboid/*.db' -o -path '*/jellyfin/data/data/*.db' \) -print -exec sqlite3 {} 'PRAGMA integrity_check;' \;   # "ok" after each database, jellyfin.db included
   rm -rf /var/tmp/restore-test
   exit
   ```

**Choosing the provider** (or switching from the stopgap, or from one provider to another): fill in its block in `/etc/restic/restic.env` and comment out the stopgap (or local) one. Then repeat steps 3, 5 and 6, and delete the test repository with `sudo rm -rf /srv/restic-test`. The first upload can take longer than the unit's 3-hour limit: for that run, raise it with `sudo systemctl edit restic-backup.service` (`[Service]`, then `TimeoutStartSec=12h`), and afterwards remove that again with `sudo systemctl revert restic-backup.service` (it removes only the override: the unit itself has no copy under `/usr` to go back to).

- **Backblaze B2:** create a private bucket and set its Lifecycle Settings to "Keep only the last version of the file". restic's S3 mode only hides deleted files, and this setting frees their space. Create an application key for that bucket only, with read and write access. The S3 endpoint is shown on the bucket's page.
- **Hetzner Storage Box:** in the Hetzner Console, open the box's "Change settings" and turn on both **SSH support** and **External Reachability**. The second lets a computer outside Hetzner's network reach the box. It can take a few minutes to start working. Then give root an SSH key and install it on the box. `ssh-copy-id` asks for the box password once. Before you answer "yes", check the host key fingerprint it shows against the list on Hetzner's "Storage Box Overview" page (docs.hetzner.com/storage/storage-box/general). The last line adds the keepalives restic's docs recommend for long SFTP runs:

  ```bash
  sudo install -d -m 700 /root/.ssh
  sudo ssh-keygen -t ed25519 -N '' -f /root/.ssh/id_ed25519
  sudo ssh-copy-id -p 23 -s u123456@u123456.your-storagebox.de
  printf 'Host *.your-storagebox.de\n  ServerAliveInterval 60\n  ServerAliveCountMax 240\n' | sudo tee -a /root/.ssh/config
  ```

- **Other S3:** a private bucket and a key limited to it.

Day to day:

- The dashboard's Health section shows the last success, the last result and the next run, and turns yellow if the last run failed or the last success is over 26 hours old. On the server: `systemctl list-timers restic-backup.timer` (next and last run), `systemctl status restic-backup` (result), `cat /var/lib/restic/last-run` (last exit code). A failed run also shows in `systemctl --failed`. Nothing sends alerts unless you set `PING_URL` in `/etc/restic/restic.env` (optional, see `restic.env.example`): a check service such as healthchecks.io then emails you when a night fails or no ping comes, which also catches the server being off. Otherwise, glance at the dashboard now and then.
- After changing `backup.sh` or the units, repeat step 4.
- To browse snapshots, use a root shell as in step 3: `restic snapshots`, or `restic ls latest /home/myserver/homeserver/authelia`.

Restoring for real (root shell as in step 3):

- **One service's data**, e.g. Vaultwarden. Use `latest`, or an ID from `restic snapshots`. `--delete` removes files that aren't in the snapshot, but only inside the `--include` folder. That includes a database's leftover `-wal` file, which must never be mixed with an older database. Never use `--delete` without `--include`.

  ```bash
  docker stop vaultwarden
  restic restore latest --target / --include /home/myserver/homeserver/vaultwarden/data --delete
  docker start vaultwarden
  ```

- **The whole server.** First reinstall Ubuntu (same user `myserver`, so file owners match; at its storage screen, check the install target is the system drive, not the media drive: the installer may pick the larger disk by default, and installing there erases the films and any backups on it; in the installer, install OpenSSH server and import your SSH key from GitHub (user `your-github-user`), which turns password login off: afterwards `sudo sshd -T | grep -i ^passwordauthentication` says `no`), Docker (then `sudo usermod -aG docker myserver` and log in again), Tailscale (first remove the old myserver in the admin console's **Machines**, so the new one keeps the name; then log in; key expiry off) and restic, turn the firewall back on (the SSH rules and the `before.rules` lines in [system/README.md](../README.md#firewall-ufw), then `sudo ufw enable`), and clone this repo ([docs/setup.md](../../docs/setup.md), step 5; a private copy needs `gh auth login` first). Then redo step 2 with the saved password and the provider's keys. Skip `restic init`: the repository already exists. If it's on the media drive (`/mnt/media/restic`), first run part 2 ("Every time") of the media filesystem in [system/](../README.md#media-filesystem-mntmedia), never part 1, and put `RESTIC_REPOSITORY=/mnt/media/restic` in `restic.env`. For a Hetzner box, also make a new root SSH key, as above. Then:

  ```bash
  systemctl stop docker.socket docker
  restic restore latest --target /   # brings back ~/homeserver and the Docker volumes, with owners and permissions
  systemctl start docker
  exit   # back to myserver for everything below
  ```

  Then redo step 4 above (the backup script and timer: nothing else brings the nightly backups back), the host installs in [system/](../README.md) (including the Tailscale `set` lines, Docker's log limits, the status timers and the [Updates page's jobs](../updates/README.md), whose `fstab` line must be in before `dashboard/` starts) and `sudo apt install -y tmux`. **Don't run the services' "First time" blocks:** their `.env` files, secrets and keys came back with the restore, and those blocks would overwrite them (a fresh `vaultwarden/.env` reopens signups). Start the services: `docker compose up -d --build` in `proxy/`, then `docker compose up -d` in `whoami/`, `authelia/`, `dashboard/`, `vaultwarden/` and `files/` (in `files/`, first `mkdir -p ~/storage ~/.ssh ~/.config ~/.claude` and part 2 ("Every time") of the media filesystem in [system/](../README.md#media-filesystem-mntmedia): `~/storage` isn't in the backups, and FileBrowser won't start until every folder its `compose.yaml` masks or mounts exists), `docker compose up -d --build` in `zomboid/` (the game downloads again: about 10 GB), `docker compose up -d` in `jellyfin/` (first part 2 ("Every time") of the media filesystem in [system/](../README.md#media-filesystem-mntmedia), never part 1, which erases the media drive, and the [Samba](../samba/README.md) "First time", and re-run the `RENDER_GID` line from [its README](../../jellyfin/README.md); copy the rips in again only if the media drive itself was lost), and `docker compose up -d --build` in `terminal/` and `stremio/` (in `stremio/`, first re-run the `RENDER_GID` line from [its README](../../stremio/README.md): a reinstall can number the `render` group differently). The reinstall has a new SSH host key and `~/.ssh` isn't backed up, so in `terminal/` re-run only the two `echo` lines from the "First time" block in [terminal/README.md](../../terminal/README.md) (`data/known_hosts` and `authorized_keys`), then its "Check it works". Keys of other computers that aren't on your GitHub account need adding again: "Add another computer's SSH key" in the same README. If you use the Claude tile, install Claude Code again and sign in: `~/.claude` isn't backed up. Last, Tailscale: the reinstall has a new address, so put it in the tailnet policy's `hosts` ([zomboid/README.md](../../zomboid/README.md)), or edit the machine's address back to the old one in the admin console, and, if myserver was shared with friends, share it again.
