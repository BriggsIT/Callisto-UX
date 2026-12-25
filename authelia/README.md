# Single sign-on: Authelia

Part of [Callisto](../README.md).

`https://auth.example.com`. One login (a password plus an authenticator app or passkey) covers every site whose Caddy block has `import authelia`. Who gets in is set in `config/configuration.yml` under `access_control`, and anything not listed there is denied. Everything on `example.com` needs two-factor, with six exceptions:
- `test`: open to anyone who can reach it.
- `vault`: Vaultwarden has its own login, but `/admin` still needs two-factor.
- `term` and `files`: two-factor, and only from Tailscale addresses (`100.64.0.0/10`) or the trusted desktop (`192.168.0.20`: give it a fixed address in your router). Caddy checks the connection's address too.
- `example.com/api/zomboid/...` and `/api/updates/...`: the Zomboid page's API, which can run any command on the game server, and the Updates page's buttons, which queue root jobs on the host. Two-factor, from Tailscale or the trusted desktop only, like `term`, with the same check in Caddy. See [zomboid/README.md](../zomboid/README.md) and [system/updates/README.md](../system/updates/README.md).
- `stremio-server`: Stremio's streaming server. No two-factor (its clients can't sign in), and only from Tailscale or the home network (`192.168.0.0/24`). See [stremio/README.md](../stremio/README.md).
- `jellyfin`: Jellyfin, which has its own login. No two-factor (the TV app can't sign in to Authelia), and only from Tailscale or the home network, like `stremio-server`. See [jellyfin/README.md](../jellyfin/README.md).

Who gets what: users in the `admins` group (`groups: ['admins']` in `config/users_database.yml`) get the terminal, Files, the Keys page, the Zomboid page and the Updates page. Any other user gets the dashboard, the Vault, Stremio and Jellyfin, and is refused the rest (the Keys page opens but can't load or save).

Image `authelia/authelia:4.39.28`, running as uid 1000 (`myserver`).

- `config/configuration.yml`: committed. It holds no secrets.
- `config/users_database.yml`: users and password hashes. Gitignored, mode 600.
- `secrets/`: `jwt_secret` and `storage_encryption_key`. Gitignored. Don't print them.
- `data/`: `db.sqlite3` (registered 2FA devices, encrypted with `storage_encryption_key`) and `notification.txt` (one-time codes, since there's no mail server).
- `config/assets/`: committed. `logo.png` (login page) and `favicon.ico` in the dashboard's style, read through `server.asset_path`. Authelia won't start if this folder is missing.
- `theme/authelia.css`: committed. The dashboard's theme for Authelia's pages (see "Look, and opening inside the dashboard").

First time, once the proxy is running:

```bash
cd ~/homeserver && git pull
cd ~/homeserver/authelia
id -u                                          # must print 1000 (compose.yaml runs Authelia as 1000:1000)
mkdir -p data && install -d -m 700 secrets     # before the first start, or Docker creates them owned by root
(umask 077; set -C; openssl rand -hex 64 > secrets/jwt_secret; openssl rand -hex 64 > secrets/storage_encryption_key)
#   set -C refuses to overwrite: a second run can't replace the key that decrypts db.sqlite3
docker run --rm -it authelia/authelia:4.39.28 authelia crypto hash generate argon2
#   type the password twice; copy the $argon2id$... text after "Digest: "
cp config/users_database.yml.example config/users_database.yml && chmod 600 config/users_database.yml && nano config/users_database.yml
#   paste the hash over the placeholder, inside the single quotes
docker compose up -d
docker compose logs authelia                   # expect "Listening for non-TLS connections on ... path '/'" and no errors
(cd ~/homeserver/proxy && docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile) && docker restart caddy   # picks up the Caddyfile changes (import authelia, auth.example.com)
sudo tailscale set --snat-subnet-routes=false  # tailnet clients keep their 100.x address, which the term rule checks
```

Register two-factor:

1. Open `https://example.com`. It redirects to `https://auth.example.com`. Log in as `yourname`.
2. Choose to register a one-time password (authenticator app). Authelia says it has emailed a code. There is no email: the code is in a file on the server, valid for 5 minutes, and only the latest message is kept:
   ```bash
   tail -n 20 ~/homeserver/authelia/data/notification.txt
   ```
   Type the code in, then scan the QR code with the authenticator app.
3. Passkey (optional): `https://auth.example.com/settings/two-factor-authentication`. If more than 10 minutes have passed since the last code, it asks for a new one from the same file. A passkey replaces typing the username, but two-factor sites still ask for the password.

Day to day:

- **Change config:** edit `config/configuration.yml`, check it with `docker compose run --rm --no-deps authelia authelia config validate`, then `docker compose restart authelia`. A config Authelia rejects takes every site down with it, so check first. Restarting logs everyone out, because sessions are kept in memory.
- **Add a user or change a password:** generate a hash with the `docker run` line above, edit `config/users_database.yml`, then restart. **Give a new user `groups: []`, not `admins`,** unless they should have the whole server: the terminal is root, Files reaches the whole home folder, and the Keys page is one file everyone shares. They also need their own Vault and Jellyfin accounts: for the Vault, open signups for a moment (`SIGNUPS_ALLOWED=true` in `vaultwarden/.env`, `docker compose up -d`), let them create an account, then close them again ([vaultwarden/README.md](../vaultwarden/README.md), step 2); for Jellyfin, Jellyfin's **Dashboard → Users → +**.
- **Protect a new site:** put `import authelia` as the first line of its `handle` block in `proxy/Caddyfile`. Add an `access_control` rule only if it needs something other than two-factor.
- **Locked out after failed logins:** the IP is banned for 5 minutes after 3 failures within 2 minutes.
- **Backups:** back up `secrets/` along with `data/`, because `storage_encryption_key` is what decrypts `db.sqlite3`. If the key is lost, delete `data/db.sqlite3` and register your 2FA devices again.

Look, and opening inside the dashboard:

- The dashboard opens `https://auth.example.com/settings` as its Account page, inside itself. Re-login for an embedded app also happens inside the dashboard. `server.headers.csp_template` in `config/configuration.yml` is Authelia's default CSP, except that `frame-ancestors` allows `https://example.com` and nothing else. Caddy removes Authelia's `X-Frame-Options: DENY` from those pages only, because it contradicts the CSP.
- `theme: 'dark'` is the base. Caddy adds `theme/authelia.css` on top: the `replace` module in `proxy/Dockerfile` puts a `<link>` to it into Authelia's page. Caddy serves the file at `/bserver-theme/`, the dashboard's fonts at `/bserver-fonts/`, and at `/bserver-palette.css` the colours and fonts of the theme picked in the dashboard (`dashboard/site/themes/apps/`, chosen by its `bserver_theme` cookie: [dashboard/README.md](../dashboard/README.md#themes)). The file only sets Authelia's colour variables, the fonts and the background. With a light palette (Callisto and the Creamy themes) it also turns Authelia's colour scheme light and gives its red, green, amber and blue (its own, and the few plain Tailwind ones in the passkey and one-time password dialogs) the palette's deeper ones, which read on a light page; a browser without `light-dark()` (before Safari 17.5, Chrome 123, Firefox 120) keeps Authelia's there. If it ever goes missing, the pages still work in Authelia's own dark theme; if only the palette is missing, the colours go wrong but everything still works. Edits to either show on the next page load, no restart.
- **Upgrading Authelia:** compare the new default CSP (https://www.authelia.com/c/server, `csp_template`) with `configuration.yml` and copy over any new directives, keeping `frame-ancestors https://example.com`. Also check that `web/src/themes/tailwind-themes.css` in the new version still uses the variable names `theme/authelia.css` sets, and that its dark theme's `--destructive`, `--success`, `--success-foreground` and `--info` are still the values written in that file. Likewise Tailwind's `--color-green-500`, `-green-600`, `-amber-400`, `-amber-500`, `-amber-700` and `-red-400`: compare them with `theme.css` of the `tailwindcss` version in the new `web/package.json` (https://unpkg.com/tailwindcss@<version>/theme.css).
- **Logo:** to change it, replace `config/assets/logo.png` (square 256x256 PNG with transparent corners, shown 64px wide). No restart needed. The current one is the Callisto theme's helmet (`dashboard/brand/`, rendered at 256 px), and `config/assets/favicon.ico` is the same helmet at 32 and 48 px.
- **Passkeys inside the dashboard:** signing in with a passkey works inside the frame. If adding a new passkey fails there, open the Account page in its own tab with the dashboard's New tab button. Some browsers don't allow creating a passkey inside a frame.

Check it works:

- `docker ps` shows `authelia` as healthy.
- `curl -sI --resolve auth.example.com:443:127.0.0.1 https://auth.example.com/ | grep -i -E 'content-security-policy|x-frame-options'` shows `frame-ancestors https://example.com` and no `X-Frame-Options` line.
- The dashboard's Account page shows Authelia in the dashboard theme's colours and fonts, whichever theme is picked, and the browser console has no CSP errors.
- `curl -sI --resolve example.com:443:127.0.0.1 https://example.com` returns a `302` to `auth.example.com`.
- On the phone with Tailscale on, `https://test.example.com` shows `X-Forwarded-For: 100.x.x.x`. The `term` rule relies on that. If it shows `172.x.x.x` instead, the `tailscale set` line above hasn't taken effect.
