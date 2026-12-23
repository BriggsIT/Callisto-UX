#!/usr/bin/env python3
"""Write a trimmed copy of `tailscale status --json` for the dashboard.

Installed as /usr/local/sbin/tailscale-status and run as root every 30 s by
tailscale-status.timer. The dashboard container reads the file read-only; it never
gets Tailscale's socket, which can change settings, not just read them.

Keeps only what the page shows: no node keys or IDs, and no peer's public IP:port
(CurAddr) - only whether the connection is direct or relayed.
"""
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

OUT = '/run/homeserver-dashboard/tailscale.json'


def when(value):
    # Go writes "never" as its zero time.
    return None if not value or value.startswith('0001-01-01') else value


def connection(p):
    # Same wording as `tailscale status`: idle, direct, or relayed (and through what).
    if not p.get('Active'):
        return 'idle'
    if p.get('CurAddr'):
        return 'direct'
    if p.get('PeerRelay'):
        return 'peer relay'
    return f"relay {p['Relay']}" if p.get('Relay') else 'relay'


def device(p):
    dns = (p.get('DNSName') or '').rstrip('.')
    return {
        # The admin console's machine name is the first label of the MagicDNS name.
        'name': dns.split('.')[0] or p.get('HostName') or '?',
        'os': p.get('OS') or '',
        'ips': p.get('TailscaleIPs') or [],
        'online': bool(p.get('Online')),
        'lastSeen': when(p.get('LastSeen')),
        'keyExpiry': when(p.get('KeyExpiry')),
        'expired': bool(p.get('Expired')),
        'exitNode': bool(p.get('ExitNode')),
        'routes': p.get('PrimaryRoutes') or [],
    }


def summarize(status, now):
    peers = []
    for p in (status.get('Peer') or {}).values():
        if p.get('ShareeNode'):   # a friend's device myserver is shared with (zomboid/): not ours, and `tailscale status` hides these too
            continue
        d = device(p)
        d.update(connection=connection(p), rx=p.get('RxBytes', 0), tx=p.get('TxBytes', 0))
        peers.append(d)
    peers.sort(key=lambda d: (not d['online'], d['name'].lower()))
    cv = status.get('ClientVersion') or {}
    update = None
    if cv.get('LatestVersion') and not cv.get('RunningLatest'):
        update = {'latest': cv['LatestVersion'], 'urgent': bool(cv.get('UrgentSecurityUpdate'))}
    return {
        'generated': now.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'state': status.get('BackendState', ''),
        'version': (status.get('Version') or '').split('-')[0],
        'tailnet': (status.get('CurrentTailnet') or {}).get('MagicDNSSuffix') or status.get('MagicDNSSuffix', ''),
        'health': status.get('Health') or [],
        'update': update,
        'self': device(status.get('Self') or {}),
        'peers': peers,
    }


def write(data, out):
    folder = os.path.dirname(out)
    os.makedirs(folder, mode=0o755, exist_ok=True)
    # Write then rename, so the page never reads a half-written file.
    fd, tmp = tempfile.mkstemp(dir=folder, prefix='.tailscale-')
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(data, f)
        os.chmod(tmp, 0o644)
        os.replace(tmp, out)
    except BaseException:
        os.unlink(tmp)
        raise


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    raw = subprocess.run(['tailscale', 'status', '--json'], check=True, capture_output=True, timeout=20).stdout
    write(summarize(json.loads(raw), datetime.now(timezone.utc)), out)


if __name__ == '__main__':
    main()
