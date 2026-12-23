"""Run: python3 -m unittest discover -s system/energy-status"""
import calendar
import json
import os
import shutil
import subprocess
import tempfile
import time
import unittest
from unittest import mock

import energy_status
from energy_status import on_hours, run

TOP = 262143328850  # max_energy_range_uj of a real package counter
J = 1_000_000  # microjoules in a joule


def setUpModule():
    global old_tz, ROOT
    ROOT = tempfile.mkdtemp()  # every rig's folder, removed at the end
    old_tz = os.environ.get('TZ')
    os.environ['TZ'] = 'Europe/London'
    time.tzset()


def tearDownModule():
    shutil.rmtree(ROOT)
    if old_tz is None:
        os.environ.pop('TZ', None)
    else:
        os.environ['TZ'] = old_tz
    time.tzset()


def utc(*when):
    return calendar.timegm(when + (0,) * (6 - len(when)))


def usec(ts):
    return int(ts * 1e6)


def boot_list(*spans):
    # The shape of `journalctl --list-boots -o json`, newest last.
    return json.dumps([{'index': i - len(spans) + 1, 'boot_id': f'{i:032x}', 'first_entry': usec(a), 'last_entry': usec(b)}
                       for i, (a, b) in enumerate(spans)])


class Rig:
    """A fake sysfs, boot id and journal, with the state and output files in a temporary folder."""

    def __init__(self, dram=False):
        self.dir = tempfile.mkdtemp(dir=ROOT)
        self.rapl = os.path.join(self.dir, 'powercap')
        self.state = os.path.join(self.dir, 'state', 'state.json')
        self.out = os.path.join(self.dir, 'run', 'energy.json')
        self.boot_path = os.path.join(self.dir, 'boot_id')
        self.journal = lambda: boot_list()
        self.zone('intel-rapl:0', 'package-0')
        self.zone('intel-rapl:0/intel-rapl:0:0', 'core')
        self.zone('intel-rapl:0/intel-rapl:0:1', 'uncore')
        if dram:
            self.zone('intel-rapl:0/intel-rapl:0:2', 'dram')
        self.boot('aaaa')

    def file(self, path, text):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w') as f:
            f.write(text)

    def zone(self, rel, name, uj=0):
        d = os.path.join(self.rapl, rel)
        self.file(os.path.join(d, 'name'), name + '\n')
        self.file(os.path.join(d, 'max_energy_range_uj'), f'{TOP}\n')
        self.set(rel, uj)

    def set(self, rel, uj):
        self.file(os.path.join(self.rapl, rel, 'energy_uj'), f'{uj}\n')

    def boot(self, boot_id):
        self.file(self.boot_path, boot_id + '\n')

    def run(self, wall, mono, pkg=None, dram=None):
        if pkg is not None:
            self.set('intel-rapl:0', pkg)
        if dram is not None:
            self.set('intel-rapl:0/intel-rapl:0:2', dram)
        run(self.out, self.state, self.rapl, self.boot_path, wall, mono, self.journal)
        with open(self.out) as f:
            return json.load(f)


T0 = utc(2026, 12, 14, 12, 0)  # a winter day: local time is UTC


