# Caddy with the Cloudflare DNS module, for the DNS challenge (Let's Encrypt
# certificates without anything reachable from the internet), and replace-response,
# which links the dashboard's theme into Authelia's page (Caddyfile, auth.example.com).
# replace-response has no releases: pinned to its latest commit (18 Jun 2025). The Cloudflare module is pinned the same
# way, to its latest release (23 Mar 2026): it runs inside the proxy that holds the token and every key, so bump it on
# purpose (README.md, Updating).
FROM caddy:2.11.9-builder AS builder
RUN xcaddy build \
    --with github.com/caddy-dns/cloudflare@v0.2.4 \
    --with github.com/caddyserver/replace-response@80962887e4c680abfd1b11ce1403fa8cc0fdd3d6

FROM caddy:2.11.9
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
