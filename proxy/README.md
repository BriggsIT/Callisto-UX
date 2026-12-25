# Proxy: Caddy

Part of [Callisto](../README.md). The front door for every `*.example.com` address.

## How it works

Names like `https://jellyfin.example.com` with real certificates, working at home and over Tailscale. Nothing public.

- **Reverse proxy: Caddy**, in `proxy/`. Its whole config is one readable `Caddyfile`, and it renews certificates by itself. The stock image can't do Cloudflare's DNS challenge, so build it with the `caddy-dns/cloudflare` module: a two-stage Dockerfile using the official `caddy:builder` image.
- **Certificates** from Let's Encrypt through the DNS challenge, so nothing has to be reachable from the internet. Caddy gets two: one for `*.example.com` (every service) and one for `example.com`. Every issued certificate is listed in public logs; the wildcard keeps individual service names out of them.
- **DNS:** Cloudflare records `*` and `@` → `192.168.0.10`, set to **DNS only** (grey cloud, not proxied).
  - At home, every device reaches the server directly. A device running a VPN app needs that app's local network option on (Mullvad calls it Local Network Sharing), or it can't reach `192.168.0.10`.
  - Away, Tailscale carries that one address: `myserver` advertises the route `192.168.0.10/32` (just the server, nothing else on the home network), approved in the Tailscale admin console. Follow Tailscale's current "subnet routers" guide. IPv4 forwarding is set permanently in `system/sysctl/`. Linux clients also need `--accept-routes`; phones, Windows and macOS accept routes by default.
  - For anyone not at home or on the tailnet, the address leads nowhere.
