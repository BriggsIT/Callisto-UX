#!/usr/bin/env python3
"""Work out how much electricity the server uses, for the dashboard's Electricity card and Energy page.

Installed as /usr/local/sbin/energy-status and run as root every 60 s by energy-status.timer. The CPU's energy
counter (Intel RAPL, /sys/class/powercap) is root-only on recent kernels: read many times a second it can leak
what the CPU is doing (the Platypus attack). Once a minute, averaged, it can't.

Each run adds the energy the CPU package used since the last run (cores, graphics and the rest of the chip),
plus the memory's if the chip has a counter for it, and the time it took. The rest of the machine at the wall
has no meter, so it's a constant, REST_W. Before counting started, the systemd journal's list of boots says
when the server was on; the page prices those hours at the average measured since.

Writes /run/homeserver-dashboard/energy.json, which the dashboard container reads read-only: kWh and hours per
day, nothing else. Money is worked out by the page, from dashboard/site/energy-rates.json. Running totals are
kept in /var/lib/homeserver-energy/state.json; a missing or unreadable one means starting again, never a crash.
"""
import glob
import json
import math
import os
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

OUT = '/run/homeserver-dashboard/energy.json'
STATE = '/var/lib/homeserver-energy/state.json'  # StateDirectory= in energy-status.service
RAPL = '/sys/class/powercap'
BOOT_ID = '/proc/sys/kernel/random/boot_id'
# Watts for everything but the CPU, at the wall: board, chipset, memory, drives, fan, network and the power supply's
# losses. 10 W suits a small office PC (they idle at about 10-15 W at the wall, 2-4 W of it the CPU package).
# Check it once with a plug-in power meter: system/energy-status/README.md, "Calibrating".
REST_W = 10
MAX_GAP = 900  # seconds; a longer gap isn't counted: at full power the counter wraps every ~30 min, and two wraps look like one
KEEP_DAYS = 1100  # about 3 years of days
JOURNAL_EVERY = 3600  # seconds between reads of the journal's boot list


class NoCounter(Exception):
    """The CPU's energy counter can't be read: missing, or not root."""


def iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def read(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return ''


def read_raw(path):  # read(), but errors reach the caller
    with open(path) as f:
        return f.read()


def zones(root=RAPL):
    # The package, plus its dram subzone if there is one. Never core or uncore: they're inside the package.
    pkg = os.path.join(root, 'intel-rapl:0')
    if read(os.path.join(pkg, 'name')) != 'package-0':
        return {}
    found = {'package-0': pkg}
    for sub in sorted(glob.glob(os.path.join(pkg, 'intel-rapl:0:*'))):
        if read(os.path.join(sub, 'name')) == 'dram':
            found['dram'] = sub
    return found


def sample(root=RAPL):
    """Each counter's reading and range, in microjoules: {zone: [energy_uj, max_energy_range_uj]}."""
    found = zones(root)
    if not found:
        raise NoCounter(f'No CPU energy counter: {root}/intel-rapl:0 (package-0) is missing. Is the intel_rapl_msr module loaded?')
    out = {}
    for name, path in found.items():
        try:
            out[name] = [int(read_raw(os.path.join(path, f))) for f in ('energy_uj', 'max_energy_range_uj')]
        except PermissionError:
            raise NoCounter(f"Can't read {path}/energy_uj: it's root-only, so this must run as root.") from None
        except (OSError, ValueError) as e:
            raise NoCounter(f"Can't read {path}/energy_uj: {e}") from None
    return out


def joules(last, now):
    """Energy used between two samples, or None if the counters changed (one appeared or went)."""
    if set(last) != set(now):
        return None
    total = 0
    for zone, (uj, top) in now.items():
        d = uj - last[zone][0]
        if d < 0:
            d += top  # it wrapped round: the package's range is about 262 kJ, a few hours at idle
        total += d
    return total / 1e6


def split_days(t0, t1):
    """Seconds of [t0, t1) in each local day: {'YYYY-MM-DD': seconds}. Local midnights, so a day is 23 or 25 h when the clocks change."""
    out = {}
    while t0 < t1:
        lt = time.localtime(t0)
        midnight = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday + 1, 0, 0, 0, 0, 0, -1))
        end = min(t1, max(midnight, t0 + 1))  # always moves on, even where clocks go back at midnight
        day = time.strftime('%Y-%m-%d', lt)
        out[day] = out.get(day, 0) + end - t0
        t0 = end
    return out


def add(days, t0, t1, cpu_kwh):
    # Spread over the days it covers, in proportion to time.
    for day, secs in split_days(t0, t1).items():
        d = days.setdefault(day, {'cpu': 0.0, 'hours': 0.0})
        d['cpu'] += cpu_kwh * secs / (t1 - t0)
        d['hours'] += secs / 3600


def count(state, boot, mono, wall, uj):
    """Adds the time since the last run, if it can be counted. Returns the CPU's watts over it, or None."""
    last = state['last']
    state['last'] = {'boot': boot, 'mono': mono, 'uj': uj}
    dt = mono - last['mono'] if last else 0
    # First run, or a reboot (the counters start again): only a new baseline. So is a long gap.
    if not last or not boot or last['boot'] != boot or not 0 < dt <= MAX_GAP:
        return None
    j = joules(last['uj'], uj)
    if j is None:
        return None
    add(state['days'], wall - dt, wall, j / 3.6e6)
    return j / dt


