# Project Zomboid

Part of [Callisto](../README.md).

A Project Zomboid dedicated server on myserver, for you and friends over Tailscale. You run it from the dashboard's **Zomboid** page (`https://example.com/#zomboid`, the Zomboid tile), so day to day there's no SSH:

- start, stop and restart (a restart always updates the game first), and save now;
- the console, and any console command;
- players online, kick and ban, unban, the whitelist, new accounts and access levels;
- a message to everyone;
- server settings (`servertest.ini`), sandbox settings (`servertest_SandboxVars.lua`), mods and the game's memory.

Settings, sandbox, mods and memory apply the next time the game starts: the page says so, and shows a reminder until you restart.

It's Build 42, Steam's default branch. Build 42 has been the stable branch, with multiplayer, since 42.20 (29 Jul 2026); 42.22.2 was the latest stable on 9 Nov 2026. The server always updates to whatever Steam's default branch has, so it matches your friends' games.

## What runs

One container, `zomboid`, built by `Dockerfile` from `cm2network/steamcmd` (SteamCMD on Debian 13, as uid 1000), plus Python. Its entrypoint is `supervisor.py` (standard-library Python). It:

- **Updates before every start.** SteamCMD installs or updates the dedicated server (Steam app 380870, anonymous login, `validate`). An out-of-date server turns away players whose game has updated. If Steam can't be reached, it starts the copy it has and says so in the console.
- **Runs the game as a child process** with `-Xmx<memory>g -Drconlo=true -- -servername servertest -cachedir=/data/Zomboid`. Java options go before `--`, game options after it (the PZ wiki's "Startup parameters").
- **Restarts it after a crash:** after 10 s, then 20 s, 40 s and so on, up to 5 minutes. A run of 10 minutes or more resets the wait. It doesn't restart a game you stopped. A stop is saved in `data/state.json`, so it lasts across reboots and container restarts.
- **Stops it properly.** Stop, Restart and `docker stop` type `quit` on the game's console, which saves the world and exits. If the game hasn't quit after 90 s, it's stopped with SIGTERM, then SIGKILL. Docker waits 2 minutes (`stop_grace_period`).
- **Keeps the console:** the last 2000 lines in memory for the page. Every line also goes to `docker logs zomboid`, capped at 30 MB. The RCON and admin passwords and the join password are replaced by `******` in both.
- **Talks RCON on 127.0.0.1 only.** The game's RCON listens on port 27015 inside the container, with a random password, bound to 127.0.0.1 by `-Drconlo=true` (otherwise the game listens on every interface, and Caddy could reach it). The port is never published. Nothing but the supervisor uses it.
- **Serves the page's API** on port 8080 inside the container.

### The data folder

`data/` (gitignored, masked from Files):

| Path | What | Backed up |
|---|---|---|
| `data/server/pz/` | The game, as SteamCMD installs it, with Workshop downloads. About 10 GB. | No: downloaded again on the next start. |
| `data/server/steamcmd/`, `data/server/home/` | SteamCMD (copied from the image on first start, because it updates itself in its own folder and the container's root is read-only) and its caches. | No |
| `data/Zomboid/` | The game's own folder: `Saves/` (the world), `db/servertest.db` (accounts, bans, access levels), `Server/` (settings, sandbox, spawn regions), `Logs/`. | Yes, except `backups/` (the game's own zip copies of the world) |
| `data/secrets.json` | The RCON password and the in-game `admin` account's password, made at first start. Mode 600. | Yes |
| `data/state.json` | Running or stopped, and the memory setting. | Yes |

The supervisor sets a umask of 077, so everything the game writes is readable by you (uid 1000) only.

## How it's reached, and why

- **The game: UDP 16261 and 16262.** 16261 takes the first connection; 16262 is the direct connection each player gets after it. Both are published on the host (IPv4 only). This is **the one exception to "only Caddy publishes ports"** ([proxy/README.md](../proxy/README.md)). Docker's rules come before `ufw`, so these two ports are open whatever `ufw` says: to the home network and the tailnet. Nothing on the internet reaches them, because the router forwards no ports to the server: check it has none, and keep UPnP off on it (the supervisor fixes the game's own UPnP setting at false). Friends reach them over Tailscale, and the tailnet policy lets them reach nothing else ("Sharing with friends", below). Players also need an account, which only you can make (`Open=false`, below), and the join password if you set one.
- **The page: `https://example.com/#zomboid`.** It's part of the dashboard (`dashboard/site/zomboid.js`). Its API is `/api/zomboid/...` on the same address:
  - Caddy sends `/api/zomboid/*` to `zomboid:8080`, after `import authelia`. It strips the sign-in cookie on the way.
  - Authelia requires two-factor, from Tailscale (`100.64.0.0/10`) or the trusted desktop (`192.168.0.20`) only, like the terminal: the console can run any command on the game. Anyone else is refused, and the page says so. The rule matches the path in any letter case, because Caddy's path matching ignores case.
  - Only Caddy can reach the API: it's on the Docker network `zomboid` (internal, created in `proxy/compose.yaml`), shared with Caddy and nothing else.
  - The API refuses any change (POST or PUT) whose `Origin` isn't `https://example.com`, as the Keys page does. Other sites can't start, stop or command the server with your sign-in.
  - Every request is checked before anything happens: sizes (64 KB at most), types, names and values. Player names, passwords and messages can't contain `"` or `\`, so they can't break out of the console command they go into. A console command is one printable line of up to 500 characters. The supervisor runs SteamCMD and the game with argument lists, never a shell.
