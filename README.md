<p align="center"><img src="docs/banner.jpg" alt="Callisto: home server myserver at example.com. Ubuntu Server 26.04, Docker and Caddy, Tailscale, Authelia single sign-on, Vaultwarden and restic." width="100%"></p>

Plan and config for **Callisto**, an Ubuntu-based home server (the server is called **myserver** in the examples). Anything that can live in files lives here, so the server can be rebuilt from this repo. Everything is reachable only at home or over Tailscale: no router ports are open.

<p align="center"><img src="docs/dashboard.jpg" alt="The dashboard's Home page in the Callisto theme: the top bar with the app links, the clock, the theme picker, Settings and Sign out; the CALLISTO logo; the search box; the server's six readings in one row (CPU, memory, system disk, media disk, uptime, electricity); and the app tiles, each with a green status dot." width="100%"></p>

## ✦ Contents

- [Start here](#-start-here)
- [Services](#-services)
- [How it fits together](#-how-it-fits-together)
- [Requirements](#-requirements)
- [Up next](#-up-next)
- [Working on the server](#-working-on-the-server)
- [How to](#-how-to)
- [Looking after it](#-looking-after-it)
- [Make it yours](#-make-it-yours)
- [Docs](#-docs)
- [Repo conventions](#-repo-conventions)
- [Licence](#-licence)

## ✦ Start here

To build a server like this one, follow [docs/setup.md](docs/setup.md). You install Ubuntu, Docker and Claude Code; then Claude Code sets up the rest with you, and hands you every step that needs sudo, a password or a browser. Its rules on the server are in [CLAUDE.md](CLAUDE.md).

## ✦ Services

| Service | Address | What it does |
|---|---|---|
| [Dashboard](dashboard/README.md) | `example.com` | Live stats, app tiles with status dots, health (containers, backups, certificates, system), the tailnet, and an Updates page (system updates and app refreshes from buttons; Tailscale or the trusted desktop only). Custom page in the light Callisto theme by default (Callisto Dark and others are in the menu), with switchable themes that the apps follow. |
| [Single sign-on](authelia/README.md) | `auth.example.com` | Authelia: password plus an authenticator app or passkey. |
| [Terminal and Claude](terminal/README.md) | `term.example.com` | A shell or Claude Code on the server, in the browser. Tailscale or the trusted desktop only. |
| [Files](files/README.md) | `files.example.com` | FileBrowser Quantum: `~/storage` to upload and edit, the home folder and the media library read-only, secrets hidden. Tailscale or the trusted desktop only. |
| [Vault](vaultwarden/README.md) | `vault.example.com` | Vaultwarden, with the Bitwarden apps. |
| [Zomboid](zomboid/README.md) | `example.com/#zomboid`; game on UDP 16261–16262 | Optional. A Project Zomboid server for friends over Tailscale, run from a page in the dashboard (no SSH). The page: Tailscale or the trusted desktop only. |
| [Stremio](stremio/README.md) | `stremio.example.com` | Optional. The Stremio web app with your own Stremio account, and Stremio's streaming server (`stremio-server.example.com`, home and Tailscale only, no sign-in). |
| [Jellyfin](jellyfin/README.md) | `jellyfin.example.com` | Optional. Your own films and shows (ripped discs, say), in the browser and in Jellyfin's TV and phone apps. Its own login, home network and Tailscale only. Files go in over an SMB (Windows) share. |
| [Test page](whoami/README.md) | `test.example.com` | Shows the request as the server sees it. |
| [Proxy](proxy/README.md) | `*.example.com` | Caddy: HTTPS certificates and routing for everything above. |

On the host itself: [nightly backups](system/backup/README.md), the [SMB share for adding films](system/samba/README.md) (Samba) and the [media filesystem](system/README.md#media-filesystem-mntmedia) Jellyfin plays from, the [Tailscale status](system/tailscale-status/README.md) behind the dashboard's tailnet panel, the [health status](system/README.md#health-status-for-the-dashboard-health-status) behind its Health section, the [electricity count](system/energy-status/README.md) behind its Electricity card, the [update jobs](system/updates/README.md) behind its Updates page, and [network, BIOS and Tailscale settings](system/README.md). [`tools/`](tools/README.md) has an optional wake script for a Windows PC.

## ✦ How it fits together

<p align="center"><img src="docs/architecture.jpg" alt="How it fits together. Outside the server: a phone or laptop on Tailscale and the home network reach Caddy; friends' devices reach only the Zomboid game's two UDP ports; Cloudflare holds the domain's DNS for Caddy's certificates; the nightly backups go to off-site storage. On myserver, Caddy serves HTTPS for *.example.com at 192.168.0.10, checks each sign-in with Authelia, and sends each address, and the dashboard's Zomboid and Updates APIs, to its app: Dashboard, Terminal, Files, Vault, Zomboid, Stremio, Jellyfin or Updates. On the host: restic backups, the status timers that feed the dashboard, Samba (the home network adds films over SMB), the media drive Jellyfin plays from, and the update jobs run by root, which the Updates page queues by name." width="100%"></p>

The picture's source is [docs/architecture.html](docs/architecture.html): edit it, then `node docs/make-images.js` draws it again (and the banner and the dashboard's picture, with made-up readings).

## ✦ Requirements

What the machine and your accounts need. It has been tested on one build: a small Intel office PC (10th-gen Core i5 with Quick Sync graphics, 16 GB of memory, an NVMe SSD for the system and a SATA SSD for media) running Ubuntu Server 26.04.1. Anything marked "untested" is worked out from the files, not tried.

**Hardware**

- **CPU:** 64-bit x86 (amd64). Project Zomboid needs it: SteamCMD and the game server are x86 only. The other images are also published for arm64, but nothing here has been tried on ARM.
- **Memory:** 16 GB with Project Zomboid (tested), 8 GB without it (untested). Everything else used about 3 GB. The game takes its Java heap (2 to 8 GB, chosen on its page, 6 by default) plus about 3 GB, capped at 11 GB by `mem_limit` in [zomboid/compose.yaml](zomboid/compose.yaml). On a smaller machine, choose a smaller heap before the first start and lower `mem_limit` to the heap plus 3 GB.
- **System disk:** an SSD of about 128 GB or more (an estimate: the tested build has 256 GB). It holds Ubuntu, the Docker images (the previous ones stay for rollback), Zomboid's game files (about 10 GB), Stremio's cache (capped at 10 GB) and restic's cache. The update jobs refuse to run with less than 2 GB free on `/` or 300 MB on `/boot`. Grow `/` to the whole disk after the install ([docs/setup.md](docs/setup.md), step 2).
- **Media drive** (optional, for Jellyfin and the share): a second drive, SSD or hard disk, with one ext4 filesystem labelled `media-hdd`, mounted at `/mnt/media` ([system/README.md](system/README.md#media-filesystem-mntmedia)). Size it for your library, plus room for browser streams: each one can write up to a whole film into `cache/` while it plays. It keeps films and transcodes from filling the system disk. Without one, skip Jellyfin and the share; Files gets a stand-in folder (setup step 19).
- **Graphics** (for Jellyfin and Stremio): a GPU render node at `/dev/dri/renderD128`. Both compose files pass it in and need `RENDER_GID`, and Docker won't start a container whose device is missing. The docs set up and test Intel Quick Sync. Another VA-API GPU (AMD, say) should work with VAAPI chosen in Jellyfin (untested); NVIDIA isn't covered. With no GPU, delete the `group_add:` and `devices:` lines in both `compose.yaml` files, run `touch .env` in each folder in place of its README's `RENDER_GID` line, and leave Jellyfin's Hardware acceleration at None. Video is then converted on the CPU, which is slow; converting only the audio stays cheap.
- **Network card:** wired Ethernet. The netplan file, the `ufw` rules and wake-on-LAN all expect one; a Wi-Fi-only server would need its own netplan and `ufw` lines (not covered). For wake-on-LAN, `sudo ethtool <card> | grep Wake-on` should show `g` under `Supports Wake-on`.
- **Firmware settings** (recommended, because the server runs headless):
  - wake on LAN from soft-off (S5) on;
  - deep power saving in soft-off (ErP, EuP or "S5 maximum power savings") off, or the network card loses power;
  - power on after a power cut.

  On HP business desktops, `sudo system/bios/apply.sh` checks them. On other makes, check them in the firmware setup.
- **A keyboard and screen**, only for the install and the firmware settings.
- **Intel sensors** (optional): the Electricity card reads Intel's RAPL energy counter, and Health reads Intel's CPU temperature sensor. Without them, the card says "Not measuring" and the temperature is left out. Nothing else changes.

**Software**

- **Ubuntu Server 26.04 LTS**, a clean install. The repo relies on its netplan, `ufw`, needrestart, unattended-upgrades and update-notifier files. Other releases and distributions are untested.
- **Your user is uid 1000**, the first user the installer makes. The containers run as `1000:1000`, and the terminal's and Zomboid's images have that uid built in. The repo is cloned into `~/homeserver`.
- **Docker Engine** with the Compose and Buildx plugins, from Docker's apt repository (setup step 4), so it updates through `apt`.
- **OpenSSH server**, key login only.
- **Claude Code** (recommended), with a Claude plan that includes it. The setup is written for it, and the dashboard's Claude tile runs it. Every step is in the docs too.

**Network**

- **A router that can reserve the server's address** for its network card (a DHCP reservation; the examples use `192.168.0.10`). No ports are forwarded: certificates come by DNS, and away from home you use Tailscale.
- **An IPv4 home network** whose range doesn't clash with Docker's `172.16.47.0/24` and `10.47.0.0/24` ("Make it yours").
- **Outbound internet** from the server, to reach Let's Encrypt and Cloudflare's API, Docker Hub, GitHub, Steam (for Zomboid) and the apt mirrors.
- **Home DNS (check it):** many routers, and some providers' resolvers, drop DNS answers that point at a private address (DNS rebinding protection). If `nslookup test.example.com` fails on a home device, see "Home DNS" in [proxy/README.md](proxy/README.md).
- **VPN apps:** a device running a VPN client needs that client's local network option on to reach the server at home (Mullvad calls it Local Network Sharing).

**Accounts**

- **A domain with its DNS on Cloudflare**, and a Cloudflare API token for that zone ([proxy/README.md](proxy/README.md)). Caddy gets its certificates through the `caddy-dns/cloudflare` module (`proxy/Dockerfile`). Another DNS provider would need its own Caddy module (not covered).
- **Tailscale** (recommended), for access away from home and for sharing Zomboid with friends. Without it, everything still works at home, but the admin pages (Terminal, Files, Zomboid, Updates) only open from the trusted desktop (untested: then skip setup step 8, the Tailscale `set` lines in step 9 and the Tailscale status timer in step 12).
- **Stremio** (only if you run it): a Stremio account. You need the add-on patch only if an add-on ties its links to the connection that asked ("Stream add-on" in "Make it yours").
- **Off-site storage** for the backups (recommended): Backblaze B2, a Hetzner Storage Box or any S3 ([system/backup/README.md](system/backup/README.md)). Until you have one, the backups can go to the media drive, which survives a dead system SSD but not theft or fire. Put real passwords in the vault only after off-site backups and a restore test pass.
- **GitHub** (optional): to import your SSH key in the installer, or for a private fork.
- No email server: Authelia and Vaultwarden run without one.

**Your devices**

- **A phone or laptop with Tailscale**, to use the server away from home.
- **A trusted desktop** (optional): one home computer at a reserved address that can open Terminal, Files, Zomboid and Updates without Tailscale ("Trusted desktop" in "Make it yours"). Without one, remove its address from `authelia/config/configuration.yml` and `proxy/Caddyfile`, and those pages work over Tailscale only (untested; Jellyfin's password-reset rule then needs some other address).
- **Something to wake the server** (optional): any wake-on-LAN sender at home. [`tools/WakeServer.ps1`](tools/README.md) does it from Windows (it needs WakeMeOnLan). Nothing can wake a server switched off at the wall.
- **An SMB 3 client** (optional), to copy films onto the share. The docs show Windows; macOS and Linux are untested.

**Set by the setup** (host settings in [system/README.md](system/README.md))

- **Firewall:** `ufw` on, default deny incoming. Allowed in: 22/tcp (SSH) from `192.168.0.0/24` on `eno1`, from Tailscale on `tailscale0` and from the browser terminal's Docker network `172.16.47.0/24`, and 445/tcp (Samba) from `192.168.0.0/24` on `eno1` and from Tailscale on `tailscale0` ([system/samba/](system/samba/README.md)). Containers can't open connections into the tailnet ([system/README.md](system/README.md#firewall-ufw)).
- **SSH:** `sudo sshd -T | grep -i '^passwordauthentication'` shows `no`.
- **Wake-on-LAN in Linux:** many network cards have it off under Linux (`Wake-on: d`) even when the firmware allows it. `wakeonlan: true` in `system/netplan/` turns it on; after a reboot, `sudo ethtool eno1 | grep Wake-on` shows `Wake-on: g`.
- **Tailscale:** key expiry off for the server and its route approved. Test from a phone on mobile data, with Wi-Fi off.

## ✦ Up next

Open items for this server. After a fresh build the usual ones are below; add your own, and move each to "Done" in [docs/plan.md](docs/plan.md) when it's done.

- [ ] Test waking the server after a shutdown (`tools/WakeServer.ps1`, or any wake-on-LAN tool), while you're near it: if it fails, the server stays off until someone presses the button.
- [ ] Optional: to wake the server from away, something always on at home has to send the magic packet (a switched-off server isn't on Tailscale).
- [ ] Only if names don't resolve to the server at home (`curl https://example.com` fails on the server or a home device but works over Tailscale): "Home DNS" in [proxy/README.md](proxy/README.md), which also has the fix for the server's own lookups.
- [ ] Choose an off-site backup provider ("Choosing the provider" in [system/backup/README.md](system/backup/README.md)), switch restic to it, back up and restore-test, then delete `/srv/restic-test` if you used it. Only then put real passwords in the vault.
- [ ] Optional: check for CGNAT (compare the router's WAN IP with the public IP). Only matters if something is ever shared publicly.

## ✦ Working on the server

From a computer at home, or from anywhere over Tailscale (the same address, or the machine name `myserver`):

```bash
ssh myserver@192.168.0.10
cd ~/homeserver && claude
```

## ✦ How to

Most of these start the same way: open Claude in the repo on the server (above), say what you want, and let it follow the README it points to. [CLAUDE.md](CLAUDE.md) keeps it to the safe steps: it never runs sudo or reads a secret, checks every config before a restart, and stops when an output differs from the docs.

- **Fix a bug.** Tell Claude what you saw: the page or app, roughly when, what you expected, and any message on the screen. It reads that service's README, its status and its logs (filtered where the README says so), finds the cause and fixes it, with a test where the code has tests, and gives you the roll-out steps (the service's README says what to restart or rebuild). Run them, check the fix where you saw the bug, then say "commit it" (or "undo it"). If the dashboard's Health section is yellow, start there: it names the container, backup, certificate or disk that's wrong.
- **Run the tests.** Each README has its line ("Running it" in [dashboard/README.md](dashboard/README.md#running-it), for example). All of them, on the server (which has no Node): `docker run --rm -v "$HOME/homeserver:/w:ro" -w /w node:22-alpine node --test dashboard/stats.test.mjs dashboard/keys-crypto.test.mjs dashboard/theme.test.mjs stremio/web/addon-fetch.test.mjs` (anywhere with Node: `node --test dashboard/*.test.mjs stremio/web/*.test.mjs`), then `python3 -B -m unittest discover -s <folder>` for each of `dashboard/keys`, `dashboard/updates`, `files`, `zomboid`, `system/health-status`, `system/tailscale-status`, `system/energy-status` and `system/updates`.
- **Undo a change.** Every change is a commit: `git log --oneline` lists them, and `git revert <commit>` undoes one as a new commit. Then roll it out as that change was rolled out (the README of each folder it touched says what to restart or rebuild). An app's new build instead: "Rolling back" in [system/updates/README.md](system/updates/README.md#rolling-back).
- **Update the system and the apps.** The dashboard's Updates page runs the update jobs: system updates, new builds of the apps on moving tags, and a restart when Ubuntu asks for one ([system/updates/README.md](system/updates/README.md)). An app pinned to a version moves on with a change here: its README's update notes ("Updating"; "Update" in Files and the Vault, "Upgrading Authelia" in Authelia).
- **Add a service.** "Adding a service" in [proxy/README.md](proxy/README.md) is the checklist: its own folder and Compose file, no published ports, a Caddy entry behind sign-in, a tile in `dashboard/site/apps.json`, and its place in Files' masks and in the backups.
- **Add or change a theme.** "Add a theme" in [dashboard/README.md](dashboard/README.md#themes): the dashboard's stylesheet, a palette the apps follow, the terminal's colours, and a logo and favicon.
- **Check it's healthy.** The dashboard's Health section, and "Check it works" in a service's README, where it has one.
- **Restore from a backup.** [system/backup/README.md](system/backup/README.md): one service's data, or the whole server after a reinstall.

## ✦ Looking after it

The jobs that come up by hand, and where each is written down. The READMEs have the exact lines; sudo steps are yours to run ([CLAUDE.md](CLAUDE.md)).

| I need to… | Go to |
|---|---|
| Update Ubuntu and the apps | The dashboard's Updates page ([system/updates/README.md](system/updates/README.md)). An app pinned to a version (Caddy, Authelia, Jellyfin and the rest): its README's update notes, such as "Updating" in [proxy/README.md](proxy/README.md#updating) |
| Restart a service, or apply a change to its config | Its README ("Running it" or "Day to day"). A changed `.env` needs a recreate, not a restart ([CLAUDE.md](CLAUDE.md)) |
| Check everything is running | The dashboard's Health section, and how it's made: [system/README.md](system/README.md#health-status-for-the-dashboard-health-status) |
| Check the certificates, or fix a failed renewal | "A certificate isn't renewing" in [proxy/README.md](proxy/README.md#running-it) |
| Add a user, or change a password | "Add a user or change a password" in [authelia/README.md](authelia/README.md) |
| Let another computer log in with SSH, or see who logged in | "Add another computer's SSH key" and "Who logged in" in [terminal/README.md](terminal/README.md) |
| Shut the browser terminal off in an emergency | "Turn it off in an emergency" in [terminal/README.md](terminal/README.md) |
| Check the backups ran, or restore from one | [system/backup/README.md](system/backup/README.md); Health shows the last backup |
| Add films | "Adding films" in [jellyfin/README.md](jellyfin/README.md#adding-films), over the [SMB share](system/samba/README.md) |
| Share the game with a friend | [zomboid/README.md](zomboid/README.md#sharing-with-friends-over-tailscale) |
| Free up disk space | Old images and logs: [system/README.md](system/README.md#docker-logs-dockerdaemonjson) |
| Change the electricity rate | [system/energy-status/README.md](system/energy-status/README.md#changing-the-rate) |
| Wake the server from a Windows PC | [tools/README.md](tools/README.md) |
| Change a personal value (the domain, an address, the user) | [Make it yours](#-make-it-yours) |
| Understand why something was built this way | "How it works" in [proxy/README.md](proxy/README.md#how-it-works), and "How it's reached, and why" in each service's README |

## ✦ Make it yours

The personal values written into the files. On your server, Claude asks you for each one and writes it in before the first start ([docs/setup.md](docs/setup.md), step 7): this table is its checklist. Afterwards no old value you changed should be left anywhere in the repo, READMEs included (`grep -rn --exclude-dir=.git -e <value> .`).

| Value | Here | Change it in |
|---|---|---|
| Domain | `example.com` | `proxy/Caddyfile`, `authelia/config/configuration.yml`, `dashboard/site/apps.json`, `dashboard/site/theme.js` (the cookie's `Domain`: wrong, and the apps quietly stay Callisto), `dashboard/Caddyfile` (`frame-src`: wrong, and every app opens blank inside the dashboard), `dashboard/site/app.js` (`FRAME_ALLOW`: wrong, and the terminal can't paste), the compose files' addresses and `*_ORIGIN`s, `system/health-status/health_status.py` (`CERTS`), `stremio/web/Dockerfile`, and the tests. `grep -rl --exclude-dir=.git example.com .` lists every file that has it |
| User | `myserver`, `/home/myserver`, uid 1000, which is required (compose files set `user: "1000:1000"`, and `terminal/Dockerfile` and Zomboid's base image have uid 1000 built in) | `system/backup/backup.sh`, `system/updates/homeserver-update.sh`, `files/compose.yaml`, `terminal/compose.yaml`, `system/samba/smb.conf`, and the paths in the READMEs' restic commands: `grep -rn /home/myserver --include='*.md' .` |
| Server name | `myserver` (hostname and Tailscale machine) | `dashboard/site/index.html` and `offline.html` (headings and summaries). Here it's the same word as the user: where it names the user (a path under `/home/`, `user@`, a file owner, a uid, `force user`) it's the User row; where it names the machine, this one |
| GitHub | the repo `BriggsIT/Callisto-UX`; SSH keys imported from `your-github-user` | the clone line in [docs/setup.md](docs/setup.md) and the whole-server restore in [system/backup/README.md](system/backup/README.md) |
| Server address | `192.168.0.10` | the Cloudflare records ([proxy/README.md](proxy/README.md)), `dashboard/site/app.js` (`ROUTE`), the Tailscale route, `tools/WakeServer.ps1` |
| Trusted desktop | `192.168.0.20` | `authelia/config/configuration.yml` (both `networks` lists), `proxy/Caddyfile` (every `remote_ip`) |
| Home network | `192.168.0.0/24` | `authelia/config/configuration.yml`, `system/samba/smb.conf`, the `ufw` lines, `dashboard/site/app.js` (it counts only `192.168.` addresses as "on the home network") |
| Network card | its MAC, `AA-BB-CC-DD-EE-FF` (`aa:bb:cc:dd:ee:ff` in netplan), and `eno1` | `system/netplan/` (`match: macaddress:`: with another card's, the card gets no config and `netplan try` rolls back), `tools/WakeServer.ps1`, the `ufw` lines |
| Media drive | its whole `/dev/disk/by-id/` name (`ls -l /dev/disk/by-id/`: `ata-…` for SATA, `nvme-…` for NVMe): `ata-YOUR_DRIVE_MODEL_SERIAL`; label `media-hdd` | [system/README.md](system/README.md#media-filesystem-mntmedia), "Set it up again" |
| Sign-in name | `yourname`, display name `Your Name`, in the `admins` group, with its email | `authelia/config/users_database.yml` and its `.example`; the Jellyfin user in [jellyfin/README.md](jellyfin/README.md) ("First time", step 8). Only your own user gets `admins`: the terminal, Files, Keys, Zomboid and Updates ([authelia/README.md](authelia/README.md)) |
| Docker ranges | `172.16.47.0/24` (terminal), `10.47.0.0/24` (Jellyfin) | `proxy/compose.yaml`, only if one clashes with a network you already have. The terminal's is also in its SSH rule in `ufw` and in `authorized_keys`: change all three together; Jellyfin's is also its Known proxies setting |
| Time zone, locale | `Europe/London`, en-GB, £ | `authelia/compose.yaml`, `jellyfin/compose.yaml`, the language settings in [jellyfin/README.md](jellyfin/README.md) ("First time"); `dashboard/site/*.js`, and the £ and date-format checks in `dashboard/stats.test.mjs`. Leave the tests' `TZ` lines on `Europe/London` (`dashboard/stats.test.mjs`, `system/energy-status/test_energy_status.py`): their clock-change dates are the UK's |
| Electricity | the unit rate, the day it starts and the bill day; `REST_W` | `dashboard/site/energy-rates.json`, `system/energy-status/energy_status.py` |
| Stream add-on | `stream-addon.example.net`, the add-on whose stream lookups go out from the server ("No audio in the browser" in [stremio/README.md](stremio/README.md)) | `stremio/web/addon-fetch.js`, `proxy/Caddyfile` (`reverse_proxy` and `Host`) and `stremio/web/addon-fetch.test.mjs`. Skip it if none of your add-ons ties its stream links to the connection that asked for them: the lookups then just go straight from the browser. Its stream addresses must have one settings part before `/stream/` (`https://<host>/<settings>/stream/<type>/<id>.json`): for any other shape, change `path_regexp` in `proxy/Caddyfile` too, or its streams won't list in the web app. |
| Services you don't run | | Their tiles in `dashboard/site/apps.json`, and empty stand-ins for the paths `files/compose.yaml` masks for them (FileBrowser won't start without every one). The update jobs and the backups skip a service that isn't running. |

Then run the tests: each README has its line (for example [dashboard/README.md](dashboard/README.md#running-it)).

## ✦ Docs

- [Plan](docs/plan.md): the machine itself, what's to do, what's done and open questions.
- [Setup](docs/setup.md): from a blank machine to every service, with Claude Code doing most of it.
- [CLAUDE.md](CLAUDE.md): the rules for Claude Code on this server.

## ✦ Repo conventions

- One folder per service, each with its own Docker Compose file.
- Never commit secrets: put them in `.env` files and gitignore them. Don't print them either (no `cat .env`).
- Services publish no ports and are reached through Caddy at `https://<name>.example.com`. They join the `proxy` Docker network, unless they trust a header Caddy sets, have no login, or fetch any URL they're asked for: those get a network of their own shared with Caddy only, declared in `proxy/compose.yaml` (files, stremio, zomboid, jellyfin, keys, updates, terminal, dashboard). Checklist: "Adding a service" in [proxy/README.md](proxy/README.md). The one exception to "no ports": the Project Zomboid server's two UDP game ports ([zomboid/README.md](zomboid/README.md)).
- Every app gets a tile on the dashboard: one entry in `dashboard/site/apps.json`.
- Host-level config (not Docker) lives in `system/`, mirroring where it goes under `/etc`.
- `.gitignore` excludes every `.env`. Don't run `docker compose config` or `docker inspect caddy` where others can see: both print the token.
- Every service folder has its own `README.md` (host config: system/README.md and its subfolders' READMEs): what it is, first-time setup, day to day. Keep each service's instructions there, not here.
- Open items live under "Up next" above, and roll-out follow-ups under "To do" in [docs/plan.md](docs/plan.md); when one is done, move it to "Done" in docs/plan.md.

## ✦ Licence

MIT: see [LICENSE](LICENSE). The fonts in `dashboard/site/fonts/` keep their own SIL Open Font License (the `OFL-*.txt` files beside them).
