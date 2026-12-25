# Test page: whoami

Part of [Callisto](../README.md).

`https://test.example.com`; shows the request as it reached the container. `docker compose up -d` in `whoami/` (after the proxy, which creates the `proxy` network).

Updating (open to the home network and Tailscale without sign-in, so keep it current): `cd ~/homeserver/whoami && docker compose pull && docker compose up -d`.
