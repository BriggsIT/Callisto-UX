# Host config

Part of [Callisto](../README.md). Everything that runs directly on the server rather than in Docker. Files here mirror where they go under `/etc`.

- [Backups: restic](backup/README.md)
- [Samba: the Windows share for films](samba/README.md)
- [Tailscale status for the dashboard](tailscale-status/README.md)
- [Health status for the dashboard](#health-status-for-the-dashboard-health-status) (below)
- [Electricity for the dashboard](energy-status/README.md)
- [Updates page jobs](updates/README.md): system updates, app refreshes and restarts from the dashboard
- [Media filesystem](#media-filesystem-mntmedia) (below)
- [Docker logs](#docker-logs-dockerdaemonjson) (below)

## Netplan (`netplan/00-installer-config.yaml`)

Network config for `eno1`, with wake-on-LAN on. Check `ls /etc/netplan/` first: if the installer wrote a different file (`50-cloud-init.yaml`, say), add the `wakeonlan: true` line under your card there instead of installing this one, so two files don't configure one card. Otherwise, install:

```bash
sudo install -o root -g root -m 600 ~/homeserver/system/netplan/00-installer-config.yaml /etc/netplan/
sudo netplan try      # applies it, rolls back after 120s unless you press Enter
sudo ethtool -s eno1 wol g   # turn it on now; netplan's setting applies from next boot
```

Check: `sudo ethtool eno1 | grep Wake-on` shows `Wake-on: g`, including after a reboot.

## IP forwarding (`sysctl/99-tailscale.conf`)

Needed for the Tailscale route to the server. Install:

```bash
sudo install -o root -g root -m 644 ~/homeserver/system/sysctl/99-tailscale.conf /etc/sysctl.d/
sudo sysctl --system | grep ip_forward
```

## Tailscale (host settings)

Not files, so recorded here. Needed again after a reinstall:

```bash
sudo tailscale set --advertise-routes=192.168.0.10/32   # then admin console: Machines → myserver → Edit route settings → tick it
sudo tailscale set --snat-subnet-routes=false           # keep tailnet clients' 100.x addresses (Authelia's terminal rule checks them)
```

Key expiry: off for `myserver` (admin console: Machines → its ⋯ menu → Disable key expiry). Without that, the server drops off the tailnet when its key expires, and can only be signed in again from home. `--snat-subnet-routes=false` is safe because the only advertised route is the server itself.

## Firewall (`ufw`)

Not files either, so recorded here. `ufw` denies everything coming in except these, plus Samba's two rules on 445 ([samba/](samba/README.md)). Needed again after a reinstall; `/etc/ufw` isn't backed up.

**SSH** (you, sudo), from the home network, Tailscale and the browser terminal's Docker network (`172.16.47.0/24`, [terminal/README.md](../terminal/README.md)) only. Not from "Anywhere": that includes IPv6, which routers don't NAT, so on a connection with IPv6, whether the internet could reach port 22 would be up to the router's IPv6 firewall. Run these from an SSH session at home, in this order: the new rules go in before the old one comes out, so the session survives.

```bash
sudo ufw allow in on eno1 from 192.168.0.0/24 to any port 22 proto tcp comment 'SSH: home network'
sudo ufw allow in on tailscale0 to any port 22 proto tcp comment 'SSH: Tailscale'
sudo ufw allow from 172.16.47.0/24 to any port 22 proto tcp comment 'SSH: browser terminal (Docker)'
sudo ufw status verbose | grep -w 22   # the old rule: 22/tcp (OpenSSH) or 22/tcp, ALLOW IN Anywhere
sudo ufw delete allow OpenSSH   # or: sudo ufw delete allow 22/tcp, whichever it listed (after a reinstall: neither, skip this)
```

Check: SSH from another computer at home still works, and so does the browser terminal (its "Check it works" in [terminal/README.md](../terminal/README.md)). `sudo ufw status verbose | grep -w 22` lists four lines: `on eno1` from `192.168.0.0/24`, `on tailscale0` twice (IPv4 and v6) and from `172.16.47.0/24`. Any other `Anywhere` there means the old rule is still in.

**Containers can't open connections into the tailnet** (you, sudo). Otherwise any container with internet access could reach your devices on Tailscale as myserver, which the tailnet policy allows: Stremio's streaming server, for one, fetches any address a home device asks for, without sign-in ([stremio/README.md](../stremio/README.md)). Add these lines at the very top of `/etc/ufw/before.rules`, above its `*filter` line:

```
*mangle
-A FORWARD -i br+ -o tailscale0 ! -d 100.100.100.100 -m conntrack --ctstate NEW -j DROP
-A FORWARD -i docker0 -o tailscale0 ! -d 100.100.100.100 -m conntrack --ctstate NEW -j DROP
COMMIT
```

- `br+` is every Compose network. `docker0` is Docker's default bridge, which `docker run` and image builds use.
- Only new connections: replies to tailnet devices using Caddy or the Zomboid ports still go out. `100.100.100.100` is Tailscale's DNS, which containers may need.
- The mangle table runs before Docker's and Tailscale's own forwarding rules, whose order changes when either restarts.
- Not `tailscale set --stateful-filtering=true` instead: Docker's rules can come before it, and it also blocks containers' DNS.

`stremio-server` below is just a running container with `curl` and internet access. Without Stremio, use a throwaway one on Docker's default bridge (the `docker0` line): `docker run --rm curlimages/curl` in place of `docker exec stremio-server curl` (untested). Before the change, with the `100.x` address of another device on your tailnet (a phone's, from its Tailscale app, is easiest), `docker exec stremio-server curl -s -m 5 telnet://<device 100.x>:9; echo "exit $?"` prints `exit 7` (refused: the device is reachable; `exit 28` already means that device ignores it, and this check can't show the change). Then `sudo ufw reload && sudo iptables -t mangle -S FORWARD`, which lists the two lines (after a reinstall, `sudo ufw enable` loads it instead; each reload adds another identical copy of the two lines, which is harmless). Check:

- The same `curl` prints `exit 28` (timed out: blocked).
- `docker exec stremio-server curl -s -m 5 -o /dev/null -w '%{http_code}\n' https://www.google.com/generate_204` still prints `204`: DNS and the internet work.
- A device on Tailscale still opens `https://example.com`.

## Docker logs (`docker/daemon.json`)

Docker keeps every container's output until the container is recreated, with no size limit. `daemon.json` caps it at three 10 MB files per container (Stremio, Jellyfin and Zomboid set their own in `compose.yaml`). Install from an SSH session (you, sudo): restarting Docker restarts every app, which signs everyone out and drops the browser terminal. There's no `/etc/docker/daemon.json` by default; if `ls /etc/docker` shows one, merge the two instead.

```bash
sudo install -m 644 ~/homeserver/system/docker/daemon.json /etc/docker/daemon.json   # only if there was none (above)
sudo dockerd --validate --config-file /etc/docker/daemon.json && sudo systemctl restart docker   # restarts only after "configuration OK"
```

Containers that already exist keep their old log settings until they're recreated: `docker compose up -d --force-recreate` in each folder, when convenient (`proxy/` from SSH). Check: `docker inspect --format '{{.HostConfig.LogConfig}}' whoami` shows `max-file:3 max-size:10m`.

Old images and build cache aren't removed either: each refresh and build leaves the previous one, which is also what an app rolls back to ([updates/README.md](updates/README.md#rolling-back)). Now and then, once new builds have run fine for a week: `docker image prune -f && docker builder prune -f --filter until=168h` (this removes those rollback images too).

## Media filesystem (`/mnt/media`)

Jellyfin's films and its transcodes live on a filesystem of their own, mounted at `/mnt/media`, so rips and transcodes can never fill the SSD that Authelia, Vaultwarden, Files, Zomboid and restic write to (a full disk stops them all at once).

It's a drive of its own: any SSD or hard disk big enough for your library (an SSD is silent and fast enough for several streams), with one ext4 partition labelled `media-hdd`. No second drive? Skip Jellyfin and the share ([docs/setup.md](../docs/setup.md), step 17).

- `/mnt/media` itself: `root`, 755, and empty when nothing is mounted.
- `library/` (`myserver`): the rips, `films/<Film (Year)>/` and `shows/<Show (Year)>/Season 01/`. Written over the Windows share ([samba/](samba/README.md)); read-only in [Jellyfin](../jellyfin/README.md) and [Files](../files/README.md).
- `cache/` (`myserver`): Jellyfin's transcodes and image cache.

Everything that uses it points at one of those two folders, which only exist while the filesystem is mounted. If it's missing at boot, Jellyfin and FileBrowser refuse to start (red dots) and the share refuses connections, rather than Jellyfin finding an empty library or a rip landing on the bare SSD.

Not backed up: [system/backup/README.md](backup/README.md) says what that means.

The `/etc/fstab` line (keep a copy of the old file first: `sudo cp /etc/fstab /etc/fstab.before-media-drive`):

```
LABEL=media-hdd /mnt/media ext4 nofail,x-systemd.before=docker.service 0 2
```

- `nofail`: a missing or broken drive can't stop the boot (the server is headless: with no keyboard or screen, it can't answer a boot prompt). `x-systemd.before=docker.service`: `nofail` mounts aren't ordered before Docker by themselves, and Docker must find it mounted.
- Ubuntu's weekly `fstrim.timer` trims it if it's an SSD.
- **Free space:** keep free at least the size of the largest film for each one playing in a browser at the same time (about 40 GB for a Blu-ray remux, much less for compressed files). A browser stream that converts only the audio (DTS or TrueHD to AAC) writes up to a whole film into `cache/` while it plays; it's deleted when the stream stops. Under 2 GB free, Jellyfin won't start. The dashboard shows it under myserver (**Media disk**, from the health file) and in the Health section, which warns under 40 GB free; on the server, `df -h /mnt/media`.
- **Health:** `sudo smartctl -H -A /dev/sdX`, where `sdX` is the media drive in `lsblk -o NAME,LABEL,SIZE,MODEL` (package `smartmontools`; NVMe: `/dev/nvme1n1` or similar): `PASSED`, and on a SATA drive a raw `Reallocated_Sector_Ct` of 0.

**Set it up again** (you, sudo). Two parts: the first **erases the drive**, so it's only for a new or empty one; after reinstalling Ubuntu with the media drive untouched, skip it and run only the second: the films are still on it.

1. **New or empty drive only: this erases it.** `D` names the drive by its serial, so these can't touch the system SSD; for a different drive, find its name with `ls -l /dev/disk/by-id/` (`ata-…` for SATA, `nvme-…` for NVMe; `lsblk -o NAME,SIZE,MODEL,SERIAL` tells the drives apart).
   ```bash
   D=/dev/disk/by-id/ata-YOUR_DRIVE_MODEL_SERIAL
   sudo wipefs -a ${D}-part1; sudo wipefs -a $D
   sudo parted -s $D mklabel gpt mkpart media ext4 0% 100% && sudo udevadm settle
   sudo mkfs.ext4 -L media-hdd -m 0 ${D}-part1                 # -m 0: no blocks kept back for root, nothing runs as root here
   ```
2. **Every time** (a new drive after part 1, or the media drive after a reinstall):
   ```bash
   sudo install -d -m 755 /mnt/media
   grep -q 'LABEL=media-hdd' /etc/fstab || echo 'LABEL=media-hdd /mnt/media ext4 nofail,x-systemd.before=docker.service 0 2' | sudo tee -a /etc/fstab
   sudo systemctl daemon-reload && sudo mount /mnt/media
   findmnt /mnt/media >/dev/null && sudo install -d -o 1000 -g 1000 -m 755 /mnt/media/library /mnt/media/library/films /mnt/media/library/shows /mnt/media/cache   # only once it's mounted, never on the bare folder; no-op if they're already there
   findmnt /mnt/media && df -h /mnt/media
   ```

**Moving to another drive later** (from an image file to a real drive, or to a bigger one; Jellyfin, Samba and Files keep the same paths, so nothing in the repo changes):

1. Make the new drive's filesystem as above, but with another label (e.g. `media-new`), and mount it at `/mnt/new`.
2. `sudo rsync -aHX --info=progress2 /mnt/media/library/ /mnt/new/library/`, then `sudo install -d -o 1000 -g 1000 -m 755 /mnt/new/cache`. If the backups are on this drive (`/mnt/media/restic`, the stopgap in [backup/README.md](backup/README.md)), copy them too, when no backup is running (`systemctl is-active restic-backup` must not say `activating`): `sudo rsync -aHX /mnt/media/restic/ /mnt/new/restic/`. Compare the listings before going on.
3. `docker stop jellyfin filebrowser && sudo systemctl stop smbd && sudo umount /mnt/new /mnt/media`.
4. In `/etc/fstab`, point the `/mnt/media` line at the new label (keep a copy of the old file first).
5. `sudo systemctl daemon-reload && sudo mount /mnt/media`, then `sudo systemctl start smbd` and `docker start jellyfin filebrowser` (as separate commands: if sudo asks for a password, it can swallow pasted lines after it). Check `findmnt /mnt/media` shows the new drive, `systemctl is-active smbd`, and both containers healthy.
6. Once a film plays from the new drive, `sudo rmdir /mnt/new`, and retire the old one.

## BIOS (`bios/apply.sh`)

Every machine needs three firmware settings: wake-on-LAN from soft-off (S5), no deep power saving that cuts the network card's power in S5, and power on after a power loss. Set them in the firmware setup. **HP business desktops only:** the kernel's `hp-bioscfg` driver exposes them under `/sys/class/firmware-attributes/hp-bioscfg/`, so they can be **read** over SSH, and `bios/apply.sh` tries the values in its `WANT` list. Some models refuse writes (a ProDesk 400 G7 does: `hp_bioscfg: Returned error 0x4, "Invalid command type"`, even with no BIOS setup password set), so treat it as a check: it prints `ok` / `FAILED` for each, and exits 1 if anything still needs setting in F10 setup:

```bash
sudo ~/homeserver/system/bios/apply.sh
```

Read a value: `cat "/sys/class/firmware-attributes/hp-bioscfg/attributes/After Power Loss/current_value"`.

## Health status for the dashboard (`health-status/`)

Every 60 seconds, `health_status.py` runs as root and writes `/run/homeserver-dashboard/health.json` for the dashboard's Health section, next to the Tailscale status (same folder, same read-only mount). It holds:

- **Containers:** name, state, health, Docker's status text and the image (the name it was started from, or an ID once that tag has moved on). `docker ps` gets an explicit template, so command lines, labels, mounts and environment never reach the file. If Docker doesn't answer (an update restarting it), `containers` is `null` and the rest is still written; the dashboard lists that as a problem.
- **Backups:** when the last run ended and its exit code, and the last success (files `backup.sh` leaves in `/var/lib/restic` at the end of every run), plus the next run from `restic-backup.timer`.
- **Certificates:** expiry of `example.com` and `*.example.com`, from a TLS handshake with Caddy on `127.0.0.1:443`, as a browser sees them.
- **Updates:** for the Updates page, the job running now (or one that was killed halfway), each job's last result, apt's list and the apps' state, from the files [the update jobs](updates/README.md) leave in `/var/lib/homeserver-update`, and whether Tailscale is installed as a package.
- **System:** disk use of `/` and of the media filesystem (`/mnt/media`, or that it isn't mounted), whether a reboot is needed (`/run/reboot-required`, since when, and the packages that asked for it), pending updates (the count apt keeps for the login message, in `/var/lib/update-notifier/updates-available`) and the CPU temperature (Intel's package sensor, `x86_pkg_temp` or `coretemp`; on other CPUs it's left out).

Every check is cheap, so all run each time: restic and apt never run from here.

```bash
cd ~/homeserver/system/health-status
sudo install -m 755 health_status.py /usr/local/sbin/health-status   # a root-owned copy, so root never runs files from the repo
sudo install -m 644 health-status.service health-status.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now health-status.timer
sudo systemctl start health-status.service && python3 -m json.tool /run/homeserver-dashboard/health.json | head -30
```

- Check: `systemctl list-timers health-status.timer` shows it running every 60 s; the dashboard's Health section fills in, with no "out of date" or "unavailable" message under it. Backups say "none yet" until `backup.sh` has run once.
- After changing the script or units, repeat the install lines.
- Tests (anywhere with Python): `python3 -m unittest discover -s system/health-status`.