class Counting(unittest.TestCase):
    def test_first_run_is_a_baseline(self):
        rig = Rig()
        out = rig.run(T0, 1000, pkg=5 * J)
        self.assertIsNone(out['now'])
        self.assertEqual(out['measured'], {})
        self.assertIsNone(out['averageW'])
        self.assertEqual(out['since'], '2026-12-14T12:00:00Z')
        self.assertEqual(out['generated'], '2026-12-14T12:00:00Z')
        self.assertEqual(out['zones'], ['package-0'])
        self.assertIn('No saved totals', out['note'])
        self.assertIsNone(out['error'])
        self.assertTrue(os.path.exists(rig.state))
        self.assertEqual(os.stat(rig.state).st_mode & 0o777, 0o600)
        self.assertEqual(os.stat(rig.out).st_mode & 0o777, 0o644)

    def test_normal_delta(self):
        rig = Rig()
        rig.run(T0, 1000, pkg=5 * J)
        out = rig.run(T0 + 600, 1600, pkg=6005 * J)  # 6000 J in 600 s: 10 W
        self.assertEqual(out['now'], {'cpu': 10.0, 'rest': 10, 'total': 20.0})
        # 6000 J = 0.001667 kWh, plus 10 W for 600 s = 0.001667 kWh
        self.assertEqual(out['measured'], {'2026-12-14': {'kwh': 0.0033, 'hours': 0.167}})
        self.assertEqual(out['averageW'], 20.0)
        self.assertIn('No saved totals', out['note'])  # still says how counting started

    def test_adds_up_over_runs(self):
        rig = Rig()
        rig.run(T0, 1000, pkg=0)
        for i in range(1, 7):
            out = rig.run(T0 + 600 * i, 1000 + 600 * i, pkg=i * 12000 * J)  # 20 W of CPU for an hour
        self.assertEqual(out['measured']['2026-12-14'], {'kwh': 0.03, 'hours': 1.0})
        self.assertEqual(out['averageW'], 30.0)

    def test_wrap(self):
        rig = Rig()
        rig.run(T0, 1000, pkg=TOP - 2000 * J)
        out = rig.run(T0 + 600, 1600, pkg=4000 * J)  # 2000 J up to the top, 4000 after it
        self.assertEqual(out['now']['cpu'], 10.0)

    def test_dram_is_added_core_and_uncore_are_not(self):
        rig = Rig(dram=True)
        rig.run(T0, 1000, pkg=0, dram=0)
        rig.set('intel-rapl:0/intel-rapl:0:0', 999999 * J)  # core: inside the package, never counted
        out = rig.run(T0 + 600, 1600, pkg=3000 * J, dram=1200 * J)
        self.assertEqual(out['zones'], ['dram', 'package-0'])
        self.assertEqual(out['now']['cpu'], 7.0)

    def test_reboot_starts_a_new_baseline(self):
        rig = Rig()
        rig.run(T0, 5000, pkg=900000 * J)
        rig.boot('bbbb')
        out = rig.run(T0 + 120, 30, pkg=100 * J)  # the counter started again from nothing
        self.assertIsNone(out['now'])
        self.assertEqual(out['measured'], {})
        out = rig.run(T0 + 180, 90, pkg=700 * J)
        self.assertEqual(out['now']['cpu'], 10.0)
        self.assertEqual(out['measured']['2026-12-14']['hours'], round(60 / 3600, 3))

    def test_reboot_with_the_same_uptime_still_counts_nothing(self):
        rig = Rig()
        rig.run(T0, 100, pkg=5000 * J)
        rig.boot('bbbb')
        out = rig.run(T0 + 600, 160, pkg=6000 * J)  # 60 s of uptime, as if no reboot: only the boot id tells
        self.assertIsNone(out['now'])
        self.assertEqual(out['measured'], {})

    def test_no_boot_id_counts_nothing(self):
        rig = Rig()
        os.remove(rig.boot_path)  # can't tell a reboot from a gap: count nothing
        rig.run(T0, 1000, pkg=0)
        out = rig.run(T0 + 60, 1060, pkg=600 * J)
        self.assertIsNone(out['now'])
        self.assertEqual(out['measured'], {})

    def test_long_gap_is_not_counted(self):
        rig = Rig()
        rig.run(T0, 1000, pkg=0)
        out = rig.run(T0 + 3600, 4600, pkg=36000 * J)  # the timer stopped for an hour: the counter may have wrapped
        self.assertIsNone(out['now'])
        self.assertEqual(out['measured'], {})
        out = rig.run(T0 + 3660, 4660, pkg=36600 * J)
        self.assertEqual(out['now']['cpu'], 10.0)

    def test_a_counter_appearing_starts_a_new_baseline(self):
        rig = Rig()
        rig.run(T0, 1000, pkg=0)
        rig.zone('intel-rapl:0/intel-rapl:0:2', 'dram')  # e.g. after a kernel update
        out = rig.run(T0 + 60, 1060, pkg=600 * J)
        self.assertIsNone(out['now'])
        out = rig.run(T0 + 120, 1120, pkg=1200 * J)
        self.assertEqual(out['zones'], ['dram', 'package-0'])
        self.assertEqual(out['now']['cpu'], 10.0)

    def test_midnight_split_in_local_time(self):
        rig = Rig()
        start = utc(2026, 12, 14, 23, 55)  # GMT: 23:55 local
        rig.run(start, 1000, pkg=0)
        out = rig.run(start + 600, 1600, pkg=6000 * J)
        half = {'kwh': 0.0017, 'hours': 0.083}
        self.assertEqual(out['measured'], {'2026-12-14': half, '2026-12-15': half})

    def test_midnight_split_in_summer_time(self):
        rig = Rig()
        start = utc(2026, 7, 14, 22, 55)  # BST: 23:55 local, so the split is at 23:00 UTC
        rig.run(start, 1000, pkg=0)
        out = rig.run(start + 600, 1600, pkg=6000 * J)
        self.assertEqual(sorted(out['measured']), ['2026-07-14', '2026-07-15'])
        self.assertEqual(out['measured']['2026-07-14']['hours'], 0.083)


