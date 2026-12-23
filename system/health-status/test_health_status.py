"""Run: python3 -m unittest discover -s system/health-status"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import health_status
from health_status import PS_FORMAT, backup, cert, containers, cpu_temp, media, media_expected, pending_updates, updates

PS = '\n'.join([
    'vaultwarden\trunning\tUp 2 hours (healthy)\tvaultwarden/server:1.37.5',
    'authelia\tpaused\tUp 3 hours (Paused)\tauthelia/authelia:4.39.28',
    'stremio-server\texited\tExited (137) 5 minutes ago\tstremio/server:v4.23.0',
    'keys\trunning\tUp 12 seconds (health: starting)\tpython:3.14-alpine',
    'caddy\trunning\tUp 2 days\thomeserver/caddy-cloudflare',
    'glances\trunning\tUp 1 hour (unhealthy)\t0123456789ab',
    '',
])


class Containers(unittest.TestCase):
    def test_template_never_asks_for_secrets(self):
        for field in ('Command', 'Label', 'Mounts', 'Env'):
            self.assertNotIn(field, PS_FORMAT)
        self.assertEqual(PS_FORMAT.split('\t'), ['{{.Names}}', '{{.State}}', '{{.Status}}', '{{.Image}}'])  # what containers() reads

    def test_health_from_status_text(self):
        by_name = {c['name']: c for c in containers(PS)}
        self.assertEqual(by_name['vaultwarden']['health'], 'healthy')
        self.assertEqual(by_name['keys']['health'], 'starting')
        self.assertEqual(by_name['glances']['health'], 'unhealthy')
        self.assertEqual(by_name['caddy']['health'], '')
        self.assertEqual(by_name['authelia'], {'name': 'authelia', 'state': 'paused', 'health': '', 'status': 'Up 3 hours (Paused)',
                                               'image': 'authelia/authelia:4.39.28'})
        self.assertEqual(by_name['glances']['image'], '0123456789ab')  # an ID once the tag has moved on
        self.assertEqual(by_name['stremio-server']['state'], 'exited')

    def test_sorted_and_skips_odd_lines(self):
        self.assertEqual([c['name'] for c in containers(PS + 'junk\n')],
                         ['authelia', 'caddy', 'glances', 'keys', 'stremio-server', 'vaultwarden'])


class Backup(unittest.TestCase):
    def test_from_backup_sh_files(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, 'last-run'), 'w') as f:
                f.write('1\n')
            open(os.path.join(d, 'last-success'), 'w').close()
            os.utime(os.path.join(d, 'last-run'), (1796700000, 1796700000))
            os.utime(os.path.join(d, 'last-success'), (1796613600, 1796613600))
            self.assertEqual(backup(d, '@1796787000\n'), {
                'lastRun': '2026-12-08T03:20:00Z',
                'exitCode': 1,
                'lastSuccess': '2026-12-07T03:20:00Z',
                'next': '2026-12-09T03:30:00Z',
            })

    def test_never_run_and_timer_not_scheduled(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(backup(d, '\n'), {'lastRun': None, 'exitCode': None, 'lastSuccess': None, 'next': None})
            self.assertIsNone(backup(d, 'n/a')['next'])


class Updates(unittest.TestCase):
    def test_counts_from_update_notifier(self):
        text = ('\nExpanded Security Maintenance for Applications is not enabled.\n\n'
                '12 updates can be applied immediately.\n3 of these updates are standard security updates.\n')
        self.assertEqual(pending_updates(text), 12)
        self.assertEqual(pending_updates('1 update can be applied immediately.'), 1)
        self.assertEqual(pending_updates('0 updates can be applied immediately.'), 0)
        self.assertIsNone(pending_updates(''))


class UpdateJobs(unittest.TestCase):
    def state(self, files):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        for name, text in files.items():
            with open(os.path.join(d, name), 'w') as f:
                f.write(text)
        return d

    def test_pending_apps_and_results(self):
        d = self.state({
            'pending': ('NOTE: This is only a simulation!\n'
                        'Inst docker-ce [5:29.4.3-1~ubuntu.26.04~resolute] (5:29.5.0-1~ubuntu.26.04~resolute Docker CE:resolute [amd64])\n'
                        'Inst linux-image-7.0.0-17-generic (7.0.0-17.17 Ubuntu:26.04/resolute-updates [amd64])\n'
                        'Conf docker-ce (5:29.5.0-1~ubuntu.26.04~resolute Docker CE:resolute [amd64])\n'),
            'apps': 'jellyfin\tjellyfin/jellyfin:12.4\t1\nwhoami\ttraefik/whoami\t0\nkeys\tpython:3.14-alpine\t?\njunk line\n',
            'system.last': '100 1796699580 apt\n',
            'check.last': '0 1796699000 listing\n',
            'apps.last': 'garbage\n',
            'all.last': '1 x configs\n',
        })
        os.utime(os.path.join(d, 'system.last'), (1796700000, 1796700000))
        u = updates(d, 'inactive\n', '/nonexistent')
        self.assertEqual(u['packages'], [
            {'name': 'docker-ce', 'from': '5:29.4.3-1~ubuntu.26.04~resolute', 'to': '5:29.5.0-1~ubuntu.26.04~resolute'},
            {'name': 'linux-image-7.0.0-17-generic', 'from': None, 'to': '7.0.0-17.17'},
        ])
        self.assertEqual(u['apps'], [{'name': 'jellyfin', 'image': 'jellyfin/jellyfin:12.4', 'newer': True},
                                     {'name': 'whoami', 'image': 'traefik/whoami', 'newer': False},
                                     {'name': 'keys', 'image': 'python:3.14-alpine', 'newer': None}])  # Docker Hub didn't answer
        self.assertEqual(u['last']['system'], {'at': '2026-12-08T03:20:00Z', 'started': '2026-12-08T03:13:00Z', 'exitCode': 100, 'step': 'apt'})
        self.assertEqual(u['last']['check']['step'], 'listing')
        self.assertEqual((u['last']['apps'], u['last']['all'], u['last']['reboot']), (None, None, None))
        self.assertEqual((u['running'], u['interrupted'], u['job'], u['step'], u['stepSince']), (False, False, None, None, None))
        self.assertIsNotNone(u['checked'])
        self.assertFalse(u['tailscaleApt'])

    def test_running(self):
        u = updates(self.state({'step': 'all pull jellyfin\n'}), 'activating\n', __file__)
        self.assertEqual((u['running'], u['interrupted'], u['job'], u['step']), (True, False, 'all', 'pull jellyfin'))
        self.assertIsNotNone(u['stepSince'])
        self.assertTrue(u['tailscaleApt'])

    def test_finished_but_unit_still_stopping(self):
        u = updates(self.state({'system.last': '0 1796700000 listing\n'}), 'deactivating\n')
        self.assertEqual((u['running'], u['interrupted'], u['job']), (False, False, None))
        self.assertEqual(u['last']['system']['exitCode'], 0)

    def test_interrupted(self):
        # A step file left by a run that's over: killed by its time limit, or a power cut.
        for active in ('inactive\n', 'failed\n', ''):
            u = updates(self.state({'step': 'system apt\n'}), active)
            self.assertEqual((u['running'], u['interrupted'], u['job'], u['step']), (False, True, 'system', 'apt'))

    def test_never_installed(self):
        u = updates('/nonexistent', '')
        self.assertEqual((u['running'], u['interrupted'], u['packages'], u['apps'], u['checked']), (False, False, [], [], None))
        self.assertEqual(u['last'], {'all': None, 'system': None, 'apps': None, 'reboot': None, 'check': None})


class Main(unittest.TestCase):
    def test_docker_not_answering_is_null_not_a_crash(self):
        for error in (subprocess.CalledProcessError(1, 'docker'), FileNotFoundError('docker'), subprocess.TimeoutExpired('docker', 20)):
            def run(*cmd):
                if cmd[0] == 'docker':
                    raise error
                return '\n'  # systemctl
            with self.subTest(error=type(error).__name__), tempfile.TemporaryDirectory() as d:
                out = os.path.join(d, 'health.json')
                with mock.patch.object(health_status, 'run', run), mock.patch.object(sys, 'argv', ['health-status', out]), \
                        mock.patch.object(health_status, 'CERTS', []):
                    health_status.main()
                with open(out) as f:
                    h = json.load(f)
                self.assertIsNone(h['containers'])
                self.assertEqual(h['updates']['running'], False)
                self.assertIn('rebootFor', h['system'])


class Temperature(unittest.TestCase):
    def sysfs(self, files):
        d = tempfile.mkdtemp()
        for path, text in files.items():
            os.makedirs(os.path.dirname(os.path.join(d, path)), exist_ok=True)
            with open(os.path.join(d, path), 'w') as f:
                f.write(text)
        return d

    def test_package_zone(self):
        d = self.sysfs({'thermal/thermal_zone0/type': 'acpitz\n', 'thermal/thermal_zone0/temp': '27800\n',
                        'thermal/thermal_zone1/type': 'x86_pkg_temp\n', 'thermal/thermal_zone1/temp': '45500\n'})
        self.assertEqual(cpu_temp(d), 46)

    def test_coretemp_fallback(self):
        d = self.sysfs({'hwmon/hwmon0/name': 'nvme\n', 'hwmon/hwmon0/temp1_input': '38850\n',
                        'hwmon/hwmon1/name': 'coretemp\n', 'hwmon/hwmon1/temp1_input': '51000\n'})
        self.assertEqual(cpu_temp(d), 51)

    def test_none(self):
        self.assertIsNone(cpu_temp(self.sysfs({'thermal/thermal_zone0/type': 'acpitz\n'})))


class Media(unittest.TestCase):
    def test_expected_only_with_its_fstab_line(self):
        with tempfile.TemporaryDirectory() as d:
            fstab = os.path.join(d, 'fstab')
            with open(fstab, 'w') as f:
                f.write('UUID=x / ext4 defaults 0 1\n')
            self.assertFalse(media_expected(os.path.join(d, 'media'), fstab))   # no media drive set up: left out
            with open(fstab, 'a') as f:
                f.write(f'LABEL=media-hdd {d}/media ext4 nofail 0 2\n')
            self.assertTrue(media_expected(os.path.join(d, 'media'), fstab))    # set up but not mounted: still a problem
        self.assertTrue(media_expected('/', '/nonexistent'))                    # mounted

    def test_not_mounted_is_none(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(media(d))  # a plain folder, like /mnt/media with nothing mounted

    def test_mounted(self):
        out = media('/')  # always a mount point
        self.assertEqual(set(out), {'used', 'total', 'free', 'percent'})
        self.assertLessEqual(out['free'], out['total'])


class Cert(unittest.TestCase):
    def test_no_answer_is_an_error_not_a_crash(self):
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]  # nothing listens here once closed
        out = cert('example.com', 'example.com', port)
        self.assertEqual(out['expires'], None)
        self.assertEqual(out['error'], 'Connection refused')


if __name__ == '__main__':
    unittest.main()
