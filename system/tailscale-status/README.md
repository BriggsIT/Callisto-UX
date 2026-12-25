# Tailscale status for the dashboard

Part of [Callisto](../../README.md).

Every 30 seconds, `tailscale_status.py` runs `tailscale status --json` as root and writes a trimmed copy to `/run/homeserver-dashboard/tailscale.json`. The dashboard container mounts that folder read-only. It never gets Tailscale's socket, which can change settings, not just read them. The copy keeps names, online status, direct or relayed, last seen, key expiry, health and update info. It leaves out node keys, IDs and the public IP addresses of your other devices. `/run` is in memory, so nothing lands in the repo or the backups.

```bash
cd ~/homeserver/system/tailscale-status
sudo install -m 755 tailscale_status.py /usr/local/sbin/tailscale-status   # a root-owned copy, so root never runs files from the repo
sudo install -m 644 tailscale-status.service tailscale-status.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now tailscale-status.timer
sudo systemctl start tailscale-status.service && python3 -m json.tool /run/homeserver-dashboard/tailscale.json | head -20
docker restart dashboard   # only if the dashboard started before the folder existed
```

- Check: `systemctl list-timers tailscale-status.timer` shows it running every 30 s; the dashboard's Tailnet section lists the devices, with no "out of date" or "unavailable" message under them.
- After changing the script or units, repeat the install lines.
- Tests (anywhere with Python): `python3 -m unittest discover -s system/tailscale-status`.