- **Downloads** (SteamCMD, Workshop mods) go through a second Docker network, `internet` (it shows as `zomboid_internet`), which only this container is on.
- **The container** runs as uid 1000 with no capabilities, `no-new-privileges`, a read-only root, and `/tmp` in memory (allowed to run code, because the game's SQLite driver loads its library from there). It writes only to `data/`. It has no Docker socket. `mem_limit: 11g`: the largest heap the page offers (8 GB) plus about 3 GB that Build 42 uses outside it, so if the game ever runs away with memory, it's the game that gets stopped, not other services.
- **Mods are code.** Lua mods run inside the server. The Indie Stone warned in October 2026 that Java mods can change the game itself, and in April 2026 removed 14 Workshop mods that wrote malicious files outside the game folder. The container limits what a bad mod can do (no other containers, no host files outside `data/`), but it can still reach the internet and the home network (not your Tailscale devices: [system/README.md](../system/README.md#firewall-ufw)). Only add mods you trust.
- **Admin in game is admin of the server.** Anyone you make **admin** can change every server option in game (`/changeoption`), `Mods` and `WorkshopItems` included, and the server loads what they set at its next start. So give admin only to people you'd trust with myserver itself.

### Memory

The page offers 2 to 8 GB for the game's Java heap. The default is **6 GB**: enough for Build 42 with a few players and some mods. Build 42 also uses roughly 3 GB outside the heap, as it streams the map. The 6 GB default suits a 16 GB server where the other services use around 3 GB: budget the heap plus about 3 GB for the game, plus everything else. On a smaller server, choose 2 to 4 GB on the page before the first start (and lower `mem_limit` in `compose.yaml` to the heap plus 3 GB). Raise it if the console shows `OutOfMemoryError`, or the game lags with more players or big mods. Lower it if the dashboard's memory meter goes hot. A change applies at the next restart.

## First time

Commands on the server, in this order. Steps 1 and 2 restart Authelia and Caddy, so check each config first: a config they refuse takes every site down. Run them from an SSH session, not the browser terminal: step 2 restarts the proxy, which drops the browser terminal.

```bash
cd ~/homeserver && git pull

# 1. Authelia: the Zomboid page rule. Restarting logs everyone out.
cd ~/homeserver/authelia
docker compose run --rm --no-deps authelia authelia config validate   # expect no errors
docker compose restart authelia

# 2. Caddy: the /api/zomboid route, and the "zomboid" network (created here, so before step 5).
#    Recreate, not reload: the Caddyfile is a single-file mount, and the new network needs a recreate.
cd ~/homeserver/proxy
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile   # "Valid configuration"
docker compose up -d --force-recreate
docker logs caddy 2>&1 | tail -5                          # no errors

# 3. Backups (you: sudo asks for your password): save the world first, freeze it with the others, skip the game files.
cd ~/homeserver/system/backup && sudo install -m 755 backup.sh /usr/local/sbin/restic-backup

# 4. The data folder, then FileBrowser with its new mask, before anything secret is in the folder.
cd ~/homeserver/zomboid
id -u                                                     # must print 1000 (the container runs as 1000)
mkdir -p data                                             # before the first start, or Docker makes it root's
cd ~/homeserver/files && docker compose up -d && docker compose ps   # recreated with the zomboid/data mask; "healthy" after about 30 s

# 5. The server. The first start downloads the game (about 10 GB) and creates the world: 10 to 20 minutes.
cd ~/homeserver/zomboid
docker compose up -d --build
docker compose logs -f                                    # Ctrl+C stops watching. Wait for "SERVER STARTED".
```

The dashboard needs no restart: its files (`zomboid.js`, `apps.json`) are served straight from the folder. Reload the page.

Then, in a browser (you):

1. Open the dashboard from the trusted desktop, or from the phone on Tailscale. The **Zomboid** tile has a green dot. Open it: the state says "Running.", with the version and Steam build. The console shows the game's output.
2. **Your own account.** In Players, make an account for yourself (a username and a password of your choice). In the same section, type that username, choose access level **admin**, and **Set level**. You now administer the server in game too.
   - The game also has a built-in `admin` account. Its password was generated at first start and is in `data/secrets.json`: you don't need it.
3. In Server settings, set at least **PublicName** (the server's name in the game) and **ServerWelcomeMessage**. Optionally a **join password**: friends then need it as well as their account. Leave **Open** off. Save, then **Restart** (two clicks).
4. In Project Zomboid on a PC at home: **Join**, then add a server with IP `192.168.0.10` (at home), port `16261`, your username and password. You should spawn in.
5. Share the server with friends: next section.

## Sharing with friends over Tailscale

Each friend installs Tailscale (free) and accepts a share of myserver. A share lets them reach myserver only, not your other devices or your home network. With the policy below, they can reach the game's two ports and nothing else on it.

### 1. Change the tailnet policy first (you)

Do this **before** sharing. Tailscale's default policy lets every source reach every port, and "every source" (`*`) includes users myserver is shared with. They would reach SSH and Caddy too. Most sites would still ask for your password and two-factor, but friends' devices have Tailscale addresses too, and some sites let any Tailscale address through without it, if you run them: Stremio's streaming server (`stremio-server.example.com`, no sign-in at all), Jellyfin (`jellyfin.example.com`, its own password only) and the Windows share on port 445 (its own password only). So the policy is what keeps them out: change it before sharing, and never put the default back while myserver is shared.

1. Find myserver's Tailscale address. Admin console → **Machines** → myserver: the **Tailscale IPs** column, the one starting `100.`. Or on the server, `tailscale ip -4`. Or the dashboard's Tailnet section: myserver's card shows it.
2. Admin console → **Access controls** → the JSON editor. Make the changes below. The `ssh` section and anything else in the file stay as they are.

If your policy has `"grants"` (the current default):

```diff
 {
+	// myserver's Tailscale address (admin console > Machines > myserver).
+	"hosts": {
+		"myserver": "100.x.y.z",
+	},
+
 	"grants": [
-		{"src": ["*"], "dst": ["*"], "ip": ["*"]},
+		// Your own devices, tagged devices and the server's own subnet route: everything, as before.
+		// ("*" also matches friends myserver is shared with, so they're left out here.)
+		{"src": ["autogroup:member", "autogroup:tagged", "192.168.0.10/32"], "dst": ["*"], "ip": ["*"]},
+		// Friends myserver is shared with: Project Zomboid's two UDP ports on myserver, nothing else.
+		{"src": ["autogroup:shared"], "dst": ["myserver"], "ip": ["udp:16261-16262"]},
 	],
```

If it has `"acls"` instead (the older form of the same default):

```diff
 {
+	"hosts": {
+		"myserver": "100.x.y.z",
+	},
+
 	"acls": [
-		{"action": "accept", "src": ["*"], "dst": ["*:*"]},
+		{"action": "accept", "src": ["autogroup:member", "autogroup:tagged", "192.168.0.10/32"], "dst": ["*:*"]},
+		{"action": "accept", "src": ["autogroup:shared"], "proto": "udp", "dst": ["myserver:16261-16262"]},
 	],
```

Replace `100.x.y.z` with myserver's address, then **Save**. The editor checks the file and refuses one it can't read. Your devices keep everything they had: every port on myserver, the `192.168.0.10/32` route (so `example.com` works away from home), and the default `ssh` rule (Tailscale SSH to your own devices, in check mode).

Why each part: `autogroup:member` is everyone in your tailnet, and doesn't include users from shared devices. `autogroup:tagged` and `192.168.0.10/32` are the rest of what `*` covered: tagged devices (if you have any) and traffic from the approved subnet route. `autogroup:shared` is every user who has accepted a share. A rule for them only applies to machines shared with them, here just myserver.

### 2. Share myserver with a friend (you)

1. Admin console → **Machines** → myserver → the **⋯** menu → **Share**.
2. **Share by email** (each address gets a single-use invite), or **Copy invite link** and send it yourself. Treat a link like a password: whoever accepts it can reach myserver's game ports. Unused invites expire after 30 days.
3. Your friend signs in to Tailscale with any account and accepts. They need to be the Owner or an Admin of their own tailnet, which a personal account is. Their own devices then see myserver; nobody else in their tailnet does.
4. Make their account on the Zomboid page: Players → **New account**, their username and a password. Send them both, with myserver's address.

Tagged devices: myserver isn't tagged, and doesn't need to be. Tagged machines can be shared too (the tags aren't visible to the other tailnet). On your friend's side, only a person can accept a share, so their tagged devices (if they have any) can't use it.

To stop sharing: Machines → myserver → **Share** → the invite or person → **Revoke**. To lock someone out of the game as well, ban them or remove their account's access on the page.

What the share gives them, and doesn't: shared machines don't pass on subnet routes, so friends can't reach `192.168.0.10` or anything else at your home. myserver is quarantined in their tailnet: it can answer them, but can't start connections to their devices.

### 3. Your friend joins (them)

1. Tailscale on, signed in. myserver appears in their Tailscale app with an address starting `100.`. It's normally the same as yours, but it can differ: they use the one their app shows.
2. Project Zomboid → **Join**. Add a server: **IP** that `100.x.y.z` address, **Port** `16261`, the server's join password if you set one, and the **username and password** you made for them. Join.
3. Workshop mods download as they join. Their game must be on Steam's default branch, like the server.

### The whitelist

The server is closed: `Open=false`, set on its first start. Only accounts in the server's database can join, and you make those on the page (Players → New account, the game's `adduser` command). That list of accounts is the whitelist. **Add to whitelist** and **Remove from whitelist** send the game's `addusertowhitelist` and `removeuserfromwhitelist` commands, for players who connected by other means; with `Open=false` you shouldn't need them. If you ever turn **Open** on, anyone who reaches the ports and knows the join password can make their own account.

## Check it works

On the server (Claude can run these, except the `docker logs zomboid` line: it reads `secrets.json`, so it's yours):

```bash
cd ~/homeserver/zomboid && docker compose ps                  # zomboid: healthy
docker port zomboid                                           # only 16261/udp and 16262/udp, on 0.0.0.0
docker exec caddy wget -qO- http://zomboid:8080/api/zomboid/health          # {"ok": true}: Caddy reaches the API
docker exec dashboard wget -qO- -T 3 http://zomboid:8080/api/zomboid/health; echo "exit $?"   # fails: nothing else can
curl -s -o /dev/null -w '%{http_code}\n' --resolve example.com:443:127.0.0.1 https://example.com/api/zomboid/status   # 403: the server's own requests come from Docker's range, so Authelia refuses
stat -c '%a %n' data/secrets.json data/Zomboid/Server/servertest.ini        # 600 both
docker exec zomboid touch /x                                  # "Read-only file system"
docker exec filebrowser ls -A /srv/home/homeserver/zomboid/data             # nothing: masked
docker logs zomboid 2>&1 | python3 -c 'import json, sys; pw = json.load(open("data/secrets.json"))["rcon"]; print(sys.stdin.read().count(pw))'   # 0: the RCON password never reaches the logs (and isn't printed here)
docker exec zomboid grep -i ':6987 .* 0A ' /proc/net/tcp /proc/net/tcp6   # RCON (27015 = 0x6987) listening: 0100007F:6987 or ...FFFF00000100007F:6987 is 127.0.0.1 only; 00000000:6987 or 32 zeros:6987 is every interface (Caddy only)
```

In the browser (you):

- From the trusted desktop or the phone on Tailscale, the Zomboid page shows the server running. Send `players` from the console: the reply lists who's on.
- From another device on the home Wi-Fi with Tailscale off, the dashboard loads after sign-in, but the Zomboid page says it only works from Tailscale or the trusted desktop.
- From a friend's device (or your laptop signed in to a second, personal Tailscale account that myserver is shared with):
  - Project Zomboid joins at myserver's `100.x` address, port 16261.
  - `https://example.com` doesn't load: the home route isn't shared.
  - `https://100.x.y.z` (myserver's address) times out: the policy allows the game ports only.
  - `ssh myserver@100.x.y.z` times out too.
  - `curl -m 5 --resolve stremio-server.example.com:443:100.x.y.z https://stremio-server.example.com/` times out (if you run it): Stremio's streaming server, which lets Tailscale addresses in without sign-in, is out of their reach.
  - `curl -m 5 --resolve jellyfin.example.com:443:100.x.y.z https://jellyfin.example.com/` times out (if you run it): Jellyfin, which asks only for its own password, is out of reach too.
  - On Windows, `Test-NetConnection 100.x.y.z -Port 445` fails (if you run it): so is the Windows share ([system/samba/](../system/samba/README.md)).
- After the next nightly backup: `restic ls latest /home/myserver/homeserver/zomboid/data` (root shell as in [system/backup/README.md](../system/backup/README.md), step 3) lists `Zomboid/` and `secrets.json`, and no `server/`.

Tests (anywhere with Python 3.13 or later; they run a stand-in for the game, `fake_game.py`): `python3 -m unittest discover -s zomboid`.

## Day to day

Everything is on the Zomboid page. Stop, Restart, Kick, Ban and removing the join password need a second click within 5 s.

- **Updates:** Project Zomboid on Steam updates, your friends' games update, and they can't join until the server has. **Restart** the server: it updates first. A plain Start updates too.
- **Console:** `help` lists the game's commands. `quit` is refused: use Stop, or the server would count it as a crash and start again.
- **Settings:** each setting is typed like its current value: true/false, a whole number, a number, or one line of text. Hidden: every password and token, and the mod lists (in Mods). Fixed: the ports, RCON, UPnP (off, so the game never opens ports on your router: friends come in over Tailscale) and the game's own IDs. The join password can be set or removed, never read. Don't use the game's `changeoption` command: settings are edited here, and the game writes the file when it starts.
- **Sandbox:** only plain values (numbers, true/false, text) can change, each keeping its type. The game runs this file as code, so if it ever holds anything else, the page shows which line and edits nothing. Some sandbox settings only affect a new world or parts of the map nobody has visited yet.
- **Mods:** two lists, one ID per line:
  - **Workshop item IDs**: the number at the end of the mod's Steam Workshop address (`...filedetails/?id=2392709985`).
  - **Mod IDs**: on the Workshop page ("Mod ID: ..."); a Workshop item can hold several. Build 42 writes them with a backslash in front (`Mods=\ModA;\ModB`); the page adds it.
  - Then Restart. Check the console for errors as it starts. A map mod also needs its map folder in the **Map** setting, before `Muldraugh, KY`.
- **Memory:** pick it, **Set**, then Restart.
- **Logs:** the page shows the last 2000 lines (and the new run's lines after a restart, without a reload). On the server: `docker logs zomboid`, and the game's own logs in `data/Zomboid/Logs/`.
- **After a `git pull` that changes `supervisor.py` or the `Dockerfile`:** `cd ~/homeserver/zomboid && docker compose up -d --build`. It saves and stops the game, and starts it again on the new code.
- **Leave it stopped:** Stop on the page. It stays stopped across reboots until you press Start. (`docker compose stop` stops the whole container, page API included, so the tile turns red and only `docker compose start` brings it back.)

## Updating

- **The game:** every start, from Steam's default branch. There's no beta branch here: your friends' games would have to match it.
- **The base image** has no version tags, so it's pinned by digest. To move it on: look up the current `steam-trixie` digest (Docker Hub, `cm2network/steamcmd`, Tags), put it in the `FROM` line of `Dockerfile` with the date, then `docker compose build --pull && docker compose up -d`. For Debian's security fixes without moving the base: `cd ~/homeserver/zomboid && docker compose build --no-cache && docker compose up -d`. A plain rebuild reuses the cached `apt-get upgrade` layer and installs nothing new.

## Backups and restore

- **What:** the nightly backup (03:30) keeps `data/Zomboid` (the world, accounts, settings, logs), `secrets.json` and `state.json`. It leaves out `data/server` (the game and SteamCMD: downloaded again on the next start) and `data/Zomboid/backups` (the game's own zip copies of the world, made at each start: the snapshots already keep the world).
- **Keeping the world consistent:** first the backup asks the game to save (`docker exec zomboid python3 /app/supervisor.py save`). That waits up to 60 s for the game to log `Saving finish`. Then it freezes the container (`docker pause`) with Authelia, Vaultwarden, FileBrowser and Jellyfin while restic reads, usually about a minute. Anyone playing at 03:30 freezes for that minute and may be disconnected. If the game isn't running, there's nothing to save, and that step does nothing.
- **Restore the world** from a snapshot (root shell as in [system/backup/README.md](../system/backup/README.md), step 3; `latest`, or an ID from `restic snapshots`). Stop the server on the page first, so the game can't write over it:

  ```bash
  restic restore latest --target / \
    --include /home/myserver/homeserver/zomboid/data/Zomboid/Saves \
    --include /home/myserver/homeserver/zomboid/data/Zomboid/db \
    --include /home/myserver/homeserver/zomboid/data/Zomboid/Server --delete
  ```

  Then Start on the page. `--delete` removes files that aren't in the snapshot, inside those three folders only, so newer map files can't mix with the older world.
- **The whole server:** see "Restoring for real" in [system/backup/README.md](../system/backup/README.md). The game downloads again on its first start.

## Known limits

- **Tested against the real game (Build 42) on the reference build:** the first start, the admin password step and `SERVER STARTED`. Not yet confirmed against the real game: the page's "Running." (needs RCON), the `Saving finish` line, RCON's double answer to a login, the B42 mod-ID format and the shape of the B42 settings files; if the Sandbox section refuses the file, that's where to look. RCON is bound to 127.0.0.1 with `-Drconlo=true`, a switch read from older builds' code: the page only says "Running." once RCON answers, so that shows it works. If Build 42 ignores the switch, RCON still works, on every interface inside the container, which only Caddy can reach; the `/proc/net/tcp` line in "Check it works" shows which.
- **Commands:** the player commands (`kickuser`, `banuser`, `unbanuser`, `addusertowhitelist`, `removeuserfromwhitelist`, `adduser`, `setaccesslevel`, `servermsg`, `save`) and the access levels (user, priority, observer, gm, moderator, admin) are Build 42's as documented. The game's reply is shown as it comes. If it says it doesn't know a command, use the console. Build 42's custom roles aren't on the page.
- **Players online** come from RCON's `players`, every 10 s while the page is open. The game may log each RCON connection in its console.
- **The page doesn't edit** spawn regions or the other files in `data/Zomboid/Server/`. Map mods need the Map setting by hand.
- **A failed first start can leave an empty database.** If the game stopped on its very first start before it made its tables, later starts fail on `db/servertest.db`. If the console shows a database error and `ls -l data/Zomboid/db/` shows `servertest.db` at 0 bytes, delete that file (it holds nothing) and Start again.
- **Updates only at start.** The server doesn't notice a new version on its own: restart when friends say they can't join after an update.
- **Home network:** Docker bypasses `ufw`, so every device on the home network can reach the game ports too. They still need an account.
- **SteamCMD fails with "needs to be online" or `CreateBoundSocket ... (38)`** while the internet works: Docker Engine 29.4.2's default seccomp profile (a mitigation for CVE-2026-31431) breaks SteamCMD, and 29.4.3 fixes it ([Docker's post](https://www.docker.com/blog/mitigating-cve-2026-31431-copy-fail-in-docker-engine), [a report with the same symptom](https://discourse.cubecoders.com/t/docker-29-4-2-breaks-steamcmd-in-amp-containers-with-createboundsocket-error-fix/39874)). Check `docker version --format '{{.Server.Version}}'` and update Docker with apt.
- **`Property Name not found: WindowShape`** (WorldGen) on every start is harmless: a leftover in Build 42's own tile definitions, also seen on other servers with no mods ([discussion](https://steamcommunity.com/workshop/filedetails/discussion/3628736763/780947379776179454/)).

## Sources

- The Indie Stone on Steam: [Build 42.20.0 Stable Released](https://store.steampowered.com/news/app/108600/view/1839676055882259) (29 Jul 2026), [42.22.2 STABLE Released](https://store.steampowered.com/news/app/108600/view/1848664643355564) (9 Nov 2026), [A Note on Java Mods and Modding](https://store.steampowered.com/news/app/108600/view/1847286114028340), [Patching a Zero Day Exploit](https://store.steampowered.com/news/app/108600/view/1829528821304702).
- PZ wiki: [Dedicated server](https://pzwiki.net/wiki/Dedicated_server), [Startup parameters](https://pzwiki.net/wiki/Startup_Parameters), [Admin commands](https://pzwiki.net/wiki/Admin_commands).
- Tailscale: [Sharing](https://tailscale.com/kb/1084/sharing), [Policy syntax](https://tailscale.com/kb/1337/policy-syntax) (autogroups, hosts), [Grants syntax](https://tailscale.com/kb/1538/grants-syntax), [ACL samples](https://tailscale.com/kb/1192/acl-samples) (the default policy).
- Cross-checked against other Project Zomboid Docker setups that start the real server in CI: [heyvaldemar/zomboid-server-docker-compose](https://github.com/heyvaldemar/zomboid-server-docker-compose), [SWATPeaceKeeper/zomboid-server-docker](https://github.com/SWATPeaceKeeper/zomboid-server-docker), [Danixu/project-zomboid-server-docker](https://github.com/Danixu/project-zomboid-server-docker).