class Journal(unittest.TestCase):
    def test_hours_before_counting_from_the_boot_list(self):
        rig = Rig()
        rig.journal = lambda: boot_list(
            (utc(2026, 12, 1, 9), utc(2026, 12, 1, 15)),  # 6 h
            (utc(2026, 12, 13, 22), T0 + 7200),  # still running when counting started: 14 h before it
        )
        out = rig.run(T0, 1000, pkg=0)
        self.assertEqual(out['estimated'], {'2026-12-01': {'hours': 6.0}, '2026-12-13': {'hours': 2.0}, '2026-12-14': {'hours': 12.0}})
        self.assertIsNone(out['journal'])

    def test_dst_days(self):
        # Clocks go forward on 29 Mar 2026 (a 23-hour day) and back on 25 Oct 2026 (25 hours).
        spring = (utc(2026, 3, 28, 12), utc(2026, 3, 30, 12))
        autumn = (utc(2026, 10, 24, 12), utc(2026, 10, 26, 12))
        days = on_hours([spring, autumn], T0)
        self.assertAlmostEqual(days['2026-03-29'], 23)
        self.assertAlmostEqual(days['2026-10-25'], 25)
        self.assertAlmostEqual(days['2026-03-28'], 12)  # GMT on the day before: midday UTC is midday
        self.assertAlmostEqual(days['2026-10-24'], 11)  # BST: midday UTC is 13:00 local
        self.assertAlmostEqual(days['2026-10-26'], 12)

    def test_measured_hours_on_a_dst_day(self):
        rig = Rig()
        rig.run(utc(2026, 10, 24, 23, 0), 1000, pkg=0)  # local midnight, BST
        out = None
        for i in range(1, 25 * 6 + 1):  # every 10 min for 25 hours
            out = rig.run(utc(2026, 10, 24, 23, 0) + 600 * i, 1000 + 600 * i, pkg=i * 6000 * J)
        self.assertEqual(out['measured'], {'2026-10-25': {'kwh': 0.5, 'hours': 25.0}})

    def test_read_at_most_hourly_and_kept_after_a_failure(self):
        rig = Rig()
        calls = []

        def journal():
            calls.append(1)
            if len(calls) > 1:
                raise subprocess.CalledProcessError(1, ['journalctl'])
            return boot_list((utc(2026, 12, 1, 9), utc(2026, 12, 1, 15)))

        rig.journal = journal
        rig.run(T0, 1000, pkg=0)
        rig.run(T0 + 60, 1060, pkg=600 * J)
        self.assertEqual(len(calls), 1)
        out = rig.run(T0 + 3600, 1120, pkg=1200 * J)
        self.assertEqual(len(calls), 2)
        self.assertIn('journalctl', out['journal'])
        self.assertEqual(out['estimated'], {'2026-12-01': {'hours': 6.0}})  # what it found before stays
        self.assertEqual(out['now']['cpu'], 10.0)  # and counting carries on
        rig.run(T0 + 3660, 1180, pkg=1800 * J)
        self.assertEqual(len(calls), 2)  # after a failure it waits an hour too

    def test_boots_the_journal_has_since_deleted_keep_their_days(self):
        rig = Rig()
        old, newer = (utc(2026, 11, 2, 9), utc(2026, 11, 2, 21)), (utc(2026, 12, 1, 9), utc(2026, 12, 1, 15))
        rig.journal = lambda: boot_list(old, newer)
        rig.run(T0, 1000, pkg=0)
        rig.journal = lambda: boot_list(newer)  # journald rotated the older boot away
        out = rig.run(T0 + 3600, 1100, pkg=0)
        self.assertEqual(out['estimated'], {'2026-11-02': {'hours': 12.0}, '2026-12-01': {'hours': 6.0}})

    def test_failure_without_a_journal(self):
        def raises(e):
            def journal():
                raise e
            return journal

        for journal, error in ((raises(FileNotFoundError(2, 'No such file or directory', 'journalctl')), 'No such file'),
                               (raises(subprocess.TimeoutExpired('journalctl', 60)), 'timed out'),
                               (lambda: 'not json', 'Expecting value'),
                               (lambda: '{"index": 0}', 'not a list'),
                               (lambda: '[{"index": 0, "first_entry": null, "last_entry": null}, 7]', None)):  # nothing usable, but no error
            rig = Rig()
            rig.journal = journal
            out = rig.run(T0, 1000, pkg=0)
            self.assertEqual(out['estimated'], {})
            if error:
                self.assertIn(error, out['journal'])
            else:
                self.assertIsNone(out['journal'])


