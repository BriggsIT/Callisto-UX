"""Run: python3 -m unittest discover -s system/updates

Runs homeserver-update.sh against stand-ins for apt-get, dpkg, docker, systemctl, runuser, df, sleep and timeout, which
write each command to a log instead of doing anything. Checks what each job runs, in which order, and what it refuses.
"""
import os
import re
import shutil
import signal
import time
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, 'homeserver-update.sh')
with open(SCRIPT) as f:
    REPO = re.search(r'^REPO=\$ROOT/(\S+)$', f.read(), re.M)[1]   # home/<user>/homeserver

# One stand-in for every command, by the name it's called as. S_* variables pick each test's situation.
STUB = r'''#!/bin/bash
name=$(basename "$0")
[[ -z ${S_ENV:-} || $name != apt-get || $* != *' upgrade' ]] || echo "env DEBIAN_FRONTEND=$DEBIAN_FRONTEND NEEDRESTART_MODE=$NEEDRESTART_MODE UCF_FORCE_CONFFOLD=$UCF_FORCE_CONFFOLD" >> "$S_LOG"
if [[ $name == docker && $1 == compose ]]; then echo "docker[$(basename "$PWD")] $*" >> "$S_LOG"; else echo "$name $*" >> "$S_LOG"; fi
case $name in
  dpkg)
    n=$(cat "$S_DIR/dpkg-fails" 2>/dev/null || echo 0)
    if ((n > 0)); then echo $((n - 1)) > "$S_DIR/dpkg-fails"; exit 2; fi ;;   # locked: dpkg never waits
  runuser) while [[ $1 != -- ]]; do shift; done; shift; exec "$@" ;;
  timeout) shift; exec "$@" ;;
  df) [[ -z ${S_DF_FAILS:-} ]] || exit 1; echo 'Filesystem 1048576-blocks Used Available Capacity Mounted on'; echo "/dev/x 1 1 ${S_FREE_MB:-50000} 1% $2" ;;
  systemctl)
    case "$*" in
      'is-active --quiet restic-backup.timer') exit "${S_TIMER_INACTIVE:-0}" ;;
      'show -P ActiveState restic-backup.service') echo "${S_BACKUP:-inactive}" ;;
      'start restic-backup.service') exit "${S_BACKUP_FAILS:-0}" ;;
    esac ;;
  apt-get)
    case "$*" in
      '-s '*) echo 'NOTE: This is only a simulation!'; echo 'Inst docker-ce [5:29.4.3-1] (5:29.5.0-1 Docker CE:resolute [amd64])' ;;
      *' update')
        n=$(cat "$S_DIR/update-fails" 2>/dev/null || echo 0)
        if ((n > 0)); then echo $((n - 1)) > "$S_DIR/update-fails"; exit 100; fi ;;
      *' upgrade')
        echo "spool at upgrade: $(ls -A "$HOMESERVER_UPDATE_TEST_ROOT/run/homeserver-update")" >> "$S_LOG"
        [[ -z ${S_UPGRADE_SLEEP:-} ]] || /bin/sleep "$S_UPGRADE_SLEEP"; exit "${S_UPGRADE_RC:-0}" ;;
    esac ;;
  docker)
    case "$*" in
      'ps --format {{.Names}}')
        n=$(cat "$S_DIR/ps-calls" 2>/dev/null || echo 0); echo $((n + 1)) > "$S_DIR/ps-calls"
        if ((n > 0)) && [[ -n ${S_PS_AFTER+x} ]]; then printf '%s\n' $S_PS_AFTER; else printf '%s\n' jellyfin caddy authelia; fi ;;
      'compose ps -q')
        [[ $(basename "$PWD") != "${S_NOT_RUNNING:-none}" ]] || exit "${S_PS_RC:-0}"   # nothing running there (1: compose can't run)
        case $(basename "$PWD") in dashboard) printf '%s\n' dashboard keys ;; *) basename "$PWD" ;; esac ;;
      'compose run'*validate*) [[ $(basename "$PWD") != "${S_BAD_CONFIG:-none}" ]] || exit 1 ;;
      'container inspect --format {{.Config.Image}} '*) echo "img/${*: -1}:tag" ;;
      'container inspect --format {{.Name}} '*) echo "/${*: -1}" ;;
      'container inspect --format {{.Image}} '*) echo 'sha256:old' ;;
      'image inspect --format {{.Id}} '*) [[ -z ${S_INSPECT_FAILS:-} ]] || exit 1; if [[ -n ${S_JELLYFIN_NEW:-} ]]; then echo 'sha256:new'; else echo 'sha256:old'; fi ;;
      'image inspect --format {{range .RepoDigests}}'*) echo 'img@sha256:local' ;;
      'buildx imagetools inspect img/keys:tag') exit 1 ;;   # Docker Hub didn't answer
      'buildx imagetools inspect img/whoami:tag') printf 'Name: x\nMediaType: y\nDigest:    sha256:remote\n' ;;
      'buildx imagetools inspect '*) printf 'Name: x\nMediaType: y\nDigest:    sha256:local\n' ;;
    esac ;;
esac
exit 0
'''
COMMANDS = ('apt-get', 'dpkg', 'docker', 'systemctl', 'runuser', 'df', 'sleep', 'timeout')
UPGRADE = ('apt-get -q -o DPkg::Lock::Timeout=600 -y -o Dpkg::Options::=--force-confdef '
           '-o Dpkg::Options::=--force-confold --no-remove --with-new-pkgs upgrade')  # removes nothing, or stops


