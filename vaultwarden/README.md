# Password vault: Vaultwarden

Part of [Callisto](../README.md).

`https://vault.example.com`. A password vault that works with the official Bitwarden apps and browser extension. You can only reach it at home or over Tailscale. When you're away without Tailscale, the apps still show their offline copy, read-only.

- **No single sign-on in front of the vault itself.** It has its own login (master password plus two-step login), and the Bitwarden apps call its API directly. Caddy sends `/admin` through Authelia, and the admin page stays off until `ADMIN_TOKEN` is set.
- **Data** is in `vaultwarden/data/`: the SQLite database, attachments and keys. It's owned by root because the container runs as root. **Backups (`system/backup`) must be running, and a restore tested, before real passwords go in.**
- **Nobody can recover or reset the master password.** If you lose it, the vault is gone.
- **Skipped: mobile push notifications** (they need a Bitwarden installation key). Phones sync when the app opens, or with a manual sync.

**First time** (after `proxy/` and `authelia/` are running):

```bash
cd ~/homeserver && git pull
cd ~/homeserver/vaultwarden
cp .env.example .env && chmod 600 .env     # starts with SIGNUPS_ALLOWED=true
docker compose up -d
(cd ~/homeserver/proxy && docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile) && docker restart caddy   # picks up vault.example.com; then check docker logs caddy
```

Do steps 1 and 2 straight away: while signups are open, anyone on the home network or tailnet can create an account.

1. Open `https://vault.example.com` and choose **Create account**. Use a long master password you've never used anywhere else, for example 5 or more random words. Write it down and keep it somewhere safe offline: it can't be recovered.
2. Close signups:
   ```bash
   cd ~/homeserver/vaultwarden
   sed -i 's/^SIGNUPS_ALLOWED=.*/SIGNUPS_ALLOWED=false/' .env && docker compose up -d
   docker compose exec vaultwarden printenv SIGNUPS_ALLOWED    # expect: false
   ```
   Keep the `SIGNUPS_ALLOWED` line in `.env`: if it's missing, Vaultwarden allows signups. The **Create account** link stays on the login page (because there's no email server), but Vaultwarden turns down new accounts.
