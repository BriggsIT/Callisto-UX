# Stremio

Part of [Callisto](../README.md).

`https://stremio.example.com` is the Stremio web app, signed in with your own Stremio account. Add-ons, library and progress come from that account, the same as on your other devices; nothing here adds or changes add-ons. Videos play through Stremio's streaming server, which runs on myserver at `https://stremio-server.example.com`. Stremio's phone and TV apps can use that server too. The dashboard opens the web app inside itself (the Stremio tile).

## What runs

- **`stremio-server`**: Stremio's own image, `stremio/server:v4.23.0` (built from [Stremio/server-docker](https://github.com/Stremio/server-docker)): Node 14, Stremio's `server.js` and jellyfin-ffmpeg 4.4.1. `server/Dockerfile` builds it here with one line of `server.js` changed, so HDR video it re-encodes is tone-mapped ("HDR and Quick Sync"). It runs as uid 1000 with no capabilities, and can use the Intel GPU's render node (Quick Sync) to convert video a browser can't play, once a profile is chosen. Its data is in `data/`: `server-settings.json` (its settings) and `stremio-cache/` (the streaming cache). It's on its own Docker network, `stremio`, which only Caddy shares.
- **`stremio-web`**: [stremio-web](https://github.com/Stremio/stremio-web) v6.1.3, built from source by `web/Dockerfile`, because Stremio publishes no prebuilt web image, with the dashboard's theme and the audio fix ("No audio in the browser") built in. It's served by the repo's own `http_server.js`, as uid 1000, with a read-only filesystem. It's on the `proxy` network.
- **Needs a GPU render node** at `/dev/dri/renderD128` (Intel Quick Sync is what's tested): Docker won't start `stremio-server` without it. With no GPU, delete the `group_add` and `devices` lines in `compose.yaml`, and in step 4 skip the `ls -l /dev/dri/renderD128` line and run `touch .env` in place of the two `RENDER_GID` lines (FileBrowser masks `.env` and won't start until it exists). Video a browser can't play is then converted on the CPU (untested), and "Check it works" shows `no viable acceleration profiles detected`: that's expected, so skip its fix.

## How it's reached, and why

- **The web app** needs two-factor sign-in, like every app (Authelia's catch-all rule). Only `https://example.com` may put it in a frame: Caddy adds `frame-ancestors`, because the app sends no framing headers of its own. Its lookups to the stream add-on go out through Caddy at `/bserver-addon/` ("No audio in the browser").
- **The streaming server** has its own address and no two-factor:
  - It can't be a path under the web app's address. The player builds every server address from the root (`/hlsv2/...`, `/proxy/...`), so the server has to sit at the root of an address of its own.
  - The web app's requests to it carry no cookies: Stremio's core sets no `credentials` on its fetches (browsers then send cookies to the page's own address only), and its HLS player sets none either. Behind two-factor on another address, each request would get Authelia's sign-in redirect instead of video. Stremio's phone and TV apps can't sign in to Authelia at all.
  - So Authelia lets it through without sign-in from Tailscale (`100.64.0.0/10`) and the home network (`192.168.0.0/24`), and refuses everyone else (`authelia/config/configuration.yml`). Away from home without Tailscale the address leads nowhere, as for every service here.
  - In a browser, only the web app may use it. The server is set to answer cross-site (CORS) requests from any website (`NO_CORS=1`, the image's documented setting for a self-hosted web app), and Caddy refuses every browser request that comes from another site: those carry `Sec-Fetch-Site: cross-site`, or an `Origin` other than `https://stremio.example.com`. Stremio's phone and TV apps send neither, so they get through. Without this, any web page open on a home or tailnet device could make that browser start streams or fetches on the server; the server's own list of allowed sites also matches look-alike domains.
- **What's still open:** any device on the home Wi-Fi, and every device on the tailnet, can use the streaming server without signing in (other websites can't, see above). They can play and convert videos, see what's playing (but not the server's list of conversions, `/hlsv2/status`: Caddy blocks it, because each entry's source address holds the add-on's account key), change its settings (including the cache size), and make it fetch any web address. That's why it has a network of its own with only Caddy on it: it can't reach the dashboard, Authelia, the vault or the terminal. It can still reach the internet and every home device (as 192.168.0.10); new connections into the tailnet are dropped by a rule in `/etc/ufw/before.rules` ([system/README.md](../system/README.md#firewall-ufw)). Its image is built on Node 14 and Debian 10, both past end of life: one more reason to keep it boxed in.

## Look

`theme/stremio.css` gives the web app the dashboard's theme: the colours and the text font of the theme picked in the dashboard. It starts by importing `/bserver-palette.css`, which Caddy answers with `dashboard/site/themes/apps/<theme>.css` ([dashboard/README.md](../dashboard/README.md#themes)). It only sets the 18 colour variables that every Stremio theme sets, the corner radius, and the page font, so whichever theme is picked in Stremio's settings, these colours apply. With a light palette (Callisto and the Creamy themes) it also does what Stremio's own light theme does, which a stylesheet can't switch on: films' title logos (mostly white) turn dark, menus, popups and dropdowns get an ink shadow, and on a desktop the cream shade over the Board's big picture is denser, so its text reads over a dark picture. These need CSS style queries (Safari 18, Chrome 111, Firefox 151); an older browser leaves them as in the dark themes. `web/Dockerfile` links it into the app's page. The container serves the file and the dashboard's fonts from read-only folder mounts, so an edit to it or to a palette shows on the next page load. Checked against v6.1.3; see "Updating". If the file breaks, the app keeps Stremio's own look; if only the palette is missing, the colours go wrong but the app still works. Only the web app changes: Stremio's other apps keep theirs. Switching the theme in the dashboard reloads the app, which restarts a playing video, unless "Reload open apps when the theme changes" is off in the dashboard's [Settings](../dashboard/README.md#settings).

## First time

Commands on the server, in this order. Steps 1 and 2 restart Caddy and Authelia, so check each config first: a config they refuse takes every site down.

```bash
cd ~/homeserver && git pull

# 1. Authelia: the stremio-server rule. Restarting logs everyone out.
cd ~/homeserver/authelia
docker compose run --rm --no-deps authelia authelia config validate   # expect no errors
docker compose restart authelia

# 2. Caddy: the two Stremio sites, and the "stremio" network (created here).
cd ~/homeserver/proxy
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile   # "Valid configuration"
docker compose up -d --force-recreate
docker logs caddy 2>&1 | tail -5                          # no errors

# 3. Backups: leave the streaming cache out (system/backup/backup.sh).
cd ~/homeserver/system/backup && sudo install -m 755 backup.sh /usr/local/sbin/restic-backup

# 4. Stremio.
cd ~/homeserver/stremio
id -u                                                     # must print 1000 (the server runs as 1000)
ls -l /dev/dri/renderD128                                 # the Intel GPU's render node, group "render"
mkdir -p data                                             # before the first start, or Docker makes it root's
echo "RENDER_GID=$(getent group render | cut -d: -f3)" > .env    # the render group's number; nothing secret
grep -c '^RENDER_GID=[0-9][0-9]*$' .env                   # 1
(set -C; echo '{ "cacheSize": 10737418240, "transcodeConcurrency": 2 }' > data/server-settings.json)   # 10 GB cache cap ("Cache" below), two conversions at once; set -C never overwrites
docker compose up -d --build                              # the first web app build takes several minutes
docker logs stremio-server 2>&1 | grep -E 'app path|hls-converter'   # see "Check it works"
```

Then, in a browser (you):

1. Open the dashboard and choose the **Stremio** tile. Sign in to Authelia if asked, then sign in to Stremio with your Stremio account.
2. The server is already chosen: the app selects myserver's streaming server by itself (`web/Dockerfile`), in every browser and again after every Stremio sign-in or sign-out, which put Stremio's default back. **Settings → Streaming** shows `https://stremio-server.example.com/` selected and online, with the cache size at 10 GB. A server you pick there yourself is left alone. Then, on the server, run the GPU test in "HDR and Quick Sync". If it prints `TONEMAP_OK`, choose `qsv-linux` in the transcoding profile list on the same page (it starts on **Disabled**; `vaapi-renderD128` if that's the only one listed). Otherwise, or with no GPU, leave it on **Disabled**: re-encodes then run on the CPU, and HDR isn't tone-mapped.
3. Play something. It should start inside the dashboard.

**Phone and TV apps:** an app whose settings let you enter a streaming server URL can use `https://stremio-server.example.com/`, but only at home (if the device runs a VPN, with its local network sharing on) or with Tailscale on. Apps that run their own streaming server keep using theirs. Casting from the web app to a Chromecast, Stremio's own websites (web.stremio.com) and Stremio's desktop app can't use this server: to it they're other websites, which Caddy refuses.

## No audio in the browser, and the patch that fixes it

**Symptom, without the patch:** in the web app (inside the dashboard or in its own tab), the video plays with no sound and no audio-track choice, while Stremio's desktop and TV apps have sound. It happens with stream add-ons that tie each link to the internet connection that asked for it, whenever the browser's public IP differs from the server's: a VPN on the computer, or a phone on mobile data with Tailscale.

**Cause:** some stream add-ons tie each stream link to the internet connection that asked for the stream list. That's a rule of whoever runs the add-on, not of the add-on itself: the same add-on run privately may not tie them.
1. The web app asks the add-on for streams from the browser, so each link is tied to the browser's public IP (its VPN's exit, if it has one).
2. On play, the web app asks the streaming server to probe the link (`/hlsv2/probe`). The server fetches it from the home connection's own public address, so the add-on's host answers with a 2-minute placeholder instead of the episode ("Opened on a different connection. Expected IP … Current IP …"): 720p H.264 with a near-silent stereo AAC track.
3. From that probe, Stremio decides the browser can play the file as it is, skips the server's conversion and lets the browser fetch the link itself.
4. The browser is on the expected IP, so it gets the real episode. If its audio is AC-3, E-AC-3 or DTS, which browsers can't decode, the video plays and the audio doesn't. As far as the player knows there's only one audio track, so there's no track choice either.

Stremio's desktop and TV apps work because their streaming server runs on the same device, so the request and the playback share one connection.

**The fix:** two changes to the web app, plus a third that selects myserver's streaming server by itself ("First time", step 2), made by `web/Dockerfile` when it builds. Nothing changes in your Stremio account or its add-ons, or in the desktop and TV apps.
- **The add-on's stream lookups go out from myserver.** `web/addon-fetch.js` runs inside Stremio's core and sends its requests for the add-on's streams (GET, the add-on's host, `/stream/` in the path) to `https://stremio.example.com/bserver-addon/…` instead. Caddy passes them on to the add-on (`proxy/Caddyfile`), so each link is tied to the home connection, which is where the streaming server opens it. The route needs two-factor sign-in like the rest of the app, and only passes on GET stream requests (`/<settings>/stream/<type>/<id>.json`), only to that add-on. Caddy checks the add-on's certificate and sends no cookie, page address, sign-in name (Authelia's `Remote-*`) or forwarded-for address. The add-on's address holds its account key, so Authelia, which logs the address of every request it refuses, is only shown `/bserver-addon/`. Caddy's log leaves out every request's address (the `log` block at the top of `proxy/Caddyfile`). The streaming server never gets that address, but each of the add-on's playback links it opens carries the same add-on settings, account key included, and its log records every request's full address: never paste `docker logs stremio-server` anywhere ("Day to day" has a command that hides them). Everything else the browser does, other add-ons included, still goes out from the browser's own connection (its VPN, if it has one).
- **Every stream that isn't a torrent plays through the streaming server.** The player is told that no file format is browser-playable as it is, so the server always converts: video is copied (re-encoded only if the browser can't play it: "HDR and Quick Sync"), and audio becomes AAC only if the browser can't play it. With the server selected and answering when Stremio loaded, the browser never opens an add-on link itself, and the audio menu lists every track. Stremio checks the server only once, at page load: if it didn't answer then (Tailscale still connecting, say), Stremio plays links in the browser until you reload, or press **Reload** in Settings → Streaming. Torrents already played from the server and are unchanged.

**Trade-offs:**
- The add-on's host sees the home IP for the web app's stream lookups. It already saw it whenever the server opened a link, and so does any service its playback links lead to.
- Every web-app stream goes through the server. Copying is cheap. A re-encode uses Quick Sync only with a profile chosen in **Settings → Streaming**, and the CPU otherwise ("HDR and Quick Sync"). Two conversions can run at once (`transcodeConcurrency` 2 in `data/server-settings.json`); a third stops the oldest.
- If the browser plays one of the add-on's links itself (no server selected or answering, or the server couldn't probe the link), it gets the 2-minute placeholder with near-silent audio, not the episode: the link is tied to myserver's connection. A 2-minute timeline means exactly this: reload the app.
- The add-on's lookups need your sign-in. If it expires while the app stays open (after the computer sleeps, say), its streams don't list until you reload the dashboard and sign in again. Ticking **Remember me** when signing in makes that rare.
- Away from home without Tailscale, the add-on's streams don't list in the web app. Playing needs the server anyway.
- Three lines of Stremio's source are patched (`webpack.config.js`, `src/routes/Player/Player.js`, `src/App/SearchParamsHandler.js`): check them when updating ("Updating"). Your stream add-on's host ("Stream add-on" in the [README](../README.md#-make-it-yours)) goes in `web/addon-fetch.js`, `proxy/Caddyfile` and `web/addon-fetch.test.mjs`.

**Fallback, if the patch ever can't be used:** if a VPN on the computer is what gives the browser a different IP, use its split tunnelling. Exclude a second browser kept only for the dashboard, not one from the Microsoft Store (some VPNs can't exclude those): split tunnelling excludes by program, so every window of that browser skips the VPN. That fixes that computer only; a phone on mobile data still asks from a different IP than myserver. An instance of the add-on whose links aren't tied to a connection (a private one, say) also works. Routing `stremio-server` through the VPN usually doesn't: each device gets its own exit IP, so it wouldn't match the computer's.

**Test** of the address rewrite (anywhere with Node): `node --test stremio/web/addon-fetch.test.mjs`.

**To tell it's this** (all read-only): the server's log shows the probe and no `/hlsv2/` conversion; `ffprobe` on the probed link from inside `stremio-server` shows the 2-minute clip, the same with nothing else playing; one frame of it (`ffmpeg -ss 10 -frames:v 1`) shows the add-on host's message. Never print the link: it carries the add-on's playback token. Ruled out by the same checks: the dashboard's frame (no sound in the app's own tab either), the player's mute, and the server's encoders (`aac`, `ac3`, `eac3`, `libopus`, `libmp3lame` are all there).

**Authelia's read buffer:** Caddy passes the whole request address to Authelia in a header. With an add-on's settings in it that's about 3.5 KB, over Authelia's 4 KB default once the other headers are added ("exceeded the server read buffer"), and then nothing plays. That's why `server.buffers` is 16 KB in `authelia/config/configuration.yml`: keep it.


## HDR and Quick Sync

**Quick Sync only with a profile chosen.** At its first start the server tests the GPU and lists the profiles that work ("Check it works"). It doesn't choose one, so until you do, every re-encode runs on the CPU (`libx264`). To use Quick Sync (you): in the web app, **Settings → Streaming**, set the transcoding profile list (it starts on **Disabled**) to `qsv-linux`. `vaapi-renderD128` also uses the GPU and gets the tone map below; `qsv-linux` encodes with Intel's Quick Sync encoder. Check: `docker exec caddy wget -qO- http://stremio-server:11470/settings | grep -oE '"transcodeProfile":[^,}]*'` prints `"transcodeProfile":"qsv-linux"`. To undo, set it back to **Disabled**: no restart needed.

**HDR.** Stremio's server never tone-maps. When it re-encodes an HDR10 video, it only relabels the colours as standard (BT.709) and cuts them to 8-bit, so the picture looks grey and washed out. `server/Dockerfile` changes one line of its `server.js`: for an HDR10 video with a VA-API profile chosen (`qsv-linux` or `vaapi-renderD128`), the re-encode starts with a brightness lift and the GPU's tone map (`procamp_vaapi=b=16,tonemap_vaapi`) instead of the relabel. Its limits:
- HDR10 (PQ) only. The server counts a video as HDR only when it's BT.2020 with PQ, so HLG and Dolby Vision profile 5 are still relabelled.
- Only with a VA-API profile chosen. On the CPU (no profile) the relabel stays.
- The result is SDR H.264, 1080p at most, not HDR. Intel's tone curve is fixed, with no settings: when a video doesn't state its peak brightness it assumes 4000 nits, which on its own leaves mid-tones and shadows far too dark. The lift in front of it (`b=16`, Jellyfin's default for this tone map since 10.8.10) brightens them. Brightness can still differ from episode to episode, and from Stremio's desktop app.
- Only HDR re-encodes change. SDR video, and video the server copies (`-c:v copy`), are untouched.
- A GPU without HDR support may fail HDR re-encodes or leave them grey. Intel 7th gen (Kaby Lake) and newer can, with GT2 graphics or better (not Celeron or Pentium GT1).

**Test the GPU** before relying on it, inside the running container, with made-up frames (no address involved):
```bash
docker exec stremio-server /usr/lib/jellyfin-ffmpeg/ffmpeg -hide_banner -filters 2>/dev/null | grep -c tonemap_vaapi   # 1
docker exec stremio-server /usr/lib/jellyfin-ffmpeg/ffmpeg -hide_banner -v error -init_hw_device vaapi=va:,driver=iHD,kernel_driver=i915 -filter_hw_device va -f lavfi -i testsrc2=s=3840x2160:r=24 -t 2 -vf 'format=p010le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc,hwupload,tonemap_vaapi=format=nv12:t=bt709:m=bt709:p=bt709' -f null - && echo TONEMAP_OK
```
The first prints `1`, the second only `TONEMAP_OK`. An error instead means this GPU can't tone-map: leave the profile on **Disabled**. A pass shows the filter runs on 4K frames, as a 4K HDR re-encode does; the picture check (the HDR episode no longer looks grey) is the real proof.

**Test brightness**, inside the running container, with made-up 4K HDR10 frames (no address; about two minutes; nothing changes): `docker exec -i stremio-server sh -s < ~/homeserver/stremio/server/hdr-brightness-test.sh`. For a set of greys (black, 1, 10, 100, 250 and 1000 nits) it prints the brightness each candidate gives, next to what mpv aims for (`16 41 79 179 221 235`), with and without the video stating its peak, then the speed of three of them. `now` is Intel's tone map alone, `gpu-b16` the one in use; the `cpu-` rows are a CPU tone curve, for comparison. Good: `gpu-b16`'s first value (black) at 18 or less, and its 10, 100 and 250-nit values clearly above `now`'s.

**Check** while an HDR episode plays in the web app: `docker top stremio-server -o pid,args | grep -oE -- '-c:[av] [a-z0-9_]+|setparams=[a-z0-9_=:]+|procamp_vaapi[a-z0-9_=:.]*|tonemap_vaapi[a-z0-9_=:]*' | sort | uniq -c` shows `procamp_vaapi=b=16`, `tonemap_vaapi=format=nv12:t=bt709:m=bt709:p=bt709` and `-c:v h264_qsv`, and no `setparams`. An SDR episode the server re-encodes shows `setparams=color_primaries=bt709:…` and `-c:v h264_qsv`; one it copies shows `-c:v copy`. `-c:v libx264` means no profile is chosen. Print only these matches, never the whole command line: it holds the stream's address. (`-o` must include `pid`, or `docker top` refuses.)

## Day to day

- **Logs:** `docker logs stremio-server 2>&1 | sed -E 's#\?[^ ]*#?…#; s#/proxy/[^ ]*#/proxy/…#'` (addresses hidden: they carry the add-on's account key), `docker logs stremio-web`. The server's log is capped at 30 MB (`compose.yaml`).
- **Cache:** `data/stremio-cache/`, capped at 10 GB by `cacheSize` in `data/server-settings.json`. Stremio deletes the oldest files when a new video starts. It never deletes the video that's playing, so for a while the cache can go over the cap by the size of that video. To change the cap, use **Settings → Streaming → Cache size** in the web app (no caching, 2, 5 or 10 GB). Never choose **∞**: that removes the limit, and the cache can then fill the SSD. To empty the cache: `cd ~/homeserver/stremio && docker compose stop stremio-server && rm -rf data/stremio-cache && docker compose start stremio-server`.
- **Backups:** the nightly backup skips `data/stremio-cache/` (large, and it refills itself) but keeps `server-settings.json`. During the backup (03:30, about a minute) Authelia is frozen. Every request to the streaming server goes through Authelia, so a video playing then pauses until the backup finishes.
- **Theme:** edit `theme/stremio.css` (which of Stremio's variables get which colour) or the palette (`dashboard/site/themes/apps/`, the colours) and reload the page. No restart needed.
- **After reinstalling Ubuntu:** run the `RENDER_GID` line from step 4 again, then `docker compose up -d`. A new install can number the `render` group differently.

## Check it works

- `docker ps` shows `stremio-server` and `stremio-web` running.
- `docker logs stremio-server 2>&1 | grep -E 'app path|hls-converter'` shows `Using app path -> /data`. After the first start it also ends with `supported acceleration profiles: qsv-linux` (or `vaapi-renderD128`, or both): the GPU passed the server's test. That only lists them: re-encodes use one once it's chosen ("HDR and Quick Sync"). Later starts reuse the saved result instead of testing again: **(you)** `grep -A3 allTranscodeProfiles ~/homeserver/stremio/data/server-settings.json` lists the same profiles (CLAUDE.md keeps Claude out of that file). If it says `no viable acceleration profiles detected`, check `RENDER_GID` and `ls -l /dev/dri/renderD128`. The server saves that result and won't test again, so then **(you)** switch it back on and restart:
  ```bash
  cd ~/homeserver/stremio && docker compose stop stremio-server
  sed -i 's/"transcodeHardwareAccel": false/"transcodeHardwareAccel": true/' data/server-settings.json
  docker compose start stremio-server
  ```
- **(you)** `grep -o '"cacheSize": [0-9]*' ~/homeserver/stremio/data/server-settings.json` prints `"cacheSize": 10737418240`. `du -sh ~/homeserver/stremio/data/stremio-cache` stays around 10 GB or less.
- Network isolation: `docker exec stremio-server curl -s -m 5 -o /dev/null -w '%{http_code}\n' http://dashboard/` prints `000` (it can't even find the dashboard). `docker exec caddy wget -qO- http://stremio-server:11470/settings | head -c 80` prints the start of the server's settings.
- Sign-in rules, from a Windows PC at home (PowerShell, `curl.exe`; on macOS or Linux, `curl`, `grep` for `findstr` and `/dev/null` for `NUL`):
  - `curl.exe -s -o NUL -w "%{http_code}\n" https://stremio-server.example.com/settings` prints `200` (home network, no sign-in).
  - `curl.exe -s -o NUL -w "%{http_code} %{redirect_url}\n" https://stremio.example.com/` prints `302 https://auth.example.com/...` (the web app needs two-factor).
  - `curl.exe -s -o NUL -w "%{http_code}\n" https://stremio-server.example.com/hlsv2/status` prints `404` (the list of conversions, which holds the add-on's account key, is blocked).
- Refused from anywhere else. On the server, whose own requests reach Caddy from Docker's address range, outside both allowed ranges: `curl -s -o /dev/null -w '%{http_code}\n' --resolve stremio-server.example.com:443:127.0.0.1 https://stremio-server.example.com/settings` prints `403`.
- Other websites refused, the web app allowed, from a computer at home:
  - `curl.exe -s -D - -o NUL -H "Origin: https://stremio.example.com" https://stremio-server.example.com/settings | findstr /i access-control` shows `access-control-allow-origin: *`.
  - `curl.exe -s -o NUL -w "%{http_code}\n" -X OPTIONS -H "Origin: https://stremio.example.com" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type" https://stremio-server.example.com/settings` prints `200` (the browser's pre-check before a settings change).
  - `curl.exe -s -o NUL -w "%{http_code}\n" -H "Origin: https://evilstrem.io" https://stremio-server.example.com/settings` prints `403` (a look-alike the server itself would accept).
  - `curl.exe -s -o NUL -w "%{http_code}\n" -H "Sec-Fetch-Site: cross-site" https://stremio-server.example.com/settings` prints `403` (what a browser sends for an image or link on another site).
- Theme linked and served: `docker exec stremio-web wget -qO- http://localhost:8080/ | grep -c bserver-theme` prints `1`. `docker exec stremio-web wget -qO- http://localhost:8080/bserver-theme/stremio.css | head -1` prints the file's first line. `curl -s --resolve stremio.example.com:443:127.0.0.1 https://stremio.example.com/bserver-palette.css | head -1` prints the first line of the default palette, Callisto's (curl sends no theme cookie).
- In the browser, from the dashboard: Stremio loads inside it in the dashboard's theme (in Cyberpunk: dark, cyan and magenta, with the mono font). The browser console shows no frame or CORS errors (one about `manifest.json` is expected: browsers fetch it without the sign-in cookie, so Authelia refuses it; it only means no "install app" prompt). **Settings → Streaming** shows the server as online, and a video plays. Opened on its own (`https://stremio.example.com` in a tab), it works too. Any other site trying to frame it is refused (`frame-ancestors https://example.com` on every response).
- **No audio in the browser** (the patch). Never print a stream or add-on address: they carry the add-on's account key or playback tokens. The commands below only show the parts that don't.
  - (you) Play an episode from your stream add-on inside the dashboard (with the computer's VPN on, if it has one). There's sound, the timeline shows the whole episode (not 2 minutes), and the audio menu lists its tracks.
  - (you) In the browser's developer tools (F12), **Network** tab: filter on `bserver-addon`, and opening the episode's streams shows a request with status `200`, `content-type: application/json`, `x-content-type-options: nosniff` and no `set-cookie` (Caddy sets these, whatever the add-on sends). Filter on `probe`: that response's **Preview** names the episode's audio codec. Don't copy either request's address.
  - On the server, right after: `docker logs stremio-server --since 5m 2>&1 | grep -oE '^-> GET /hlsv2/[^?]*' | sed -E 's#^-> GET /hlsv2/([^/]+/)?##; s#segment[0-9]+#segment#' | sort | uniq -c` lists `probe`, `master.m3u8`, `video0.m3u8`, an `audio….m3u8` and their segments: the server converts, and the browser doesn't fetch the link itself.
  - While it plays: `docker top stremio-server -o pid,args | grep -oE -- '-c:[av] [a-z0-9_]+' | sort | uniq -c` shows `-c:v copy` (or `h264_qsv` if it re-encodes with a profile chosen, `libx264` without), and `-c:a aac` if the episode's audio is AC-3, E-AC-3 or DTS. If it's still silent and this shows `-c:a copy`, the browser claims audio it can't play: add `audioCodecs: ['aac', 'mp3'],` to the `Player.js` replacement in `web/Dockerfile`, then rebuild.
  - `docker exec caddy wget -qO- http://stremio-server:11470/settings | grep -o '"transcodeConcurrency":[0-9]*'` prints `"transcodeConcurrency":2`. (you) Two browsers play at once for a few minutes and both keep going. If one stops, `docker logs stremio-server --since 10m 2>&1 | grep -c 'due to passing concurrency'` counts the conversions the server ended; a count is harmless when it comes from a video you stopped or restarted in the few minutes before (the server keeps an idle conversion for 2 to 4 minutes).
  - (you) On the phone, Wi-Fi off and Tailscale on: **Settings → Streaming** shows `https://stremio-server.example.com/` online, and the same episode in the dashboard has sound and its full length (a 2-minute timeline means the browser played the link itself: reload the app). Stremio's other apps play as before.
  - On the server, `docker logs authelia 2>&1 | grep -c "bserver-addon/[^' ]"` and `docker logs caddy 2>&1 | grep -c bserver-addon` print `0`: no add-on address in either log.
- After the next backup: `restic ls latest /home/myserver/homeserver/stremio/data` (root shell, as in [system/backup](../system/backup/README.md)) lists `server-settings.json` and no `stremio-cache`.

## Updating

- **Streaming server:** the version is the `FROM` line in `server/Dockerfile`. Read the new tags at https://hub.docker.com/r/stremio/server/tags (each matches a Stremio server release). Change the tag there, then `cd ~/homeserver/stremio && docker compose build --pull stremio-server && docker compose up -d stremio-server`. The new `server.js` must still have the patched text, `` filters.unshift(`setparams=color_primaries=${accelConfig.colorSpace} ``, exactly once: if not, the build stops, and the patch needs redoing for that version. A renamed `isHdr` or `scale` property doesn't stop the build but brings the grey back, and a renamed `options` makes every re-encode fail, so after the logs ("Check it works") run the HDR check in "HDR and Quick Sync".
- **Web app:** releases are at https://github.com/Stremio/stremio-web/releases.
  1. Find the new tag's commit: `git ls-remote https://github.com/Stremio/stremio-web.git 'refs/tags/v6.2.0*'`. If there's a line ending in `^{}`, that's the commit.
  2. Put the tag and the commit in the two `ARG` lines at the top of `web/Dockerfile`.
  3. In the new tag, check that the theme hooks are still there. `src/themes.ts` still uses `@stremio/themes`; if `package.json` moves it to a new major version, compare the variable names in its `dist/index.js` (npm) with `theme/stremio.css`. `src/App/styles.less` still sets `font-family` on `html`, and still has `--border-radius`. For the light themes, `src/components/Logo/Logo.less` still has `.revealed` and `.image`, `src/components/MetaPreview/MetaPreview.less` still has `.meta-preview` with its logo image in `.logo`, `src/routes/Board/Spotlight/Spotlight.less` still has `.spotlight .art .scrim`, and `src/App/styles.less` still has `--outer-glow` and `--drop-shadow-color`: the light rules match those names. Also check that `.nvmrc` still says 22: if not, change the `node:22-alpine` lines. Then the three lines the audio fix ("No audio in the browser") patches, each still there once and still meaning the same: `webpack.config.js` has `worker: './node_modules/@stremio/stremio-core-web/worker.js'` (the core's worker, which `web/addon-fetch.js` now runs before), and `src/routes/Player/Player.js` has `forceTranscoding: forceTranscoding || casting,` inside the `video.load({...})` call (the patch adds `formats` after it), and `const isTorrent = ...` is still defined above it with the same meaning (the patch uses it). `src/App/SearchParamsHandler.js` still has `const onConfirm = React.useCallback(() => {` once, after `apply`, and still defines `normalize` and `DEFAULT_STREAMING_SERVER_URLS`: read it, because a renamed helper there doesn't stop the build, it breaks the app. If `package.json` moves `@stremio/stremio-video` past 0.1.1, also check that its `src/withStreamingServer/withStreamingServer.js` still takes `formats` from those arguments: if not, the build still works, but files the browser can play would skip the server again.
  4. `cd ~/homeserver/stremio && docker compose build --pull stremio-web && docker compose up -d stremio-web`. The build stops by itself if the tag points at another commit, or the page template or a patched line changed shape.
  5. The app is a service worker app: browsers switch to the new version after Stremio's update prompt, or once every tab showing it has been closed, dashboard tabs included (the dashboard keeps Stremio's frame open once used).
- **Web server:** `express` is pinned in `web/Dockerfile` (4.22.3). Now and then, `npm view express@4 version` (or https://www.npmjs.com/package/express) shows the latest 4.x; change the pin and rebuild as in step 4. `--pull` also picks up Node and Alpine fixes.