class Runner(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)
        self.spool = os.path.join(self.root, 'run/homeserver-update')
        self.state = os.path.join(self.root, 'var/lib/homeserver-update')
        for d in ('run/homeserver-update', 'var/lib/homeserver-update', 'bin'):
            os.makedirs(os.path.join(self.root, d))
        for d in ('whoami', 'jellyfin', 'dashboard', 'proxy', 'authelia'):
            os.makedirs(os.path.join(self.root, REPO, d))
        stub = os.path.join(self.root, 'bin/stub')
        with open(stub, 'w') as f:
            f.write(STUB)
        os.chmod(stub, 0o755)
        for name in COMMANDS:
            os.symlink(stub, os.path.join(self.root, 'bin', name))
        self.log = os.path.join(self.root, 'log')
        open(self.log, 'w').close()

    def request(self, *names):
        for name in names:
            open(os.path.join(self.spool, name), 'w').close()

    def run_job(self, **situation):
        env = {'PATH': f"{self.root}/bin:/usr/bin:/bin", 'HOMESERVER_UPDATE_TEST_ROOT': self.root,
               'S_LOG': self.log, 'S_DIR': self.root, **situation}
        p = subprocess.run(['bash', SCRIPT], env=env, capture_output=True, text=True, timeout=60)
        with open(self.log) as f:
            self.calls = f.read().splitlines()
        self.steps = [line[3:] for line in p.stdout.splitlines() if line.startswith('== ') and not line.startswith('== job')]
        return p.returncode

    def last(self, job):
        with open(os.path.join(self.state, f'{job}.last')) as f:
            code, started, step = f.read().rstrip('\n').split(' ', 2)
        self.assertTrue(started.isdigit())
        return int(code), step

    def index(self, prefix):
        """Where the first command starting with prefix is in the log (fails if it never ran)."""
        for i, call in enumerate(self.calls):
            if call.startswith(prefix):
                return i
        self.fail(f'never ran: {prefix}\n' + '\n'.join(self.calls))

    def assertNever(self, pattern):
        bad = [c for c in self.calls if re.search(pattern, c)]
        self.assertEqual(bad, [], pattern)

    def assertInOrder(self, *prefixes):
        at = [self.index(p) for p in prefixes]
        self.assertEqual(at, sorted(at), '\n'.join(self.calls))

    def test_no_request_is_the_morning_check(self):
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.steps, ['backup', 'space', 'apt-update', 'listing'])
        self.assertInOrder('systemctl stop restic-backup.timer', 'df -Pm /', 'apt-get -q -o DPkg::Lock::Timeout=600 update',
                           'apt-get -s -o Debug::NoLocking=1 --with-new-pkgs upgrade')
        self.assertNever(r' pull| up -d|-y |reboot|dpkg|docker exec|validate')  # a check installs and restarts nothing
        self.assertIn('timeout 60 docker buildx imagetools inspect img/whoami:tag', self.calls)  # a stalled registry can't hold the job
        self.assertEqual(self.last('check'), (0, 'listing'))
        self.assertFalse(os.path.exists(os.path.join(self.state, 'step')))
        self.assertTrue(os.path.exists(os.path.join(self.state, 'held')))  # the unit's ExecStopPost starts the timer again
        with open(os.path.join(self.state, 'pending')) as f:
            self.assertIn('Inst docker-ce', f.read())
        with open(os.path.join(self.state, 'apps')) as f:
            self.assertEqual(f.read().splitlines(), ['whoami\timg/whoami:tag\t1', 'jellyfin\timg/jellyfin:tag\t0',
                                                     'dashboard\timg/dashboard:tag\t0', 'keys\timg/keys:tag\t?'])

    def test_system(self):
        self.request('system')
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.steps, ['backup', 'space', 'configs', 'zomboid', 'apt', 'apps-back', 'listing'])
        self.assertInOrder('systemctl stop restic-backup.timer', 'systemctl show -P ActiveState restic-backup.service',
                           'df -Pm /boot', 'docker[proxy] compose run -T --rm --no-deps caddy caddy validate',
                           'docker[authelia] compose run -T --rm --no-deps authelia authelia config validate',
                           'docker[dashboard] compose run -T --rm --no-deps dashboard caddy validate',
                           'docker exec zomboid python3 /app/supervisor.py save', 'docker ps', 'dpkg --configure -a',
                           'apt-get -q -o DPkg::Lock::Timeout=600 update', UPGRADE, 'apt-get -s')
        self.assertIn(UPGRADE, self.calls)
        self.assertIn('spool at upgrade: ', self.calls)  # requests are deleted before the job, so a new one runs after it
        self.assertNever(r'full-upgrade|dist-upgrade|autoremove| remove|purge| pull| up -d|reboot|tailscale')
        self.assertEqual(self.last('system'), (0, 'listing'))
        self.assertEqual(os.listdir(self.spool), [])

    def test_apps_backs_up_before_a_new_jellyfin(self):
        self.request('apps')
        self.assertEqual(self.run_job(S_JELLYFIN_NEW='1'), 0)
        self.assertEqual(self.steps, ['backup', 'space', 'pull whoami', 'restart whoami', 'pull jellyfin', 'jellyfin-backup',
                                      'restart jellyfin', 'pull dashboard', 'dashboard-config', 'restart dashboard', 'listing'])
        self.assertInOrder('docker[whoami] compose pull --quiet --ignore-buildable', 'docker[whoami] compose images',
                           'docker[whoami] compose up -d', 'docker[jellyfin] compose pull', 'systemctl start restic-backup.service',
                           'docker[jellyfin] compose up -d', 'docker[dashboard] compose pull',
                           'docker[dashboard] compose run -T --rm --no-deps dashboard caddy validate', 'docker[dashboard] compose up -d')
        self.assertNever(r'^apt-get -q|^dpkg|docker exec|docker\[(proxy|authelia)\]')

    def test_apps_without_a_new_jellyfin_needs_no_backup(self):
        self.request('apps')
        self.assertEqual(self.run_job(), 0)
        self.assertNotIn('jellyfin-backup', self.steps)
        self.assertNotIn('systemctl start restic-backup.service', self.calls)

    def test_apps_skips_a_folder_with_nothing_running(self):
        for rc in ('0', '1'):   # 1: compose itself fails there, as in jellyfin/ without its .env
            with self.subTest(rc=rc):
                self.request('apps')
                self.assertEqual(self.run_job(S_NOT_RUNNING='jellyfin', S_PS_RC=rc, S_JELLYFIN_NEW='1'), 0)
                self.assertEqual(self.steps, ['backup', 'space', 'pull whoami', 'restart whoami', 'pull dashboard',
                                              'dashboard-config', 'restart dashboard', 'listing'])
                self.assertNever(r'docker\[jellyfin\] compose (pull|images|up)|start restic-backup.service')
                self.assertIn('docker[dashboard] compose up -d', self.calls)
                with open(os.path.join(self.state, 'apps')) as f:
                    self.assertNotIn('jellyfin', f.read())   # the listing leaves it out too
                open(self.log, 'w').close()

    def test_apps_stops_when_a_safety_check_fails(self):
        # The backup before a new Jellyfin, and the dashboard's config with its new build: nothing restarts after a failure.
        self.request('apps')
        self.assertNotEqual(self.run_job(S_JELLYFIN_NEW='1', S_BACKUP_FAILS='1'), 0)
        self.assertEqual(self.last('apps')[1], 'jellyfin-backup')
        self.assertNever(r'docker\[jellyfin\] compose up|docker\[dashboard\]')
        open(self.log, 'w').close()
        self.request('apps')
        self.assertNotEqual(self.run_job(S_BAD_CONFIG='dashboard'), 0)
        self.assertEqual(self.last('apps')[1], 'dashboard-config')
        self.assertNever(r'docker\[dashboard\] compose up')

    def test_all_is_system_then_apps_and_stops_at_the_first_failure(self):
        self.request('all')
        self.assertEqual(self.run_job(), 0)
        self.assertInOrder(UPGRADE, 'docker[whoami] compose pull', 'docker[dashboard] compose up -d', 'apt-get -s')
        self.assertEqual(self.steps.count('backup'), 1)
        open(self.log, 'w').close()
        self.request('all')
        self.assertEqual(self.run_job(S_UPGRADE_RC='100'), 100)
        self.assertEqual(self.last('all'), (100, 'apt'))
        self.assertNever(r' pull| up -d')  # the apps are left alone

    def test_refuses_during_a_backup(self):
        for state in ('activating', 'active', 'deactivating'):
            with self.subTest(state=state):
                self.request('system')
                self.assertEqual(self.run_job(S_BACKUP=state), 75)
                self.assertEqual(self.last('system'), (75, 'backup'))
                self.assertNever(r'apt-get|dpkg|docker')

    def test_leaves_a_timer_that_was_off(self):
        self.request('check')
        self.assertEqual(self.run_job(S_TIMER_INACTIVE='3'), 0)
        self.assertNotIn('systemctl stop restic-backup.timer', self.calls)
        self.assertFalse(os.path.exists(os.path.join(self.state, 'held')))

    def test_refuses_without_free_space(self):
        self.request('system')
        self.assertEqual(self.run_job(S_FREE_MB='200'), 65)
        self.assertEqual(self.last('system'), (65, 'space'))
        self.assertNever(r'apt-get|dpkg|docker')

    def test_refuses_when_df_cant_tell(self):
        self.request('system')
        self.assertEqual(self.run_job(S_DF_FAILS='1'), 65)
        self.assertEqual(self.last('system'), (65, 'space'))
        self.assertNever(r'apt-get|dpkg|docker')

    def test_bad_config_changes_nothing(self):
        for bad in ('proxy', 'authelia', 'dashboard'):
            with self.subTest(bad=bad):
                self.request('all')
                self.assertNotEqual(self.run_job(S_BAD_CONFIG=bad), 0)
                self.assertEqual(self.last('all')[1], 'configs')
                self.assertNever(r'apt-get|dpkg|docker exec| pull| up -d')
                open(self.log, 'w').close()

    def test_apt_update_is_retried(self):
        with open(os.path.join(self.root, 'update-fails'), 'w') as f:
            f.write('2')
        self.request('check')
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.calls.count('apt-get -q -o DPkg::Lock::Timeout=600 update'), 3)
        self.assertEqual(self.calls.count('sleep 30'), 2)

    def test_dpkg_waits_for_apts_daily_jobs(self):
        with open(os.path.join(self.root, 'dpkg-fails'), 'w') as f:
            f.write('2')
        self.request('system')
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.calls.count('dpkg --configure -a'), 3)
        self.assertIn(UPGRADE, self.calls)

    def test_apps_that_dont_come_back_fail_the_job(self):
        self.request('system')
        self.assertEqual(self.run_job(S_PS_AFTER='caddy authelia'), 69)  # jellyfin was running before
        self.assertEqual(self.last('system'), (69, 'apps-back'))
        self.assertEqual(self.calls.count('sleep 5'), 36)  # 3 minutes
        self.assertNever(r'apt-get -s')
        open(self.log, 'w').close()
        self.request('system')
        self.assertEqual(self.run_job(S_PS_AFTER='authelia caddy jellyfin zomboid'), 0)

    def test_reboot_only_when_ubuntu_asks(self):
        self.request('reboot')
        self.assertEqual(self.run_job(), 64)
        self.assertEqual(self.last('reboot'), (64, 'reboot-needed'))
        self.assertNever(r'reboot$|docker|apt-get')
        open(self.log, 'w').close()
        open(os.path.join(self.root, 'run/reboot-required'), 'w').close()
        self.request('reboot')
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.steps, ['reboot-needed', 'backup', 'space', 'configs', 'zomboid', 'restarting'])
        self.assertInOrder('systemctl stop restic-backup.timer', 'docker[proxy] compose run', 'dpkg --configure -a', 'docker exec zomboid',
                           'systemctl reboot')  # waits for any apt run, then saves the game just before
        self.assertEqual(self.last('reboot'), (0, 'restarting'))
        self.assertFalse(os.path.exists(os.path.join(self.state, 'step')))  # a leftover step always means "interrupted"
        self.assertNever(r'apt-get')

    def test_a_stopped_run_records_143_after_the_command_running(self):
        self.request('system')
        env = {'PATH': f"{self.root}/bin:/usr/bin:/bin", 'HOMESERVER_UPDATE_TEST_ROOT': self.root,
               'S_LOG': self.log, 'S_DIR': self.root, 'S_UPGRADE_SLEEP': '2'}
        p = subprocess.Popen(['bash', SCRIPT], env=env, stdout=subprocess.DEVNULL)
        for _ in range(200):
            with open(self.log) as f:
                if UPGRADE in f.read():
                    break
            time.sleep(0.02)
        p.send_signal(signal.SIGTERM)  # as systemctl kill --kill-whom=main, or the time limit (KillMode=process)
        self.assertEqual(p.wait(timeout=30), 143)
        self.assertEqual(self.last('system'), (143, 'apt'))
        self.assertFalse(os.path.exists(os.path.join(self.state, 'step')))

    def test_apt_runs_without_prompts_keeping_edited_configs(self):
        self.request('system')
        self.assertEqual(self.run_job(S_ENV='1'), 0)
        self.assertIn('env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a UCF_FORCE_CONFFOLD=1', self.calls)

    def test_jellyfin_is_backed_up_when_docker_cant_tell(self):
        self.request('apps')
        self.assertEqual(self.run_job(S_INSPECT_FAILS='1'), 0)
        self.assertIn('jellyfin-backup', self.steps)

    def test_junk_runs_nothing_and_is_deleted(self):
        outside = os.path.join(self.root, 'outside')
        open(outside, 'w').close()
        os.symlink(outside, os.path.join(self.spool, 'system'))  # never followed, never counts
        os.makedirs(os.path.join(self.spool, 'apps', 'inside'))  # a folder named after a job isn't a request
        os.mkfifo(os.path.join(self.spool, 'check'))  # nor is a pipe (and it's never opened)
        self.request('everything', '.hidden', 'system.tmp', 'SYSTEM', 'reboot\n')
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.calls, [])
        self.assertEqual(os.listdir(self.spool), [])
        self.assertTrue(os.path.exists(outside))
        self.assertEqual(os.listdir(self.state), [])

    def test_only_names_count_never_contents(self):
        with open(os.path.join(self.spool, 'check'), 'w') as f:
            f.write('system\n$(touch pwned)\n')
        os.chmod(os.path.join(self.spool, 'check'), 0)
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.last('check'), (0, 'listing'))
        self.assertNotIn(UPGRADE, self.calls)
        self.assertFalse(os.path.exists(os.path.join(self.root, 'pwned')))

    def test_one_job_per_run_and_every_request_deleted(self):
        self.request('check', 'apps', 'reboot', 'junk')
        self.assertEqual(self.run_job(), 0)
        self.assertTrue(os.path.exists(os.path.join(self.state, 'apps.last')))
        self.assertFalse(os.path.exists(os.path.join(self.state, 'check.last')))
        self.assertEqual(os.listdir(self.spool), [])