def boots(text):
    """(first, last) in seconds for each boot in `journalctl --list-boots -o json`. Its fields, from systemd's
    journalctl-misc.c: index, boot_id, first_entry, last_entry (microseconds, null if unknown)."""
    data = json.loads(text)
    if not isinstance(data, list):
        raise ValueError('not a list of boots')
    out = []
    for b in data:
        first, last = (b.get('first_entry'), b.get('last_entry')) if isinstance(b, dict) else (None, None)
        if isinstance(first, int) and isinstance(last, int) and 0 < first <= last:
            out.append((first / 1e6, last / 1e6))
    return out


def on_hours(spans, before):
    """Hours on per local day, only before `before` (when counting started: from then on it's measured)."""
    days = {}
    for first, last in spans:
        for day, secs in split_days(first, min(last, before)).items():
            days[day] = days.get(day, 0) + secs / 3600
    return days


def list_boots():
    return subprocess.run(['journalctl', '--list-boots', '-o', 'json', '--no-pager', '-q'],
                          check=True, capture_output=True, text=True, timeout=60).stdout


def journal(state, wall, run=list_boots):
    # At most hourly. Without a persistent journal it only knows this boot; if it fails, carry on without it.
    j = state['journal']
    if 0 <= wall - j['checked'] < JOURNAL_EVERY:
        return
    j['checked'] = wall
    try:
        found = on_hours(boots(run()), state['since'])
    except (OSError, ValueError, subprocess.SubprocessError) as e:
        j['error'] = str(e) or type(e).__name__
        return
    j['error'] = None
    for day, hours in found.items():  # the larger of old and new: a boot the journal has since deleted keeps its day
        j['days'][day] = max(hours, j['days'].get(day, 0))


def prune(days):
    for day in sorted(days)[:-KEEP_DAYS]:
        del days[day]


def fresh(wall, note):
    return {'v': 1, 'since': wall, 'note': note, 'last': None, 'days': {}, 'journal': {'checked': 0, 'days': {}, 'error': None}}


def number(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def valid(s):
    # The whole shape, so a damaged file means starting over rather than a crash every minute.
    last, j = s.get('last'), s.get('journal')
    return (s.get('v') == 1 and number(s.get('since')) and isinstance(s.get('note'), (str, type(None)))
            and isinstance(s.get('days'), dict)
            and all(isinstance(d, dict) and number(d.get('cpu')) and number(d.get('hours')) for d in s['days'].values())
            and (last is None or (isinstance(last, dict) and isinstance(last.get('boot'), str) and number(last.get('mono'))
                                  and isinstance(last.get('uj'), dict)
                                  and all(isinstance(v, list) and len(v) == 2 and all(isinstance(n, int) for n in v) for v in last['uj'].values())))
            and isinstance(j, dict) and number(j.get('checked')) and isinstance(j.get('error'), (str, type(None)))
            and isinstance(j.get('days'), dict) and all(number(h) for h in j['days'].values()))


def load(path, wall):
    try:
        with open(path) as f:
            s = json.load(f)
        if isinstance(s, dict) and valid(s):
            return s
        why = 'not the expected shape'
    except FileNotFoundError:
        return fresh(wall, 'No saved totals were found, so counting started afresh.')
    except (OSError, ValueError) as e:
        why = str(e)
    try:
        os.replace(path, path + '.bad')  # kept, in case it can be mended by hand
    except OSError:
        pass
    return fresh(wall, f"The saved totals couldn't be read ({why}), so counting started again. The old file is {path}.bad.")


def write(data, out, mode=0o644):
    folder = os.path.dirname(out)
    os.makedirs(folder, mode=0o755, exist_ok=True)
    # Write then rename, so neither the page nor the next run reads a half-written file (fsync: power cuts).
    fd, tmp = tempfile.mkstemp(dir=folder, prefix='.energy-')
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(data, f)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, mode)
        os.replace(tmp, out)
    except BaseException:
        os.unlink(tmp)
        raise


def summary(state, wall, cpu_w, error):
    days = state['days']
    kwh = {day: d['cpu'] + REST_W * d['hours'] / 1000 for day, d in days.items()}
    hours = sum(d['hours'] for d in days.values())
    return {
        'generated': iso(wall),
        'since': iso(state['since']),
        'restW': REST_W,
        'now': None if cpu_w is None else {'cpu': round(cpu_w, 1), 'rest': REST_W, 'total': round(cpu_w + REST_W, 1)},
        'averageW': round(sum(kwh.values()) * 1000 / hours, 1) if hours > 0 else None,
        'measured': {day: {'kwh': round(kwh[day], 4), 'hours': round(days[day]['hours'], 3)} for day in sorted(days)},
        'estimated': {day: {'hours': round(h, 3)} for day, h in sorted(state['journal']['days'].items())},
        'zones': sorted(state['last']['uj']) if state['last'] else [],
        'note': state['note'],
        'journal': state['journal']['error'],
        'error': error,
    }


def run(out, state_path, rapl=RAPL, boot_path=BOOT_ID, wall=None, mono=None, journal_cmd=list_boots):
    wall = time.time() if wall is None else wall
    mono = time.clock_gettime(time.CLOCK_BOOTTIME) if mono is None else mono  # steady within a boot, unlike the wall clock
    state = load(state_path, wall)
    cpu_w = error = None
    try:
        cpu_w = count(state, read(boot_path), mono, wall, sample(rapl))
    except NoCounter as e:
        error = str(e)
        print(error, file=sys.stderr)
    journal(state, wall, journal_cmd)
    prune(state['days'])
    prune(state['journal']['days'])
    write(state, state_path, 0o600)
    write(summary(state, wall, cpu_w, error), out)


def main():
    run(sys.argv[1] if len(sys.argv) > 1 else OUT, sys.argv[2] if len(sys.argv) > 2 else STATE)


if __name__ == '__main__':
    main()