- **Only Caddy publishes ports** (80 and 443, plus 443/udp for HTTP/3). Every service joins a shared Docker network, `proxy`, or one of its own ("Adding a service", below), and Caddy reaches it by container name. Docker-published ports bypass `ufw` (Docker's rules come first), so Caddy's 80/443 are open on every interface whatever `ufw` says: fine, since the router forwards nothing in. Keeping every other service unpublished means nothing else is exposed that way. **One exception, if you run Project Zomboid:** it publishes its two game ports, UDP 16261 and 16262 (IPv4), for friends on Tailscale. They bypass `ufw` the same way: open to the home network and the tailnet, not the internet. See [zomboid/README.md](../zomboid/README.md). Without it, only Caddy publishes ports.
- **Token:** a Cloudflare API token from the "Edit zone DNS" template plus a **Zone · Zone · Read** permission (Caddy's Cloudflare module needs both), limited to `example.com`. It lives in `proxy/.env`, typed in by hand on the server (e.g. with `nano`). Never committed, never pasted into a chat. Commit `proxy/.env.example` with a placeholder instead.
- **First test:** a hello page (`traefik/whoami`) at `https://test.example.com`, checked from home and from the phone on mobile data. Then the dashboard goes at `https://example.com`.
- **Home DNS (check it):** many home routers, and some providers' resolvers, drop DNS answers that point at a private address such as `192.168.0.10` (DNS rebinding protection), so `*.example.com` may not resolve at home even though the records are right. On a home device, compare `nslookup test.example.com` with `nslookup test.example.com 1.1.1.1`. If the names don't resolve, use one of these: allow `example.com` in the router's rebinding setting, if it has one; encrypted DNS on the device (Android's Private DNS `one.one.one.one`, or a VPN's own DNS); or hosts-file lines (a hosts file has no wildcards, so list every name: `192.168.0.10 example.com auth.example.com term.example.com files.example.com vault.example.com stremio.example.com stremio-server.example.com jellyfin.example.com test.example.com`). For the server's own lookups (untested): under `eno1` in `system/netplan/` add `dhcp4-overrides: {use-dns: false}` and `dhcp6-overrides: {use-dns: false}` (`sudo netplan try`), put `[Resolve]`, `DNS=1.1.1.1#one.one.one.one 1.0.0.1#one.one.one.one` and `DNSOverTLS=yes` in `/etc/systemd/resolved.conf.d/dns.conf`, run `sudo systemctl restart systemd-resolved`, then check with `resolvectl query example.com`.

## Running it

Caddy built with the Cloudflare DNS module and `replace-response` (`Dockerfile`; the second links the dashboard's theme into Authelia's page), sites in `Caddyfile`. Certificates live in the `caddy_data` volume. It also mounts `authelia/theme/`, `jellyfin/theme/`, `dashboard/site/fonts/` and the apps' palettes (`dashboard/site/themes/apps/`) read-only, to serve them on the apps' addresses: each app's `/bserver-palette.css` is the palette of the theme in the dashboard's `bserver_theme` cookie ([dashboard/README.md](../dashboard/README.md#themes)).

```bash
cd ~/homeserver/proxy
cp .env.example .env && chmod 600 .env && nano .env   # first time: set CF_API_TOKEN
docker compose up -d --build
docker compose logs -f caddy                          # watch certificates being issued
```

After editing the `Caddyfile` or pulling a change to it, check it, then restart: a config Caddy refuses takes every site down, the browser terminal included. Restart, not `caddy reload`: git replaces the file, and the container's single-file mount keeps seeing the old copy until a restart.

```bash
cd ~/homeserver/proxy
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && docker restart caddy   # restarts only after "Valid configuration"
docker logs --tail 30 caddy
```

After changing `.env` (a new Cloudflare token), recreate instead, from an SSH session: `docker compose up -d --force-recreate` in `proxy/`. A restart keeps the old values: Docker reads `.env` only when it creates the container.

**A certificate isn't renewing** (Health: "The certificate for ... expires in N days", shown under 14 days; Caddy starts renewing at about 30): `docker logs caddy 2>&1 | grep -i error | tail -20` says why. Most often it's the Cloudflare token (deleted, rolled or expired): make a new one as in **Token** above, put it in `.env`, and recreate. Caddy tries again when it starts, and Health shows the new date within a few minutes.

Adding a service: no published ports; `networks: [proxy]` (declared `external: true`), or a network of its own declared in `proxy/compose.yaml` if it trusts headers, has no login or fetches any URL it's asked for; a `@name host name.example.com` matcher plus `handle` block in the wildcard site of the `Caddyfile`, with `import authelia` first. Also: a tile in `dashboard/site/apps.json`, FileBrowser masks for its `.env` and `data/` (`files/compose.yaml`, then `python3 -m unittest discover -s files`), `SQLITE_CONTAINERS` and any excludes in `system/backup/backup.sh`, and a line in the whole-server restore in [system/backup/README.md](../system/backup/README.md).

## Updating

Caddy is the front door: every request reaches it before any sign-in, so keep it current. Its releases and security advisories: https://github.com/caddyserver/caddy/releases and https://github.com/caddyserver/caddy/security/advisories (2026 had security fixes most months; read anything about `forward_auth`, `reverse_proxy` or headers first). To move on, change both `FROM` tags in `Dockerfile` (`caddy:2.11.9-builder` and `caddy:2.11.9`) to the new version, then, from an SSH session (recreating Caddy drops the browser terminal):

```bash
cd ~/homeserver/proxy
docker compose build --pull --no-cache                  # --pull: the base images; --no-cache: builds the modules again from scratch
docker compose run --rm --no-deps caddy caddy version   # the new version
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && docker compose up -d --force-recreate   # recreates only after "Valid configuration"
docker logs --tail 30 caddy
```

The same lines with the tags unchanged pick up Docker Hub's rebuilds of the same version (fixes in its base image); a plain `docker compose up -d --build` wouldn't: it reuses the images it already has. The Cloudflare module is pinned too (`@v0.2.4` in `Dockerfile`): to move it on, read its release notes (https://github.com/caddy-dns/cloudflare/releases), change the version, then run the same lines. The "Caddy 2.11.9" notes in the `Caddyfile` and [files/README.md](../files/README.md) say what was checked in that version's source: leave them as they are until they're checked again.