class Units(unittest.TestCase):
    def read(self, name):
        with open(os.path.join(HERE, name)) as f:
            return f.read()

    def test_service(self):
        unit = self.read('homeserver-update.service')
        for line in ('Type=oneshot', 'ExecStart=/usr/local/sbin/homeserver-update', 'RefuseManualStop=yes', 'KillMode=process',
                     'StateDirectory=homeserver-update', 'TimeoutStartSec=90min', 'TimeoutStopSec=15min'):
            self.assertIn(f'\n{line}\n', unit)
        self.assertIn('\nAfter=network-online.target docker.service\n', unit)  # Docker is up when a job starts; never Requires= (below)
        self.assertNotRegex(unit, r'(?m)^(Requires|BindsTo|PartOf|Requisite)=')  # apt restarts Docker and Tailscale

    def test_stop_post_starts_the_backup_timer_again(self):
        line = re.search(r'(?m)^ExecStopPost=-/bin/sh -c (.*)$', self.read('homeserver-update.service')).group(1)
        with tempfile.TemporaryDirectory() as d:
            log = os.path.join(d, 'log')
            with open(os.path.join(d, 'systemctl'), 'w') as f:
                f.write(f'#!/bin/sh\necho "$*" >> {log}\n')
            os.chmod(os.path.join(d, 'systemctl'), 0o755)
            cmd = line.strip("'").replace('/var/lib/homeserver-update', d)
            env = {'PATH': f'{d}:/usr/bin:/bin'}
            subprocess.run(['sh', '-c', cmd], env=env, check=True)
            self.assertFalse(os.path.exists(log))  # not held: left alone
            open(os.path.join(d, 'held'), 'w').close()
            subprocess.run(['sh', '-c', cmd], env=env, check=True)
            with open(log) as f:
                self.assertEqual(f.read(), 'start restic-backup.timer\n')
            self.assertFalse(os.path.exists(os.path.join(d, 'held')))

    def test_path_timer_and_fstab(self):
        path = self.read('homeserver-update.path')
        self.assertIn('\nDirectoryNotEmpty=/run/homeserver-update\n', path)
        self.assertIn('\nRequiresMountsFor=/run/homeserver-update\n', path)
        timer = self.read('homeserver-update.timer')
        self.assertIn('\nOnCalendar=*-*-* 07:45:00\n', timer)
        self.assertIn('\nPersistent=true\n', timer)  # a morning missed while the server was off runs at boot
        line = [x for x in self.read('fstab.line').splitlines() if not x.startswith('#')]
        self.assertEqual(len(line), 1)
        fs, where, kind, options, *_ = line[0].split()
        self.assertEqual((fs, where, kind), ('tmpfs', '/run/homeserver-update', 'tmpfs'))
        self.assertEqual(set(options.split(',')), {'size=64k', 'nr_inodes=16', 'mode=0700', 'uid=2001', 'gid=2001', 'nosuid',
                                                    'nodev', 'noexec', 'nofail', 'x-systemd.before=docker.service'})


if __name__ == '__main__':
    unittest.main()
