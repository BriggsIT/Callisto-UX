#!/usr/bin/env python3
"""Write a trimmed health summary for the dashboard's Health section.

Installed as /usr/local/sbin/health-status and run as root every 60 s by health-status.timer.
Writes /run/homeserver-dashboard/health.json, which the dashboard container reads read-only.

Every check is cheap, so all run each time: no restic and no apt. The backup result comes from
files backup.sh leaves in /var/lib/restic; pending updates from the count apt's own hook keeps
for the login message, and the Updates page's job, results and lists from the files homeserver-update
leaves in /var/lib/homeserver-update (system/updates/). Nothing that can hold a secret is read: docker
ps gets an explicit template (never command lines, labels, mounts or env), and the certificates are
checked with a TLS handshake, the way a browser sees them.
"""
import glob
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

OUT = '/run/homeserver-dashboard/health.json'
PS_FORMAT = '{{.Names}}\t{{.State}}\t{{.Status}}\t{{.Image}}'  # Image: the name it was started from, or an ID once that tag has moved
BACKUP_STATE = '/var/lib/restic'  # last-run (exit code) and last-success, written by backup.sh
UPDATES = '/var/lib/update-notifier/updates-available'
REBOOT = '/run/reboot-required'  # and .pkgs: the packages that asked for it
UPDATE_STATE = '/var/lib/homeserver-update'  # the Updates page's jobs (system/updates/homeserver-update.sh)
UPDATE_JOBS = ('all', 'system', 'apps', 'reboot', 'check')
# apt-get -s lines: 'Inst docker-ce [5:29.4.3-1] (5:29.5.0-1 Docker CE:resolute [amd64])'. A new package has no [old].
INST = re.compile(r'^Inst (\S+) (?:\[(\S+)\] )?\((\S+)', re.M)
TAILSCALE_DEB = '/var/lib/dpkg/info/tailscale.list'  # Tailscale installed as a package, which apt can update
MEDIA = '/mnt/media'  # Jellyfin's films and transcodes (system/README.md, "Media filesystem")
# The wildcard certificate is checked through one of the names it covers.
CERTS = [('example.com', 'example.com'), ('*.example.com', 'test.example.com')]


