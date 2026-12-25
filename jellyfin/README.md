# Jellyfin

Part of [Callisto](../README.md).

`https://jellyfin.example.com` is [Jellyfin](https://jellyfin.org): your own films and shows (disc rips, say), played in the browser (the dashboard's **Jellyfin** tile opens it inside the dashboard) and in Jellyfin's TV and phone apps. Files are copied in over a Windows share ([system/samba/](../system/samba/README.md)) and played as they are wherever the device can; anything it can't play, Jellyfin converts on the fly with the GPU. The settings below were tested with full-quality 1080p Blu-ray remuxes (H.264 or VC-1, with DTS or TrueHD audio).

## What runs

- **`jellyfin`**: Jellyfin's own image, `jellyfin/jellyfin:12.4` (its digest is in `compose.yaml`). It runs as uid 1000 with no capabilities and `no-new-privileges`, and can use the Intel GPU's render node (Quick Sync: decoding, encoding and HDR tone mapping). It's on its own Docker network, `jellyfin`, which only Caddy shares. It isn't internal: Jellyfin downloads artwork and film details.
- **Needs a GPU render node** at `/dev/dri/renderD128` (Intel Quick Sync is what's tested): Docker won't start the container without it. With no GPU, delete the `group_add` and `devices` lines in `compose.yaml`; in step 6, skip the `ls -l /dev/dri/renderD128` line and run `touch .env` in place of the two `RENDER_GID` lines (FileBrowser masks `.env` and won't start until it exists); and leave Hardware acceleration at None in step 9. Video is then converted on the CPU (untested).
- The image's own health check (`/health` every 30 s) gives the tile its status dot.

## How it's reached, and why

- **Its own login, not single sign-on.** The TV app can't sign in to Authelia, so Authelia lets `jellyfin.example.com` through without two-factor from Tailscale (`100.64.0.0/10`) and the home network (`192.168.0.0/24`) only, and refuses everyone else (`authelia/config/configuration.yml`), like Stremio's streaming server. Away from home without Tailscale it leads nowhere, as for every service here. Inside those two ranges, Jellyfin's own password is the only lock. If you share the server over Tailscale ([zomboid/README.md](../zomboid/README.md) does, for friends), their devices have Tailscale addresses too, and only the tailnet policy keeps them out ("Sharing with friends" there).
- **Framing:** Jellyfin sends no framing headers, so Caddy adds `frame-ancestors https://example.com`: only the dashboard may put it in a frame.
- **Other sites refused:** Jellyfin lets any website call it, and its setup wizard and restart need no sign-in from home, so Caddy refuses requests that carry another site's `Origin` (as for the streaming server). The TV app sends none. The cost: apps that bring their own web pages (Jellyfin Media Player, the LG and Samsung TV apps) send a different `Origin` and are refused too; the browser and the Android TV app are fine.
- **Third-party container:** Caddy strips the single sign-on cookie before passing a request on (Jellyfin uses no cookies).
- **Real addresses:** the `jellyfin` network has a fixed range, `10.47.0.0/24`, and Jellyfin's **Known proxies** is set to it, so Jellyfin believes the `X-Forwarded-For` Caddy sends and its activity log shows your devices' addresses instead of Caddy's.
- **Its own address for apps:** `JELLYFIN_PublishedServerUrl` makes Jellyfin give apps `https://jellyfin.example.com` instead of its container's address. Auto-discovery on the home network doesn't work (nothing publishes its port), so apps are given the address by hand.

## Where things live

- **`data/`** (`/config` in the container): settings, the database (`data/data/jellyfin.db`), users and watch history, artwork, logs, and the Custom CSS line. Also the subtitles Jellyfin extracts from a rip the first time you turn them on (`data/data/subtitles` and `data/data/attachments`: made again on demand, so left out of backups). Backed up nightly ([system/backup/](../system/backup/README.md)); Jellyfin is frozen for that minute, so a film playing at 03:30 pauses.
- **`/mnt/media/library`** (`/media`, read-only): your films and shows, in `films/` and `shows/`. On the media filesystem ([system/README.md](../system/README.md#media-filesystem-mntmedia)), the same path whatever it's on. **Not backed up**: keep your originals somewhere else (the discs, or another copy). If it's lost, copy the files in again, into the same folders under the same names, and Jellyfin finds them with their watch history.
- **`/mnt/media/cache`** (`/cache`): transcodes, and the image and font caches. Not backed up, and not needed.
- Both media folders are long-syntax mounts with `create_host_path: false`: if the media filesystem isn't mounted, Docker refuses to start Jellyfin, rather than letting it scan an empty folder and drop the library.

## First time

In this order. On a new server, [docs/setup.md](../docs/setup.md) runs them at step 19, after the dashboard and Caddy. Steps that restart Authelia or Caddy check the config first: a config either of them refuses takes every site down.

0. Pull, and check the masks (FileBrowser must hide Jellyfin's `data/` and `.env`):
   ```bash
   cd ~/homeserver && git pull && python3 -m unittest discover -s files
   ```
1. (you) The media filesystem: [system/README.md](../system/README.md#media-filesystem-mntmedia), "Set it up again".
2. (you) Samba and its two `ufw` rules: [system/samba/README.md](../system/samba/README.md), "First time".
3. Authelia: the `jellyfin` rule. Restarting logs everyone out.
   ```bash
   cd ~/homeserver/authelia
   docker compose run --rm --no-deps authelia authelia config validate && docker compose restart authelia   # restarts only if valid
   ```
4. Caddy: the Jellyfin site, the `jellyfin` network (created here) and the theme folder (a new mount, so recreate). First check the network's range is free: both lines must print `0`. If they print `1`, see which network it is (`docker network inspect $(docker network ls -q) -f '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}{{index .Labels "com.docker.compose.project"}}' | grep '10\.47\.'`): `jellyfin 10.47.0.0/24 proxy` is fine, Caddy's own network, made early by an earlier `caddy validate` run (`docker compose run` creates the service's networks). Anything else, stop.
   ```bash
   ip -4 route | grep -c '^10\.47\.'
   docker network inspect $(docker network ls -q) -f '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}' | grep -c '10\.47\.'
   cd ~/homeserver/proxy
   docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && docker compose up -d --force-recreate   # recreates only after "Valid configuration"
   docker logs caddy 2>&1 | tail -5                          # no errors
   ```
5. (you) Backups (Jellyfin frozen during the backup, its own backup zips left out) and the health status (the media filesystem in the Health section):
   ```bash
   cd ~/homeserver/system/backup && sudo install -m 755 backup.sh /usr/local/sbin/restic-backup
   cd ~/homeserver/system/health-status && sudo install -m 755 health_status.py /usr/local/sbin/health-status
   ```
6. Jellyfin's folder and `.env`, then FileBrowser (its masks for them, and the media folder), so Jellyfin's database is never visible to FileBrowser unmasked:
   ```bash
   cd ~/homeserver/jellyfin
   id -u                                                     # must print 1000 (Jellyfin runs as 1000)
   ls -l /dev/dri/renderD128                                 # the Intel GPU's render node, group "render"
   mkdir -p data                                             # before the first start, or Docker makes it root's
   echo "RENDER_GID=$(getent group render | cut -d: -f3)" > .env    # the render group's number; nothing secret
   grep -c '^RENDER_GID=[0-9][0-9]*$' .env                   # 1
   cd ~/homeserver/files && docker compose up -d && docker compose ps   # filebrowser: "healthy" after about 30 s
   ```
7. Jellyfin:
   ```bash
   cd ~/homeserver/jellyfin && docker compose up -d && docker compose ps   # jellyfin: "healthy" after about a minute
   ```
8. (you, straight away: until the setup wizard is finished, anyone on the home network or Tailscale could claim the admin account) The wizard, from a computer at home: the dashboard's **Jellyfin** tile, or `https://jellyfin.example.com` in a tab. If it can't resolve `jellyfin.example.com` ("Home DNS" in [proxy/README.md](../proxy/README.md)), fix that first.
   - Display language: yours.
   - Your user: `yourname`, with a new random password of 24 characters or more. Save it in the dashboard's **Keys** page.
   - Libraries: **Films**, content type Movies, folder `/media/films`; **Shows**, content type Shows, folder `/media/shows`. Language and country: yours, the same as the metadata's. In each library's options, leave **Save artwork into media folders** off and add no subtitle downloaders (the media is read-only), and leave trickplay image extraction off (it reads every film in full to make scrubbing previews).
   - Metadata language and country: yours.
   - Leave **Allow remote connections to this server** on: Jellyfin counts Tailscale devices as remote and would refuse them, and Authelia already limits who reaches it.
9. (you) Settings, in Jellyfin's **Dashboard** (the menu, then Dashboard):
   - **Networking → Known proxies:** `10.47.0.0/24`. Save, then on the server `docker restart jellyfin`: Jellyfin reads it only when it starts.
   - **Playback → Transcoding:**
     - Hardware acceleration: **Intel QuickSync (QSV)**.
     - Enable hardware decoding for: tick only what the GPU lists. `docker exec jellyfin /usr/lib/jellyfin-ffmpeg/vainfo --display drm --device /dev/dri/renderD128` on the server; a 10th-gen Intel (UHD 630), for example, lists H264, HEVC, MPEG2, VC1, VP8, VP9, HEVC 10bit and VP9 10bit. Not AV1, HEVC RExt or 12-bit.
     - **Enable hardware encoding** on. Both Intel low-power encoders off. **Allow encoding in HEVC format** and **AV1** off: every common client plays H.264; turn HEVC on only if all of yours play it.
     - **Enable Tone mapping** on, algorithm BT.2390, for the odd HDR rip. **Enable VPP Tone mapping** off.
     - **Delete segments** on. **Throttle Transcodes** off: Jellyfin's own 10.11 upgrade turned it off as broken.
     - Leave the transcode path empty (it's `/cache/transcodes`, on the media filesystem). Save.
   - **Branding → Custom CSS code:** exactly this one line, then Save ("Look", below):
     ```css
     @import url("/bserver-theme/jellyfin.css");
     ```
   - **Users → yourname → Profile:** tick **Hide this user from login screens**. Leave **Failed login attempts before user is locked out** at `-1` (no lockout): a lockout disables the account until an admin turns it back on, and you're the only admin, so anyone on the home network could lock you out by guessing. The long password is the protection. Forgot password, which gets round it with a guessable PIN, is limited to the trusted desktop by Caddy. Don't empty that box: empty or `0` means three attempts.
   - **General:** check **Enable Quick Connect on this server** is ticked (it is by default): it's how the TV app signs in.
10. The dashboard tile needs nothing: reload the dashboard.
11. (you) Copy one film over the share ([system/samba/](../system/samba/README.md)), see it appear (or **Dashboard → Libraries → Scan All Libraries**), play it inside the dashboard, then set up a TV, if you have one ("TV", below).
12. (you) Run "Check it works".

## Adding films

Copy each film into `films` on the share, in a folder of its own named like the film, with the year:

```
films/Blade Runner (1982)/Blade Runner (1982).mkv
shows/Firefly (2002)/Season 01/Firefly S01E01.mkv
```

New files should appear by themselves (real-time monitoring is on), but it doesn't always catch them: if one doesn't appear, **Dashboard → Libraries → Scan All Libraries**. Jellyfin also scans on its own schedule.

Jellyfin matches the names against its film databases, so the title and year matter most. A film that matches wrongly: open it, **⋯ → Identify**. Keep each original until it plays here. Watch the free space: [system/README.md](../system/README.md#media-filesystem-mntmedia) ("Free space").

## Watching in the browser

The **Jellyfin** tile opens it inside the dashboard, or `https://jellyfin.example.com` in a tab, at home or with Tailscale on. Your user is hidden from the sign-in screen: type `yourname` and the password.

- **What the server does with a 1080p remux:** browsers play H.264 but not DTS or TrueHD, so the video is copied and only the audio is converted (to AAC, on the CPU). A VC-1 film is converted to H.264 with Quick Sync. Either way the stream is written into `/mnt/media/cache` as it plays, up to the whole film, and deleted when it stops: that's why the media filesystem keeps 40 GB free per film playing at once.
- **Blu-ray subtitles:** in your user **Settings → Subtitles**, tick **Experimental PGS and VobSub subtitle rendering** (once per browser). Without it, turning subtitles on burns them into the picture, and the whole video is converted.

## TV (you, if you have one)

Android TV or Google TV, with Jellyfin's official app.

1. **DNS first.** If the TV can't find `jellyfin.example.com` ("Home DNS" in [proxy/README.md](../proxy/README.md)), use one of these:
   - **Private DNS** (Android 9 or later, Google TV): **Settings → Network & Internet → Private DNS → Private DNS provider hostname**, `one.one.one.one` (Cloudflare's, encrypted; nothing else in the house changes). On Google TV, **Settings** is at the top right of the home screen (the gear, or your profile picture → Settings); some makers put the network settings under **Network & accessories** or **Advanced settings**.
   - or, if it has no Private DNS setting, **the Tailscale app** for Android TV, signed in to your tailnet. Tailscale sends lookups to the TV's own DNS unless told otherwise, so also add `1.1.1.1` as a nameserver restricted to `example.com` (admin console → DNS → Add nameserver). Tailscale then sends just those lookups to Cloudflare, encrypted, on every device with Tailscale on, myserver included.
2. **The app:** install **Jellyfin for Android TV** from the Play Store. Add a server, and type `https://jellyfin.example.com` (it can't find the server by itself).
3. **Sign in with Quick Connect:** choose Quick Connect on the TV; it shows a code. In the browser, your user menu → **Quick Connect**, enter the code.
4. **The app's settings** (**Settings → Playback → Advanced**):
   - **Refresh rate switching:** **Scale on TV**, so films play at 24 frames a second without judder.
   - **Bitstream Dolby TrueHD** and **Bitstream Digital Theater System:** leave them on **Auto**. Choose **Enable** only if an AV receiver or soundbar that decodes them is connected and the app doesn't pass them through by itself. Audio the TV can't play is converted by the app or the server.
   - Whatever else the TV can't play itself (VC-1 on some TVs), the server converts with Quick Sync.

The TV app ignores the dashboard's theme: it keeps Jellyfin's own look.

## Look

The web client follows the theme picked in the dashboard, inside the dashboard and in a tab of its own. Jellyfin's **Custom CSS code** (Dashboard → Branding) is the one `@import` line from step 9, stored in `data/config/branding.xml` (backed up). It loads `/bserver-theme/jellyfin.css`, which Caddy serves from `theme/jellyfin.css` on Jellyfin's own address. That file imports `/bserver-palette.css`, which Caddy answers with `dashboard/site/themes/apps/<theme>.css` for the theme in the `bserver_theme` cookie ([dashboard/README.md](../dashboard/README.md#themes)). The fonts come from `/bserver-fonts/`. In Cyberpunk it looks like the dashboard: the dark blue ground with the neon grid, cyan for links, progress and the main buttons, magenta section titles and focus, Orbitron headings and Share Tech Mono text. In Callisto and the Creamy themes it's light, on Jellyfin's Dark theme still: the file also gives MUI's icons, select arrows, disabled buttons, field underlines and switches (white for the Dark theme) the palette's ink, darkens the white slider tracks and checkbox focus ring, lightens the shade a phone puts behind the top bar on an item's page, and in the older Desktop and Mobile layouts turns the header's white Jellyfin logo dark. Those need CSS style queries (Safari 18, Chrome 111, Firefox 151); an older browser shows them white.

- `theme/jellyfin.css` sets Jellyfin's own colour variables (`--jf-palette-*`) under `html[data-theme]`, which ranks above the per-theme ones Jellyfin sets under `[data-theme="<theme>"]`, so it wins whichever theme you pick in Jellyfin's display settings. Leave that on **Dark**, the default: the others are built on top of it.
- Switching the theme in the dashboard reloads Jellyfin if it's open there, which restarts a playing film, unless "Reload open apps when the theme changes" is off in the dashboard's [Settings](../dashboard/README.md#settings): then it keeps the old look until you press its Reload button. A tab of its own changes on its next load.
- Jellyfin in its own look although Caddy serves the file (the last line of "Check it works" prints `0`): its Custom CSS is empty. Enter it again (step 9, Branding, then Save). To find when it went (root shell with the settings loaded, as in [system/backup](../system/backup/README.md) step 3), this prints, for each nightly snapshot, only `branding.xml`'s size, when Jellyfin last wrote it, and how many `@import` lines it had:
  ```bash
  f=/home/myserver/homeserver/jellyfin/data/config/branding.xml
  restic snapshots --compact | awk 'length($1) == 8 && $1 ~ /^[0-9a-f]+$/ {print $1, $2, $3}' | while read -r id day time; do
    meta=$(restic ls -l "$id" "${f%/*}" | awk -v f="$f" '$NF == f {print $4 " bytes, written " $5 " " $6}')
    echo "$day $time: ${meta:-no branding.xml}, @import lines: $(restic dump "$id" "$f" 2>/dev/null | grep -c bserver-theme)"
  done
  ```
  Read the first line that shows `0` (or no `branding.xml`). If its "written" time is before the Custom CSS was saved, the Save never reached the disk; if later, something rewrote the file at that time. Snapshots are kept 7 days, then weekly and monthly ([system/backup](../system/backup/README.md)).
- What doesn't follow: Jellyfin's own admin pages (**Dashboard**), which don't load Custom CSS; the Jellyfin logo (in the older layouts' header, only turned dark in the light themes (Callisto and the Creamy ones), to show on their light header); and the TV app. Any browser can switch it off: **Settings → Display → Disable server-provided custom CSS code**.
- Edit `theme/jellyfin.css` or a palette and reload the page: no restart. If the file breaks, Jellyfin keeps its own look.

## Day to day

- **Logs:** `docker logs jellyfin` (capped at 30 MB), and Jellyfin's own in `data/log/`: `FFmpeg.Transcode-*.log` says what each conversion did.
- **Jellyfin and Files red after a reboot:** the media filesystem isn't mounted, so Docker won't start them. `findmnt /mnt/media` shows nothing. `sudo mount /mnt/media`, then `docker start jellyfin filebrowser`.
- **Free space:** the dashboard's Health section warns under 40 GB free on the media filesystem; `df -h /mnt/media` on the server. Under 2 GB free, Jellyfin won't start.
- **Forgotten password:** it's in the Keys page. If it's lost anyway: **Forgot password** on Jellyfin's sign-in page, from the trusted desktop (Caddy refuses it from anywhere else), writes a PIN file into `data/` on the server and says what to do with it.
- **Backups:** `data/` nightly, without Jellyfin's own backup zips (`data/data/backups`), which the snapshots already cover, or its extracted subtitles and attachments. The rips aren't backed up ("Where things live").
- **After reinstalling Ubuntu:** redo the media filesystem (part 2 only, "Every time": the media drive keeps its rips) and Samba, re-run the `RENDER_GID` line from step 6, then `docker compose up -d`.

## Check it works

On the server:

```bash
cd ~/homeserver/jellyfin && docker compose ps                    # jellyfin: healthy
docker exec jellyfin id                                          # uid=1000, and groups include the render group's number
docker exec jellyfin curl -s -m 5 -o /dev/null -w '%{http_code}\n' http://dashboard/   # 000: can't reach the other containers
curl -s -o /dev/null -w '%{http_code}\n' --resolve jellyfin.example.com:443:127.0.0.1 https://jellyfin.example.com/System/Info/Public   # 403: refused from outside the allowed ranges
docker exec filebrowser ls -A /srv/home/homeserver/jellyfin/data # nothing: masked
docker exec filebrowser touch /srv/media/x                       # "Read-only file system"
docker exec caddy head -1 /srv/jellyfin-theme/jellyfin.css       # the theme file's first line: Caddy can serve it
docker exec caddy wget -qO- http://jellyfin:8096/Branding/Css | grep -c bserver-theme   # 1: Jellyfin has the Custom CSS line (0: not saved, see "Look")
```

From the trusted desktop (PowerShell; on macOS or Linux, `curl` for `curl.exe`, `grep` for `findstr` and `/dev/null` for `NUL`):

- `curl.exe -s https://jellyfin.example.com/System/Info/Public` shows `"Version":"12.4..."` and `"LocalAddress":"https://jellyfin.example.com"`.
- `curl.exe -sI https://jellyfin.example.com/web/ | findstr /i frame-ancestors` shows `frame-ancestors https://example.com`.
- `curl.exe -s -o NUL -w "%{http_code}" -H "Origin: https://example.net" https://jellyfin.example.com/System/Info/Public` prints `403` (another site refused), and the same without `-H "Origin: https://example.net"` prints `200`.
- Password reset, trusted desktop only: `curl.exe -s -o NUL -w "%{http_code}" -X POST https://jellyfin.example.com/Users/ForgotPassword/Pin` prints Jellyfin's own error for an empty request, not `403`. (you) On the phone (Wi-Fi or Tailscale), `https://jellyfin.example.com/Users/ForgotPassword` in the browser says `Password reset: from the trusted desktop only`.
- `curl.exe -s https://jellyfin.example.com/bserver-theme/jellyfin.css | findstr /c:"@import"` shows the palette import, and `curl.exe -s -H "Cookie: bserver_theme=nordic" https://jellyfin.example.com/bserver-palette.css | findstr /c:"palette for"` shows "The apps' palette for Nordic".

In Jellyfin (you):

- **Dashboard → Activity** shows your sign-in from `192.168.0.20` (the trusted desktop), not a `10.47.0.x` address: Known proxies works.
- In Callisto, inside the dashboard: a pale lilac page with soft washes of colour, white panels, blue links, Inter. Switch the dashboard to Callisto Dark, Cyberpunk, Starship, Nordic and the three keyboard themes (Latte, Garden, Graphite): Jellyfin reloads in each (with "Reload open apps when the theme changes" off in the dashboard's Settings, press its Reload button), light in Callisto and the Creamy ones: the header's Jellyfin icon and server name read on the light bar, and menus, the drawer and the Settings → Display selects show their icons. The browser console (F12) shows no errors about `bserver-theme` or `bserver-palette`.
- Play a film inside the dashboard. While it plays, on the server: `df -h /mnt/media` grows, and shrinks again after you stop. For a VC-1 film or an HDR one, `sudo intel_gpu_top` (package `intel-gpu-tools`) shows **Video** busy; for HDR, `grep -l tonemap_opencl ~/homeserver/jellyfin/data/log/FFmpeg.Transcode-*` finds its log.
- A TV, if you have one, plays the same film.

Missing mount, once (you): `docker stop jellyfin filebrowser && sudo systemctl stop smbd && sudo umount /mnt/media && docker start jellyfin` fails with "bind source path does not exist". Then `sudo mount /mnt/media && sudo systemctl start smbd && docker start jellyfin filebrowser`.

After the next nightly backup: `restic ls --recursive latest /home/myserver/homeserver/jellyfin/data | grep -c jellyfin.db` (root shell, as in [system/backup](../system/backup/README.md)) prints 1 or more, and `restic ls --recursive latest /home/myserver/homeserver/jellyfin/data | grep -c -e /data/data/backups -e /data/data/subtitles -e /data/data/attachments` prints 0.

## Updating

1. Read the release notes (https://github.com/jellyfin/jellyfin/releases): a new version can upgrade the database, and that can't be undone without restoring a backup.
2. Back up first: `sudo systemctl start restic-backup.service` (it waits until done).
3. Change the tag in `compose.yaml` (and the digest comment: the tag's digest is on Docker Hub, https://hub.docker.com/r/jellyfin/jellyfin/tags), then `cd ~/homeserver/jellyfin && docker compose pull && docker compose up -d`.
4. Check the theme still applies (the `Branding/Css` line in "Check it works" still prints `1`). `theme/jellyfin.css` uses Jellyfin's `--jf-palette-*` variables (jellyfin-web `src/themes/_base/_theme.scss` and `src/themes/index.ts`, still scoped with `[data-theme="%s"]`) and a few class names (`.backgroundContainer`, `.sectionTitle`, `.visualCardBox`, `.cardPadder`, `.defaultCardBackground1`-`5`, and for the light themes `.pageTitleWithDefaultLogo`, `.layout-mobile .itemBackdrop` (`src/apps/modern/AppOverrides.scss`), `.appfooter`, `.sliderContainer-settings`, `.mdl-slider-background-flex` and `-upper`, and `.emby-checkbox` + `.checkboxOutline`): check they still exist in the new jellyfin-web tag. For the light themes, also check that MUI (its version in jellyfin-web's `package.json`) still names the colours the light block sets in `styles/createThemeWithVars.js`: `action.active`, `action.disabled`, `action.disabledBackground`, `common.onBackground`, `FilledInput.disabledBg` and `Switch.defaultColor`.

## Not checked

Tested on the reference build: the server-side checks pass, and episodes play with sound inside the dashboard. The TV steps come from Jellyfin's and Android's docs and weren't tried.

- Inferred, not measured: memory and CPU use, and how much transcode space a stream really takes.
- The other-site refusal relies on the browser sending Jellyfin's own address as `Origin` on its own changes, although Jellyfin's pages ask for no referrer. Chromium was checked to (fetch and XHR send the real address; only a plain form post would send `null`, and Jellyfin makes none). Firefox and Safari weren't: if signing in there fails with "Only from jellyfin.example.com", that's this rule.
- If the TV refuses the certificate (an Android TV older than 7.1.1 doesn't trust Let's Encrypt's root), the fallback would be a home-network-only `http://192.168.0.10` site on Caddy's port 80. Not built: it would carry the session token unencrypted on the home network.
- Jellyfin 12 turned off "legacy authorisation" (the old `api_key` query and `X-Emby-*` headers). The Android TV app doesn't need it; if an old app ever does, stop Jellyfin, set `<EnableLegacyAuthorization>true</EnableLegacyAuthorization>` in `data/config/system.xml`, and start it.
