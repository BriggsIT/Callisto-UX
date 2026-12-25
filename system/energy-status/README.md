# Electricity for the dashboard

Part of [Callisto](../../README.md).

Every 60 seconds, `energy_status.py` runs as root and works out how much electricity the server has used. It writes `/run/homeserver-dashboard/energy.json` for the dashboard's Electricity card and Energy page ([dashboard/README.md](../../dashboard/README.md)), next to the Tailscale and health files (same folder, same read-only mount). The file holds kWh and hours per day and the power now: no money, no meter or account details. The page works out the cost from the unit rate in `dashboard/site/energy-rates.json`.

## What it measures, and how accurate it is

- **The CPU:** the chip's own energy counter (Intel RAPL, `/sys/class/powercap/intel-rapl:0`, "package-0": the cores, the graphics and the rest of the chip). Each run adds what it used since the last run. A memory counter ("dram") is added too if the chip has one (`grep . /sys/class/powercap/intel-rapl:0/*/name` lists it as dram). The counter is root-only on recent kernels, because read many times a second it can leak what the CPU is doing (the Platypus attack); hence root. The file only has minute averages. Needs that counter (tested on Intel only). Without it (`cat /sys/class/powercap/intel-rapl:0/name` finds nothing, even after `sudo modprobe intel_rapl_msr`), the card says "Not measuring" with the reason, and nothing else is affected.
- **The rest of the machine:** board, memory, SSDs, fan and the power supply's losses have no meter, so they're a constant: `REST_W` in `energy_status.py`, 10 W by default: about right for a small office PC, which idles at about 10-15 W at the wall, 2-4 W of it the CPU. Bigger machines can be several times that. Until it's checked with a power meter ([Calibrating](#calibrating)), the totals are right to roughly 20-30%.
- **Before counting started:** the hours the server was on, per day, from the systemd journal's list of boots (`journalctl --list-boots`), read at most hourly. The page prices them at the average measured since. If the journal can't be read, there are no estimates from before counting, and nothing else changes.
- **Not counted:** the first 20 seconds after each boot, and any gap of more than 15 minutes between runs (at full power the counter wraps round every half hour or so, and twice looks like once). The standing charge isn't included: it's paid with the server off too.

## Install (you, sudo)

```bash
cat /sys/class/powercap/intel-rapl:0/name   # package-0 (nothing there: sudo modprobe intel_rapl_msr)
cd ~/homeserver/system/energy-status
sudo install -m 755 energy_status.py /usr/local/sbin/energy-status   # a root-owned copy, so root never runs files from the repo
sudo install -m 644 energy-status.service energy-status.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now energy-status.timer
sudo systemctl start energy-status.service && python3 -m json.tool /run/homeserver-dashboard/energy.json | head -30
```

- Check: `systemctl list-timers energy-status.timer` shows it running every 60 s. The first run only takes a reading, so `"now"` is `null`; a minute later it has watts, and the dashboard's Electricity card shows them. `journalctl --list-boots | head` lists past boots: those are the estimated days. `journalctl -u energy-status.service -n 5` shows any problem it reported.
- After changing the script or units, repeat the install lines.
- Tests (anywhere with Python): `python3 -m unittest discover -s system/energy-status`.

## Calibrating

Once, with a plug-in power meter (or a smart plug that measures power) between the server and the wall:

1. Leave the server idle for 5 minutes, and read the meter: say 13 W.
2. At the same time, the Energy page's Now line says "CPU x W": say 3 W.
3. `REST_W` is the difference: 10 W. Change it in `energy_status.py` (whole watts are fine), then repeat the install lines.

Past days follow the new value: the state keeps the CPU's kWh and the hours apart, and adds the rest when it writes the file.

## Changing the rate

When the tariff changes, add the new unit rate to `dashboard/site/energy-rates.json`, with the day it starts. Days before it keep the old rate; a rate dated in the future waits for its day. Days before the first rate use the first rate. `bill_day` is the day of the month bills start (1 to 28). Static file: refresh the page, nothing restarts. A typo (a price in quotes, a date that doesn't exist) makes the page ignore that rate, so after editing run `node --test dashboard/stats.test.mjs`: it checks every rate in the file is accepted.

```json
{ "from": "2027-01-01", "pence": 24.50, "note": "bill 1 Jan to 1 Feb 2027" }
```

## The state file

Running totals live in `/var/lib/homeserver-energy/state.json` (made by systemd, root's): CPU kWh and hours per day for about 3 years, the last reading and the journal's days. It's written atomically, so a power cut leaves the old or the new file, never half of one. If it's missing or unreadable, counting starts again (the page says so) and an unreadable one is kept as `state.json.bad`.

It isn't in the backups (they take `~/homeserver` and Docker's volumes). That's acceptable: it's an estimate, and if it's lost, the days the journal still has come back as estimates rather than measurements.