def iso(ts):
    return None if ts is None else datetime.fromtimestamp(ts, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def mtime(path):
    try:
        return os.stat(path).st_mtime
    except OSError:
        return None


def read(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return ''


def containers(ps):
    out = []
    for line in ps.splitlines():
        parts = line.split('\t')
        if len(parts) != 4:
            continue
        name, state, status, image = parts
        # Every Docker 29 puts health in the status text ("Up 2 hours (healthy)", "(health: starting)");
        # {{.HealthStatus}} only exists in later 29.x CLIs.
        m = re.search(r'\((healthy|unhealthy|health: starting)\)$', status)
        out.append({'name': name, 'state': state, 'health': m.group(1).removeprefix('health: ') if m else '', 'status': status, 'image': image})
    return sorted(out, key=lambda c: c['name'])


def backup(state, next_elapse):
    code = read(os.path.join(state, 'last-run'))
    # systemctl --timestamp=unix prints "@<seconds>", or nothing when the timer isn't scheduled.
    nxt = next_elapse.strip()
    return {
        'lastRun': iso(mtime(os.path.join(state, 'last-run'))),
        'exitCode': int(code) if code.isdigit() else None,
        'lastSuccess': iso(mtime(os.path.join(state, 'last-success'))),
        'next': iso(int(nxt[1:])) if nxt.startswith('@') and nxt[1:].isdigit() else None,
    }


def updates(state, active, tailscale_deb=TAILSCALE_DEB):
    """The Updates page: the job running now (or killed halfway), what's pending, and each job's last result."""
    def last(job):
        path = os.path.join(state, f'{job}.last')
        code, started, step = (read(path).split(' ', 2) + ['', ''])[:3]  # "<exit code> <start, unix time> <step>"
        if not code.lstrip('-').isdigit() or not started.isdigit():
            return None
        return {'at': iso(mtime(path)), 'started': iso(int(started)), 'exitCode': int(code), 'step': step}

    step = os.path.join(state, 'step')
    job, _, now = read(step).partition(' ')
    # A oneshot is 'activating' while its script runs. The step file too: the unit is still active for a moment
    # after the script has removed it and recorded the result.
    running = bool(job) and active.strip() in ('activating', 'deactivating')
    apps = [line.split('\t') for line in read(os.path.join(state, 'apps')).splitlines()]
    return {
        'running': running,
        # The script removes its step file however it ends, so one left over means it was killed (time limit, power cut).
        'interrupted': bool(job) and not running,
        'job': job or None,
        'step': now or None,
        'stepSince': iso(mtime(step)) if job else None,
        'checked': iso(mtime(os.path.join(state, 'pending'))),
        'packages': [{'name': n, 'from': old or None, 'to': new} for n, old, new in INST.findall(read(os.path.join(state, 'pending')))],
        'apps': [{'name': a[0], 'image': a[1], 'newer': {'1': True, '0': False}.get(a[2])} for a in apps if len(a) == 3],
        'last': {j: last(j) for j in UPDATE_JOBS},
        'tailscaleApt': os.path.exists(tailscale_deb),
    }


def cert(name, host, port=443):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=5) as sock:
            with ssl.create_default_context().wrap_socket(sock, server_hostname=host) as tls:
                return {'name': name, 'expires': iso(ssl.cert_time_to_seconds(tls.getpeercert()['notAfter'])), 'error': None}
    except OSError as e:
        # An expired or wrong certificate fails verification, which says why ("certificate has expired").
        return {'name': name, 'expires': None, 'error': getattr(e, 'verify_message', None) or e.strerror or str(e)}


def pending_updates(text):
    m = re.search(r'(\d+) updates? can be applied immediately', text)
    return int(m.group(1)) if m else None


def cpu_temp(sysfs='/sys/class'):
    # Intel's package sensor: the x86_pkg_temp thermal zone, or coretemp's temp1 if that driver is the one loaded.
    for pattern, kind, want, temp in (('thermal/thermal_zone*', 'type', 'x86_pkg_temp', 'temp'),
                                      ('hwmon/hwmon*', 'name', 'coretemp', 'temp1_input')):
        for d in sorted(glob.glob(os.path.join(sysfs, pattern))):
            if read(os.path.join(d, kind)) == want:
                value = read(os.path.join(d, temp))
                if value.lstrip('-').isdigit():
                    return round(int(value) / 1000)
    return None


def disk(path='/'):
    du = shutil.disk_usage(path)
    # used / (used + available), like df and Glances: root's reserved blocks don't count as free.
    return {'used': du.used, 'total': du.total, 'free': du.free, 'percent': round(du.used / (du.used + du.free) * 100, 1)}


def media_expected(path=MEDIA, fstab='/etc/fstab'):
    # A server with no media drive has no fstab line for it: Health then leaves it out rather than say it isn't mounted.
    return os.path.ismount(path) or path in read(fstab).split()


def media(path=MEDIA):
    # None when it isn't mounted: the empty folder underneath would report the SSD's figures instead.
    return disk(path) if os.path.ismount(path) else None


def write(data, out):
    folder = os.path.dirname(out)
    os.makedirs(folder, mode=0o755, exist_ok=True)
    # Write then rename, so the page never reads a half-written file.
    fd, tmp = tempfile.mkstemp(dir=folder, prefix='.health-')
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(data, f)
        os.chmod(tmp, 0o644)
        os.replace(tmp, out)
    except BaseException:
        os.unlink(tmp)
        raise


def run(*cmd):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=20).stdout


def try_run(*cmd):
    # None, not a crash, when Docker or systemd doesn't answer (an update restarting them): the rest still gets written.
    try:
        return run(*cmd)
    except (OSError, subprocess.SubprocessError):
        return None


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    ps = try_run('docker', 'ps', '--all', '--format', PS_FORMAT)
    write({
        'generated': iso(time.time()),
        'containers': None if ps is None else containers(ps),
        'backup': backup(BACKUP_STATE, try_run('systemctl', 'show', '-P', 'NextElapseUSecRealtime', '--timestamp=unix', 'restic-backup.timer') or ''),
        'certs': [cert(name, host) for name, host in CERTS],
        'updates': updates(UPDATE_STATE, try_run('systemctl', 'show', '-P', 'ActiveState', 'homeserver-update.service') or ''),
        'system': {
            'disk': disk(),
            **({'media': media()} if media_expected() else {}),
            'rebootRequired': os.path.exists(REBOOT),
            'rebootSince': iso(mtime(REBOOT)),
            'rebootFor': sorted(set(read(REBOOT + '.pkgs').split())),
            'updates': pending_updates(read(UPDATES)),
            'tempC': cpu_temp(),
        },
    }, out)


if __name__ == '__main__':
    main()