class Damage(unittest.TestCase):
    def test_corrupt_state_starts_over(self):
        for text in ('{"v": 1, "since": 17', '[]', '{"v": 1}', json.dumps({**energy_status.fresh(T0, None), 'days': {'2026-12-01': {'cpu': 'x', 'hours': 1}}}),
                     json.dumps({**energy_status.fresh(T0, None), 'journal': None}),
                     json.dumps({**energy_status.fresh(T0, None), 'last': {'boot': 'aaaa', 'mono': 1, 'uj': {'package-0': [1]}}}), '\xff'):
            rig = Rig()
            rig.file(rig.state, text)
            out = rig.run(T0 + 600, 1600, pkg=6000 * J)
            self.assertIn("couldn't be read", out['note'], text)
            self.assertIsNone(out['now'])
            self.assertEqual(out['since'], '2026-12-14T12:10:00Z')
            with open(rig.state + '.bad') as f:
                self.assertEqual(f.read(), text)
            out = rig.run(T0 + 660, 1660, pkg=6600 * J)  # and it counts from there
            self.assertEqual(out['now']['cpu'], 10.0)

    def test_missing_counter(self):
        rig = Rig()
        rig.run(T0, 1000, pkg=0)
        rig.run(T0 + 600, 1600, pkg=6000 * J)
        os.rename(os.path.join(rig.rapl, 'intel-rapl:0'), os.path.join(rig.rapl, 'gone'))
        with mock.patch('sys.stderr'):
            out = rig.run(T0 + 660, 1660)
        self.assertIn('intel-rapl:0', out['error'])
        self.assertIn('intel_rapl_msr', out['error'])
        self.assertIsNone(out['now'])
        self.assertEqual(out['measured']['2026-12-14']['hours'], 0.167)  # what was counted is still there

    def test_unreadable_counter(self):
        rig = Rig()
        with mock.patch('energy_status.read_raw', side_effect=PermissionError(13, 'Permission denied')), mock.patch('sys.stderr'):
            out = rig.run(T0, 1000)
        self.assertIn('root', out['error'])

    def test_keeps_about_three_years(self):
        rig = Rig()
        rig.run(T0, 1000, pkg=0)
        with mock.patch.object(energy_status, 'KEEP_DAYS', 2):
            rig.run(T0 + 600, 1600, pkg=6000 * J)
            for day in (2, 3):  # a day later, then another
                rig.run(T0 + 86400 * (day - 1), 1000 + 86400 * (day - 1), pkg=0)
                out = rig.run(T0 + 86400 * (day - 1) + 600, 1600 + 86400 * (day - 1), pkg=6000 * J)
        self.assertEqual(sorted(out['measured']), ['2026-12-15', '2026-12-16'])

    def test_output_has_only_these_fields(self):
        out = Rig().run(T0, 1000, pkg=0)
        self.assertEqual(set(out), {'generated', 'since', 'restW', 'now', 'averageW', 'measured', 'estimated', 'zones', 'note', 'journal', 'error'})


if __name__ == '__main__':
    unittest.main()