3. In the web vault, go to **Settings → Security → Two-step login** and turn on an authenticator app. Keep the recovery code with the master password.
4. In the phone app, the desktop app and the browser extension: on the login screen, open **Logging in on** (in the desktop app it's **Accessing**), choose **Self-hosted**, enter Server URL `https://vault.example.com`, Save, then log in.
5. Add or import real passwords only once backups are running.

**Day to day**
- Update: read the release notes, change the tag in `compose.yaml`, then run `docker compose pull && docker compose up -d`. Then open the vault and check the dashboard's theme still applies. It uses the web vault's colour variables, checked against 1.37.5 (web vault 2026.10.1), and those can change between versions. See the comment at the top of `templates/scss/user.vaultwarden.scss.hbs`. Also check `/css/vaultwarden.css` still starts with `@import` ("Check" below) and still contains `@container` and `@supports` (the grep under "After editing"): a new Vaultwarden could build its stylesheet differently.
- Logs: `docker logs vaultwarden`.

**Check it works**
- After about a minute, `docker ps` shows `vaultwarden` as `(healthy)`.
- `https://vault.example.com` shows the login page.
- `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' --resolve vault.example.com:443:127.0.0.1 https://vault.example.com/admin` prints `302 https://auth.example.com/...` (Authelia), not `200`.
- Live sync: log in from two browsers and rename an item in one. The other should update straight away. In the browser's developer tools, `/notifications/hub` shows a 101 (WebSocket).

**Inside the dashboard**

The dashboard opens the vault in a frame, styled like the dashboard.
- **Framing:** `ALLOWED_IFRAME_ANCESTORS` in `compose.yaml` adds `https://example.com` to Vaultwarden's CSP `frame-ancestors` list. That list already allows the vault itself and the Bitwarden browser extensions. No other site can put the vault in a frame. Vaultwarden also sends `X-Frame-Options: SAMEORIGIN`. It can't name another address, and browsers ignore it once `frame-ancestors` is there, so Caddy drops it from those responses. Images carry no `frame-ancestors`, so they keep it.
- **Look:** `templates/scss/user.vaultwarden.scss.hbs` is Vaultwarden's official hook for extra CSS, mounted read-only with `TEMPLATES_FOLDER`. It sets the web vault's own colour variables, for every web vault theme (Light, Dark and System), from the palette of the theme picked in the dashboard: it starts by importing `/bserver-palette.css`, which Caddy answers with `dashboard/site/themes/apps/<theme>.css` ([dashboard/README.md](../dashboard/README.md#themes)). In Cyberpunk, text is in Share Tech Mono and headings are in Orbitron. With a light palette (Callisto and the Creamy themes) the vault is light whichever of its own themes is picked: the end of the file puts back what the web vault draws only for its Dark theme (the white logo, card logos, rules and form controls). The fonts come from `../dashboard/site/fonts`, mounted into the web vault so the vault serves them from its own address. Only the web vault changes: the phone, desktop and browser-extension apps keep Bitwarden's look. Switching the theme in the dashboard reloads the vault, which locks it.
- After editing `user.vaultwarden.scss.hbs`, run `docker compose restart vaultwarden`, then reload the page. Vaultwarden builds its CSS once, on the first request after it starts. A palette edit needs no restart, only a reload. An SCSS mistake only drops the theme: Vaultwarden logs `Compiling the Vaultwarden SCSS styles failed` and serves its normal look. (The light part is a CSS style query, `@container style(...)`, and an `@supports` block, which Vaultwarden's compiler passes through as they are: after a restart, `curl -s --resolve vault.example.com:443:127.0.0.1 https://vault.example.com/css/vaultwarden.css | grep -o -e '@container' -e '@supports' | sort -u` prints both. They need Safari 18, Chrome 111 or Firefox 151; an older browser shows the light themes with the Dark setting's white logo.) Never type two `{` in a row in that file, not even in a comment. The file goes through Handlebars first, and a Handlebars mistake can stop Vaultwarden from starting: `docker ps` shows it restarting, and `docker logs vaultwarden` shows a panic. Fix the file, or run `git checkout vaultwarden/templates`, then restart.
- These work in the frame: logging in, unlocking, two-step login with the authenticator app, copying passwords and live sync. A passkey or security key may not work inside a frame in every browser. If that prompt fails, open `https://vault.example.com` in its own tab.
- Check (on the server):
  - `curl -sI --resolve vault.example.com:443:127.0.0.1 https://vault.example.com/ | grep -i -e frame-ancestors -e x-frame-options` shows `frame-ancestors ... https://example.com;` and no `x-frame-options` line.
  - `curl -sI --resolve vault.example.com:443:127.0.0.1 https://vault.example.com/images/logo-white.svg | grep -i x-frame-options` still shows `SAMEORIGIN`.
  - `curl -s --resolve vault.example.com:443:127.0.0.1 https://vault.example.com/css/vaultwarden.css | head -c 40` starts with `@import` (browsers ignore an import anywhere else, and the vault's colours then go wrong).
  - `curl -s --resolve vault.example.com:443:127.0.0.1 https://vault.example.com/bserver-palette.css | head -1` prints the first line of the default palette, Callisto's (curl sends no theme cookie).
  - `curl -s -o /dev/null -w '%{http_code} %{content_type}\n' --resolve vault.example.com:443:127.0.0.1 https://vault.example.com/bserver-fonts/orbitron-700.woff2` prints `200 font/woff2`.

**Admin page** (off; turn it on only if you ever need it)
1. Run `docker exec -it vaultwarden /vaultwarden hash` and type a long random password twice (store it in the vault). It prints `ADMIN_TOKEN='$argon2id$...'`. That's a hash, not the password.
2. Run `nano ~/homeserver/vaultwarden/.env` and paste that line exactly as printed: keep the single quotes and the single `$` signs (no `$$`).
3. Run `cd ~/homeserver/vaultwarden && docker compose up -d`.
4. Open `https://vault.example.com/admin`. Authelia (two-factor) asks first, then the page asks for the admin password.
- Anything you save on the admin page goes to `data/config.json`, and from then on it overrides `.env` and `compose.yaml`, including `SIGNUPS_ALLOWED` and `ALLOWED_IFRAME_ANCESTORS`.
- To turn it off again: delete the `ADMIN_TOKEN` line from `.env`. If `data/config.json` exists, remove its `admin_token` entry (`sudo nano data/config.json`; afterwards `sudo grep -c admin_token data/config.json` should print 0). Then run `docker compose up -d`.
