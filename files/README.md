# Files

Part of [Callisto](../README.md).

`https://files.example.com` is a file explorer for the server: [FileBrowser Quantum](https://github.com/gtsteffaniak/filebrowser) 2.1.0, opened from the dashboard's **Files** tile, inside the dashboard. It has three folders:

- **storage** (`~/storage`): upload, edit, rename and delete. It is **not** in the nightly backups (see "Day to day").
- **home** (`/home/myserver`): browse, preview and download, **read-only**. FileBrowser marks the folder read-only (`readOnly` in `config.yaml`), and the container gets it as a read-only mount (`compose.yaml`), so a misclick can't change a service's files. `~/storage` is left out of it, because it's the other folder.
- **media** (`/mnt/media/library`, Jellyfin's films): browse and download, **read-only** in the same two ways. Films go in over the Windows share ([system/samba/](../system/samba/README.md)) instead: a large video (a Blu-ray rip is 20-40 GB) often fails as a browser upload, and a misclick here could delete a file the backups don't cover.

There are no share links: sharing is off for your account and all three folders are private. There's also no WebDAV, no admin account and no password login. Quantum has no command runner.

## Hidden files

There are two layers:

- **Masked**, so FileBrowser never sees the real thing. `compose.yaml` mounts an empty file or folder over each of these: every service's `.env`, `authelia/config/users_database.yml`, `authelia/secrets/`, `terminal/keys/`, every service's `data/` (live databases and keys, FileBrowser's own included), `~/.ssh`, `~/.config` (which holds `gh`'s token) and `~/.claude` (Claude Code's login). Downloads, previews, searches and folder archives all see them as empty.
- **Left out of listings and search**: anything whose name starts with a dot, and any folder called `secrets` (the `rules` in `config.yaml`). These rules **don't apply to downloads**. Downloading a folder as an archive (zip or tar.gz) includes its hidden files, unless they're masked. That's why the masks exist.

Not masked: every other dotfile and dot-folder, such as `~/.claude.json`, `~/.bash_history`, `~/.docker` and the repo's `.git`. Some, like `~/.claude.json`, are saved by renaming a new copy over the old one, and that undoes a mask. They're hidden from listings and search, but a download of their parent folder as an archive includes them, so **don't download the whole home folder as an archive**.

A mask on a single file has the same weakness. If something replaces a masked `.env` or `users_database.yml` by renaming, its mask stays off until the container restarts. The container's health check looks for that. It also catches a new service's `.env` or `data/` that has no mask yet. Either way the container shows as `unhealthy`, and its dot on the dashboard changes colour (see "Day to day").

## How it's reached, and why

- **Sign-in is Authelia's.** Two-factor, and only from Tailscale or the trusted desktop (`192.168.0.20`), the same rule as the terminal (`authelia/config/configuration.yml`). Authelia then refuses every other device. FileBrowser takes the username from the `Remote-User` header (proxy auth) and creates your account on your first visit, so there's no second password.
- **The header can't be faked.** Caddy's `forward_auth` copies `Remote-User` from Authelia's reply. Before that, it deletes any `Remote-User` the browser sent, even when Authelia's reply has none (checked in Caddy 2.11.9's source). Only Caddy shares the container's Docker network, `files`, so nothing else can send that header either.
- **Only FileBrowser's own pages can change files.** FileBrowser doesn't check which site sent a request, so a script on another `example.com` app could otherwise change files with your sign-in (make folders, or pack files into an archive and delete the originals). Caddy refuses anything but reading unless the browser says the request came from `files.example.com` itself (`Sec-Fetch-Site: same-origin`), the way the terminal and the Keys page refuse other sites.
- **Third-party container:** Caddy strips Authelia's session cookie before passing a request on. FileBrowser's own session cookie stays.
- **Framing:** Caddy adds a second Content-Security-Policy next to FileBrowser's own, and browsers apply both:
  - Only the dashboard may put it in a frame (and FileBrowser itself, for PDF previews). FileBrowser sends no `X-Frame-Options`.
  - It may run no scripts from other sites. Without this, the text editor would load extra language modes from cdn.jsdelivr.net. YAML, JSON and Markdown are built in; other languages open as plain text.
- **The container:**
  - It runs as uid 1000 with no capabilities, `no-new-privileges` and a read-only root.
  - It writes only to `data/` (its database and cache), `~/storage` and a `/tmp` held in memory.
  - Its network is internal, so it can't reach the internet. Update checks are off as well, and analytics stay off (it has no admin to turn them on).
- **Look:** the dashboard's theme. `theme/files.css` sets the background, the panels, the text, the accent and the fonts from the palette of the theme picked in the dashboard: it starts by importing `/bserver-palette.css`, which Caddy answers with `dashboard/site/themes/apps/<theme>.css` ([dashboard/README.md](../dashboard/README.md#themes)), and Caddy serves the dashboard's fonts at `/bserver-fonts/`. With a light palette (Callisto and the Creamy themes) Files is light too, except two things FileBrowser picks in its own script for dark mode: the code editor and the colours of code in Markdown previews stay dark. Its hover colour needs `light-dark()` (Safari 17.5, Chrome 123, Firefox 120); an older browser shows FileBrowser's own, a faint white. `config.yaml` sets the name "Callisto files", and Cyberpunk's background (`#05070d`) and cyan accent for the moment before the theme loads. The sidebar's default links are off. Switching the theme in the dashboard reloads Files, so save in the editor first.

Why FileBrowser Quantum: the original File Browser (`filebrowser/filebrowser`) was archived on 1 Sep 2026. It gets no more fixes, and its maintainers list session and JWT problems that will never be fixed. Quantum is its actively maintained fork: security releases continued through November 2026. It can also serve several folders, one of them read-only, which this setup needs. The `-slim` image leaves out ffmpeg and the document renderer: there are no video thumbnails or office previews, but there are fewer parsers of untrusted files.

## First time

Commands on the server, in this order. Steps 1 and 2 restart Authelia and Caddy, so check each config first: a config they refuse takes every site down.

```bash
cd ~/homeserver && git pull

# 1. Authelia: the files rule (shared with the terminal's). Restarting logs everyone out.
cd ~/homeserver/authelia
docker compose run --rm --no-deps authelia authelia config validate   # expect no errors
docker compose restart authelia

# 2. Caddy: the files site, and the "files" network (created here, so before step 4).
cd ~/homeserver/proxy
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile   # "Valid configuration"
docker compose up -d --force-recreate
docker logs caddy 2>&1 | tail -5                          # no errors

# 3. Backups (you: sudo asks for your password): freeze FileBrowser's database during the backup, and skip its cache.
cd ~/homeserver/system/backup && sudo install -m 755 backup.sh /usr/local/sbin/restic-backup

# 4. FileBrowser.
cd ~/homeserver/files
id -u                                                     # must print 1000 (the container runs as 1000)
mkdir -p ~/storage data                                   # before the first start, or Docker makes them root's
docker compose up -d
docker compose ps                                         # "healthy" after about 30 s
```

If `docker compose up` fails with "read-only file system" and a path under `/srv/home`, that masked path doesn't exist on this server, and Docker can't create it inside the read-only home folder. For a folder, create it (`/srv/home/x` is `~/x`, e.g. `mkdir -p ~/.claude`) and run `docker compose up -d` again. For a missing `.env`, set that service up first. Don't delete the mask line: a secret created there later would show.

If it fails with "bind source path does not exist" and `/mnt/media/library`, the media filesystem isn't set up or mounted: [system/README.md](../system/README.md#media-filesystem-mntmedia).

Then, in a browser (you):

1. Open the dashboard from the trusted desktop, or from the phone on Tailscale, and choose the **Files** tile. (If a device finds these names through its hosts file ("Home DNS" in [proxy/README.md](../proxy/README.md)), add `files.example.com` there first.) It should open inside the dashboard, signed in, with no FileBrowser login. The sidebar shows **storage**, **home** and **media**. The page is in the dashboard's theme: in Cyberpunk, dark, with the cyan accent and the dashboard's fonts.
2. In **storage**: upload a small file, rename it, delete it.
3. In **home**: the delete and upload actions are missing or refused. Open `homeserver/proxy`: there's no `.env`. Search for `.env`: nothing. Download the `proxy` folder: the `.env` inside the archive is empty. Download the `homeserver` folder as an archive: it opens, and `authelia/secrets` and `terminal/keys` inside it are empty.
4. From any other device on the home Wi-Fi, with Tailscale off: Authelia refuses.

## Check it works

```bash
cd ~/homeserver/files && docker compose ps                # filebrowser: healthy
docker exec caddy wget -qO- http://filebrowser/health      # {"message":"ok"}: Caddy reaches it
docker exec filebrowser sh -c 'wc -c /srv/home/homeserver/*/.env; ls -A /srv/home/.ssh /srv/home/homeserver/authelia/data'   # every .env 0 bytes; authelia/data and .ssh empty (no "Permission denied": the masks are mode 755)
docker exec filebrowser touch /srv/home/test               # "Read-only file system"
docker exec filebrowser touch /srv/media/test              # "Read-only file system"
docker exec filebrowser curl -sS -m 5 https://example.net  # fails: no internet
```

In the browser, open the developer tools on the Files page (Network tab, the `files.example.com` document). It has two `Content-Security-Policy` headers, one with `frame-ancestors 'self' https://example.com`, and no `X-Frame-Options`.

Other sites can't make changes. Open `https://test.example.com` in a tab, open the developer tools' Console and run the line below. Then look in **storage**: there's no `other-site-test` folder. Run the same line in the Console of `https://files.example.com` opened in its own tab: now the folder appears, which shows the line works. Delete the folder.

```js
fetch('https://files.example.com/api/resources?source=storage&path=/other-site-test&isDir=true', { method: 'POST', credentials: 'include', mode: 'no-cors' })
```

Tests for the masks and the health check (anywhere with Python): `python3 -m unittest discover -s files`. They check that every service's `.env` and `data/`, and the secret paths named in `.gitignore`, are masked in `compose.yaml`.

## Day to day

- **Change `config.yaml` or `theme/files.css`:** `docker compose restart filebrowser`. FileBrowser reads both only when it starts, and refuses to start if `config.yaml` has a key it doesn't know: `docker logs filebrowser` says which. A palette edit (`dashboard/site/themes/apps/`) needs no restart, only a reload.
- **`unhealthy`, or the Files dot on the dashboard isn't green:** see what the check found:
  ```bash
  docker inspect --format '{{range .State.Health.Log}}{{.Output}}{{end}}' filebrowser
  ```
  - A path that's already masked in `compose.yaml`: something replaced the file. Run `docker compose restart filebrowser`.
  - A new service's `.env` or `data/`: add its line to `compose.yaml`, then `docker compose up -d`.
  - Nothing listed: FileBrowser itself isn't answering. Check `docker logs filebrowser`.
- **A new secret in the home folder** (a service's `.env`, `secrets/` or keys folder, or a token directory in `~`): add a line to `compose.yaml` (`/dev/null:` for a file, `tmpfs` for a folder), `docker compose up -d`, and run the tests.
- **Update FileBrowser:** read the [release notes](https://github.com/gtsteffaniak/filebrowser/releases) (Quantum moves fast and renames settings), change the image tag in `compose.yaml`, then `docker compose pull && docker compose up -d`. Check the theme still applies; the variable names `theme/files.css` uses are in Quantum's `frontend/public/css/variables.css`.
- **Files stopped after a reboot (red dot), and Jellyfin too:** the media filesystem isn't mounted, so Docker won't start either. `findmnt /mnt/media` shows nothing. Mount it (`sudo mount /mnt/media`; if that fails, see [system/README.md](../system/README.md#media-filesystem-mntmedia)), then `docker start filebrowser jellyfin`.
- **Backups:** `data/database.sqlite` (your account and FileBrowser's settings) is backed up. FileBrowser is frozen while restic reads it, like Authelia. `data/cache/` (the search index and thumbnails) is left out: it rebuilds itself. **`~/storage` isn't backed up.** To include it, add `/home/myserver/storage` to `PATHS` in `system/backup/backup.sh` and reinstall the script. Bear in mind the off-site storage it will take.

## The media folder

**media** is `/mnt/media/library`, on the media filesystem ([system/README.md](../system/README.md#media-filesystem-mntmedia)). `compose.yaml` mounts it with the long syntax and `create_host_path: false`: if the filesystem isn't mounted, Docker refuses to start FileBrowser instead of making an empty `library` folder on the SSD, which would hide the problem from Jellyfin too. On startup, FileBrowser adds `defaultEnabled` folders to existing accounts.
