"""Run: python3 -m unittest discover -s zomboid

The supervisor's pure logic, its API's checks, and its start/stop/restart handling against
fake_game.py, a small script standing in for the game (and a fake SteamCMD that "installs" it).
"""
import http.client
import json
import os
import socket
import sys
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

import fake_game
import supervisor as zs

HERE = Path(__file__).resolve().parent
ORIGIN = zs.ORIGIN

STEAMCMD = """#!{python}
import os, sys
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, 'steam-runs'), 'a') as f:
    f.write('x')
if os.path.exists(os.path.join(here, 'steamfail')):
    print('fake steamcmd: no connection')
    sys.exit(8)
game = sys.argv[sys.argv.index('+force_install_dir') + 1]
assert sys.argv[sys.argv.index('+app_update') + 1] == '380870' and '+login' in sys.argv
os.makedirs(os.path.join(game, 'steamapps'), exist_ok=True)
with open(os.path.join(game, 'steamapps', 'appmanifest_380870.acf'), 'w') as f:
    f.write('"AppState"\\n{{\\n\\t"appid"\\t\\t"380870"\\n\\t"buildid"\\t\\t"4242"\\n}}\\n')
with open(os.path.join(game, 'start-server.sh'), 'w') as f:
    f.write('#!/bin/sh\\nexec {python} {fake} "$@"\\n')
os.chmod(os.path.join(game, 'start-server.sh'), 0o755)
print("Success! App '380870' fully installed.")
"""


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def wait_for(check, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if check():
            return True
        time.sleep(0.05)
    raise AssertionError('timed out')


class TempData(unittest.TestCase):
    """A fresh data folder, as /data in the container."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        zs.configure(self.tmp.name)
        zs.print = lambda *args, **kwargs: None   # the console also goes to docker logs: not here

    def tearDown(self):
        del zs.print
        self.tmp.cleanup()


# ---- servertest.ini

class Ini(unittest.TestCase):
    TEXT = fake_game.INI.replace('Password=\n', 'Password=letmein\n').replace('RCONPassword=\n', 'RCONPassword=rconsecret\n') \
        .replace('DiscordToken=\n', 'DiscordToken=tok123\n')

    def test_round_trip_keeps_comments_and_order(self):
        out = zs.ini_set(self.TEXT, {'PVP': 'false', 'MaxPlayers': '8', 'NewOne': 'x'})
        before, after = self.TEXT.splitlines(), out.splitlines()
        self.assertEqual(after[:len(before)], [line.replace('PVP=true', 'PVP=false').replace('MaxPlayers=32', 'MaxPlayers=8') for line in before])
        self.assertEqual(after[len(before):], ['NewOne=x'])
        self.assertEqual(zs.ini_set(self.TEXT, {}), self.TEXT)

    def test_entries_carry_their_comments(self):
        entries = {k: (v, h) for k, v, h in zs.ini_entries(self.TEXT)}
        self.assertEqual(entries['PVP'], ('true', 'Players can hurt and kill other players'))
        self.assertEqual(entries['Map'][0], 'Muldraugh, KY')

    def test_view_hides_secrets_and_mod_lists(self):
        view = zs.settings_view(self.TEXT)
        keys = {s['key'] for s in view['settings']}
        for hidden in ('Password', 'RCONPassword', 'DiscordToken', 'Mods', 'WorkshopItems'):
            self.assertNotIn(hidden, keys)
        text = json.dumps(view)
        for secret in ('letmein', 'rconsecret', 'tok123'):
            self.assertNotIn(secret, text)
        self.assertTrue(view['passwordSet'])
        locked = {s['key'] for s in view['settings'] if s['locked']}
        self.assertEqual(locked, {'DefaultPort', 'UDPPort', 'RCONPort', 'UPnP', 'ResetID'})
        types = {s['key']: s['type'] for s in view['settings']}
        self.assertEqual((types['PVP'], types['MaxPlayers'], types['MinutesPerPage'], types['PublicName']), ('bool', 'int', 'float', 'text'))

    def test_locked_hidden_and_unknown_keys_refused(self):
        for key in ('DefaultPort', 'UDPPort', 'RCONPort', 'RCONPassword', 'Password', 'DiscordToken', 'Mods', 'UPnP', 'NoSuchKey'):
            with self.assertRaises(ValueError, msg=key):
                zs.settings_changes(self.TEXT, {key: '1'})

    def test_values_typed_like_the_current_one(self):
        ok = {'PVP': 'false', 'MaxPlayers': '8', 'MinutesPerPage': '2', 'PublicName': "Your Name's server = best # 1"}
        self.assertEqual(zs.settings_changes(self.TEXT, ok), ok)
        self.assertEqual(zs.settings_changes(self.TEXT, {'MinutesPerPage': '2.5'}), {'MinutesPerPage': '2.5'})
        for key, value in (('PVP', 'yes'), ('PVP', True), ('MaxPlayers', '8.5'), ('MaxPlayers', '1e3'), ('MinutesPerPage', 'x'),
                           ('PublicName', 'a\nb'), ('PublicName', 'a\tb'), ('PublicName', 'x' * 2001), ('PublicName', 5)):
            with self.assertRaises(ValueError, msg=(key, value)):
                zs.settings_changes(self.TEXT, {key: value})

    def test_join_password_is_write_only(self):
        self.assertEqual(zs.settings_changes(self.TEXT, {}, 'hunter2'), {'Password': 'hunter2'})
        self.assertEqual(zs.settings_changes(self.TEXT, {}, ''), {'Password': ''})
        for bad in (' hunter2', 'a\nb', 'x' * 65, 7):
            with self.assertRaises(ValueError):
                zs.settings_changes(self.TEXT, {}, bad)


# ---- servertest_SandboxVars.lua

class Sandbox(unittest.TestCase):
    TEXT = fake_game.SANDBOX

    def test_parse(self):
        view = {s['key']: s for s in zs.sandbox_view(self.TEXT)['settings']}
        self.assertEqual(list(view), ['VERSION', 'Zombies', 'StartMonth', 'FireSpread', 'WorldItemRemovalList',
                                      'ZombieConfig.PopulationMultiplier', 'ZombieConfig.RespawnHours', 'ZombieLore.Speed'])
        self.assertEqual(view['Zombies']['type'], 'int')
        self.assertIn('1 = Insane', view['Zombies']['help'])
        self.assertEqual((view['FireSpread']['type'], view['ZombieConfig.PopulationMultiplier']['type']), ('bool', 'float'))
        self.assertEqual(view['WorldItemRemovalList']['value'], 'Base.Hat,Base.Glasses')
        self.assertTrue(view['VERSION']['locked'])

    def test_write_in_place(self):
        out = zs.sandbox_set(self.TEXT, {'Zombies': '2', 'ZombieConfig.PopulationMultiplier': '1.5',
                                         'FireSpread': 'false', 'WorldItemRemovalList': 'Base.Hat'})
        changed = [(a, b) for a, b in zip(self.TEXT.splitlines(), out.splitlines()) if a != b]
        self.assertEqual(changed, [
            ('    Zombies = 4,', '    Zombies = 2,'),
            ('    FireSpread = true,', '    FireSpread = false,'),
            ('    WorldItemRemovalList = "Base.Hat,Base.Glasses",', '    WorldItemRemovalList = "Base.Hat",'),
            ('        PopulationMultiplier = 1.0,', '        PopulationMultiplier = 1.5,'),
        ])
        self.assertEqual(len(out.splitlines()), len(self.TEXT.splitlines()))

    def test_injection_refused(self):
        for key, value in (
            ('Zombies', '1, os = nil'), ('Zombies', 'os.execute("rm -rf /")'), ('Zombies', '4\nZombies = 1'),
            ('Zombies', '1.5'), ('Zombies', 'true'), ('FireSpread', 'true --'), ('FireSpread', 'nil'),
            ('ZombieConfig.PopulationMultiplier', '0x10'), ('ZombieConfig.PopulationMultiplier', '1..2'),
            ('WorldItemRemovalList', '" .. os.getenv("HOME") .. "'), ('WorldItemRemovalList', 'a\\'), ('WorldItemRemovalList', 'a\nb'),
            ('WorldItemRemovalList', 'x' * 2001), ('VERSION', '7'), ('NoSuch', '1'), ('ZombieConfig', '1'), ('Zombies', 4),
        ):
            with self.assertRaises(ValueError, msg=(key, value)):
                zs.sandbox_set(self.TEXT, {key: value})

    def test_files_with_code_refused(self):
        bad = [
            self.TEXT.replace('    Zombies = 4,', '    Zombies = math.floor(4),'),
            self.TEXT.replace('    StartMonth = 7,', '    StartMonth = 7, Other = 1,'),
            self.TEXT.replace('    StartMonth = 7,', '    --[[\n    os.execute("x")\n    ]]'),
            self.TEXT.replace('        Speed = 2,', '        Speed = { 1, 2 },'),
            self.TEXT.replace('"Base.Hat,Base.Glasses"', '"Base.Hat\\"x"'),
            self.TEXT.replace('"Base.Hat,Base.Glasses"', '[[long string]]'),
            self.TEXT + 'os.execute("x")\n',
            self.TEXT + 'Other = {\n}\n',
            'Other = {\n    A = 1,\n}\n',
            self.TEXT.rstrip().removesuffix('}'),
            'Zombies = 4\n',
        ]
        for text in bad:
            with self.assertRaises(ValueError, msg=text[-80:]):
                zs.sandbox_parse(text)


# ---- mods

class Mods(unittest.TestCase):
    def test_build_42_format(self):
        changes = zs.mods_changes(['2392709985', '2169435993', '2392709985'], ['tsarslib', 'Arsenal(26)GunFighter[MAIN MOD 2.0]'])
        self.assertEqual(changes, {'WorkshopItems': '2392709985;2169435993', 'Mods': '\\tsarslib;\\Arsenal(26)GunFighter[MAIN MOD 2.0]'})
        text = zs.ini_set(fake_game.INI, changes)
        self.assertEqual(zs.mods_view(text), {'workshop': ['2392709985', '2169435993'], 'mods': ['tsarslib', 'Arsenal(26)GunFighter[MAIN MOD 2.0]']})
        self.assertEqual(zs.mods_view(None), {'workshop': [], 'mods': []})
        self.assertEqual(zs.mods_changes([], []), {'WorkshopItems': '', 'Mods': ''})

    def test_bad_ids_refused(self):
        for workshop, mods in ((['12a'], []), (['1;2'], []), ([' 1'], []), ([1], []), (['1' * 21], []),
                               ([], ['a;b']), ([], ['a\\b']), ([], ['a=b']), ([], [' a']), ([], ['a\nb']), ([], ['']),
                               ([], ['é']), ([], ['x' * 101]), ([], [5]), ('1', []), (['1'] * 201, [])):
            with self.assertRaises(ValueError, msg=(workshop, mods)):
                zs.mods_changes(workshop, mods)


# ---- RCON

class Rcon(unittest.TestCase):
    def test_packet_round_trip(self):
        a, b = socket.socketpair()
        with a, b:
            a.sendall(zs.rcon_packet(7, 2, 'players') + zs.rcon_packet(-1, 2, ''))
            self.assertEqual(zs.rcon_read(b), (7, 2, 'players'))
            self.assertEqual(zs.rcon_read(b), (-1, 2, ''))
        self.assertEqual(zs.rcon_packet(1, 3, 'pw'), b'\x0c\x00\x00\x00\x01\x00\x00\x00\x03\x00\x00\x00pw\x00\x00')

    def test_against_a_fake_server(self):
        seen = []
        replies = {'players': 'Players connected (2): \n-yourname\n-sam\n', 'long': 'x' * 10000}
        port = fake_game.serve_rcon(0, 'secret', lambda c: seen.append(c) or replies.get(c, 'ok ' + c))
        self.assertEqual(zs.rcon('servermsg "hi"', 'secret', port), 'ok servermsg "hi"')
        self.assertEqual(zs.parse_players(zs.rcon('players', 'secret', port)), ['yourname', 'sam'])
        self.assertEqual(zs.rcon('long', 'secret', port), 'x' * 10000)   # three packets, joined
        with self.assertRaisesRegex(zs.RconError, 'refused'):
            zs.rcon('players', 'wrong', port)
        self.assertEqual(seen, ['servermsg "hi"', 'players', 'long'])

    def test_nothing_listening(self):
        with self.assertRaisesRegex(zs.RconError, "isn't answering"):
            zs.rcon('players', 'x', free_port())


# ---- secrets.json

class Secrets(TempData):
    def test_empty_or_half_written_file_is_replaced(self):
        for leftover in ('', '{"rcon": "abc'):   # a power cut during the first start
            with self.subTest(leftover=leftover):
                Path(zs.SECRETS).write_text(leftover)
                sup = zs.Supervisor()   # used to raise, so the container restarted forever
                self.assertEqual(set(sup.secrets), {'rcon', 'admin'})
                self.assertEqual(os.stat(zs.SECRETS).st_mode & 0o777, 0o600)
                self.assertEqual(zs.load_secrets(), sup.secrets)   # kept from then on


# ---- input checks at the API

class Validation(TempData):
    def setUp(self):
        super().setUp()
        self.sup = zs.Supervisor()
        self.sup.state = 'running'
        self.sent = []
        self.sup.rcon = lambda command, timeout=10: self.sent.append(command) or 'ok'

    def call(self, route, doc):
        try:
            return route(self.sup, doc)[0]
        except zs.BadRequest:
            return 400

    def test_printable(self):
        self.assertTrue(zs.printable('Hello, world!', 20))
        for bad in ('', 'a\nb', 'a\rb', 'a\tb', 'a\x00', 'a\x7f', 'a b', 'x' * 21, None, 3):
            self.assertFalse(zs.printable(bad, 20), repr(bad))
        self.assertTrue(zs.printable('', 20, empty=True))
        # Digits from other scripts (Arabic-Indic here) are refused: the game reads 0-9 only.
        for check in (lambda: zs.settings_changes(fake_game.INI, {'MaxPlayers': '٣٢'}),
                      lambda: zs.sandbox_set(fake_game.SANDBOX, {'Zombies': '٣٢'}),
                      lambda: zs.mods_changes(['١٢٣'], [])):
            self.assertRaises(ValueError, check)
        self.assertFalse(zs.name_ok('a"b', 20))
        self.assertFalse(zs.name_ok(' yourname', 20))

    def test_players(self):
        ok = [{'action': 'kick', 'username': 'Sam Smith'},
              {'action': 'adduser', 'username': 'sam', 'password': 'pass word!'},
              {'action': 'access', 'username': 'yourname', 'level': 'admin'}]
        for doc in ok:
            self.assertEqual(self.call(zs.api_players, doc), 200)
        self.assertEqual(self.sent, ['kickuser "Sam Smith"', 'adduser "sam" "pass word!"', 'setaccesslevel "yourname" "admin"'])
        for doc in ({'action': 'kick', 'username': 'sam" "x'}, {'action': 'kick', 'username': 'a\\'},
                    {'action': 'kick', 'username': ''}, {'action': 'kick', 'username': 'x' * 33},
                    {'action': 'kick', 'username': 'sam\nquit'}, {'action': 'explode', 'username': 'sam'},
                    {'action': 'kick', 'username': 'sam', 'level': 'admin'}, {'action': 'adduser', 'username': 'sam'},
                    {'action': 'adduser', 'username': 'sam', 'password': 'a"b'}, {'action': 'access', 'username': 'sam', 'level': 'god'},
                    {'action': ['kick'], 'username': 'sam'}):
            self.assertEqual(self.call(zs.api_players, doc), 400, doc)
        self.assertEqual(len(self.sent), 3)

    def test_console_and_message(self):
        self.assertEqual(self.call(zs.api_command, {'command': 'players'}), 200)
        self.assertEqual(self.call(zs.api_message, {'text': "Restart in 5 minutes, don't panic"}), 200)
        for doc in ({'command': 'players\nquit'}, {'command': 'quit'}, {'command': 'QUIT now'}, {'command': '   '},
                    {'command': 'x' * 501}, {'command': ['players']}, {'command': 'players', 'x': 1}, {}):
            self.assertEqual(self.call(zs.api_command, doc), 400, doc)
        for doc in ({'text': 'say "hi"'}, {'text': 'a\nb'}, {'text': 'x' * 201}):
            self.assertEqual(self.call(zs.api_message, doc), 400, doc)
        self.assertEqual(self.sent, ['players', 'servermsg "Restart in 5 minutes, don\'t panic"'])

    def test_not_running(self):
        self.sup.state = 'stopped'
        self.assertEqual(self.call(zs.api_command, {'command': 'players'}), 409)
        self.assertEqual(self.sent, [])

    def test_memory_and_control(self):
        self.assertEqual(self.call(zs.api_memory, {'gb': 4}), 200)
        self.assertEqual(zs.load_state()['memory'], 4)
        for gb in (1, 9, '6', 6.0, True, None):
            self.assertEqual(self.call(zs.api_memory, {'gb': gb}), 400, gb)
        self.assertEqual(self.call(zs.api_control, {'action': 'reboot'}), 400)
        self.assertEqual(self.call(zs.api_console, {'after': ['x']}), 400)

    def test_settings_api(self):
        self.assertEqual(self.call(zs.api_settings_get, {}), 404)
        os.makedirs(os.path.dirname(zs.INI))
        Path(zs.INI).write_text(Ini.TEXT)
        self.assertEqual(self.call(zs.api_settings_put, {'values': {'PVP': 'false'}, 'password': 'newpass'}), 200)
        text = Path(zs.INI).read_text()
        self.assertIn('\nPVP=false\n', text)
        self.assertIn('\nPassword=newpass\n', text)
        self.assertEqual(self.call(zs.api_settings_put, {'values': {'DefaultPort': '1'}}), 400)
        self.assertEqual(self.call(zs.api_settings_put, {'values': {}}), 400)
        self.assertEqual(self.call(zs.api_settings_put, {'values': {}, 'other': 1}), 400)
        self.assertIn('\nDefaultPort=16261\n', Path(zs.INI).read_text())


# ---- the HTTP layer: Origin, sizes, routes

class Http(TempData):
    def setUp(self):
        super().setUp()
        zs.Handler.sup = zs.Supervisor()
        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), zs.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        super().tearDown()

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port, timeout=10)
        conn.request(method, path, body, headers or {})
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res.status, json.loads(data) if res.getheader('Content-Type') == 'application/json' else None

    def test_origin_checked_on_every_change(self):
        body = json.dumps({'gb': 4})
        for method, path in (('PUT', '/api/zomboid/memory'), ('POST', '/api/zomboid/control'), ('POST', '/api/zomboid/console'),
                             ('PUT', '/api/zomboid/settings'), ('PUT', '/api/zomboid/mods'), ('POST', '/api/zomboid/save')):
            for origin in ('https://evil.example', 'https://example.com.evil.example', 'null', None):
                headers = {'Content-Type': 'application/json'}
                if origin:
                    headers['Origin'] = origin
                self.assertEqual(self.request(method, path, body, headers)[0], 403, (path, origin))
        self.assertEqual(zs.load_state()['memory'], zs.DEFAULT_GB)
        self.assertEqual(self.request('PUT', '/api/zomboid/memory', body, {'Content-Type': 'application/json', 'Origin': ORIGIN})[0], 200)
        self.assertEqual(zs.load_state()['memory'], 4)

    def test_body_checks(self):
        h = {'Content-Type': 'application/json', 'Origin': ORIGIN}
        self.assertEqual(self.request('PUT', '/api/zomboid/memory', '{"gb": 4}', {**h, 'Content-Type': 'text/plain'})[0], 415)
        self.assertEqual(self.request('PUT', '/api/zomboid/memory', 'x' * (zs.MAX_BODY + 1), h)[0], 413)
        self.assertEqual(self.request('PUT', '/api/zomboid/memory', '{"gb": ', h)[0], 400)
        self.assertEqual(self.request('PUT', '/api/zomboid/memory', '[4]', h)[0], 400)
        self.assertEqual(self.request('PUT', '/api/zomboid/memory', '[' * 30000 + ']' * 30000, h)[0], 400)   # too deep for json
        self.assertEqual(self.request('PUT', '/api/zomboid/memory', '{"gb": 4, "x": 1}', h)[0], 400)

    def test_routes(self):
        self.assertEqual(self.request('GET', '/api/zomboid/status')[1]['state'], 'stopped')
        self.assertEqual(self.request('GET', '/api/zomboid/nope')[0], 404)
        self.assertEqual(self.request('GET', '/api/zomboid/../keys')[0], 404)
        self.assertEqual(self.request('DELETE', '/api/zomboid/status')[0], 501)  # http.server: no such method
        self.assertEqual(self.request('GET', '/api/zomboid/health')[0], 500)    # no supervisor loop in this test
        self.assertEqual(self.request('GET', '/api/zomboid/console?after=0')[1]['lines'], [])


# ---- the supervisor against the fake game

class Supervising(TempData):
    def setUp(self):
        super().setUp()
        self.saved = {k: getattr(zs, k) for k in ('RCON_PORT', 'STEAMCMD', 'QUIT_WAIT', 'BACKOFF', 'POLL')}
        zs.RCON_PORT = free_port()
        zs.STEAMCMD = os.path.join(self.tmp.name, 'fake-steamcmd')
        Path(zs.STEAMCMD).write_text(STEAMCMD.format(python=sys.executable, fake=HERE / 'fake_game.py'))
        os.chmod(zs.STEAMCMD, 0o755)
        zs.QUIT_WAIT, zs.BACKOFF, zs.POLL = 2, 0.5, 0.1
        self.sup = None

    def tearDown(self):
        if self.sup and self.sup.thread.is_alive():
            self.sup.shutdown()
            self.sup.thread.join(20)
        for k, v in self.saved.items():
            setattr(zs, k, v)
        super().tearDown()

    def start(self):
        self.sup = zs.Supervisor()
        self.sup.thread = threading.Thread(target=self.sup.run, daemon=True)
        self.sup.thread.start()
        return self.sup

    def console(self):
        return '\n'.join(text for _, text in self.sup.lines_after(0))

    def flag(self, name, on=True):
        path = Path(zs.ZOMBOID, 'Server', name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch() if on else path.unlink()

    def steam_runs(self):
        return len(Path(self.tmp.name, 'steam-runs').read_text())

    def test_first_start(self):
        sup = self.start()
        wait_for(lambda: sup.state == 'running')
        # The admin password was given on the console when asked, never on the command line.
        self.assertEqual(Path(zs.ZOMBOID, 'db', 'servertest.db').read_text(), sup.secrets['admin'])
        log = self.console()
        self.assertNotIn(sup.secrets['admin'], log)
        self.assertNotIn(sup.secrets['rcon'], log)
        self.assertIn(f'args -Xmx6g -Drconlo=true -- -servername servertest -cachedir={zs.ZOMBOID}', log)
        self.assertIn("Success! App '380870' fully installed.", log)
        ini = zs.ini_values(Path(zs.INI).read_text())
        self.assertEqual((ini['RCONPassword'], ini['RCONPort'], ini['DefaultPort'], ini['UDPPort'], ini['UPnP'], ini['Open']),
                         (sup.secrets['rcon'], str(zs.RCON_PORT), '16261', '16262', 'false', 'false'))
        self.assertEqual(os.stat(zs.SECRETS).st_mode & 0o777, 0o600)
        status = sup.status()
        self.assertEqual((status['players'], status['build'], status['version'], status['memory'], status['pending']),
                         (['yourname', 'sam'], '4242', '42.22.2', 6, False))
        reply, done = sup.save_world(wait=5)
        self.assertTrue(done)
        zs.save_state(memory=3)
        sup.touched()
        self.assertTrue(sup.status()['pending'])

    def test_admin_prompt_after_an_interrupted_first_start(self):
        # The game made its db, then was stopped before the admin account existed: it asks again, and is answered.
        db = Path(zs.ZOMBOID, 'db', 'servertest.db')
        db.parent.mkdir(parents=True)
        db.touch()
        sup = self.start()
        wait_for(lambda: sup.state == 'running')
        self.assertEqual(db.read_text(), sup.secrets['admin'])

    def test_stop_saves_and_lasts_across_restarts(self):
        sup = self.start()
        wait_for(lambda: sup.state == 'running')
        sup.control('stop')
        wait_for(lambda: sup.state == 'stopped')
        self.assertIn('Saving finish', self.console())
        self.assertIn('fake game: quit', self.console())
        self.assertEqual(zs.load_state()['wanted'], 'stopped')
        # A new supervisor (the container after a reboot) leaves it stopped.
        sup.shutdown()
        sup.thread.join(10)
        runs = self.steam_runs()
        sup = self.start()
        time.sleep(1)
        self.assertEqual((sup.state, self.steam_runs()), ('stopped', runs))
        sup.control('start')
        wait_for(lambda: sup.state == 'running')
        self.assertEqual(self.steam_runs(), runs + 1)   # updated before starting

    def test_restart_updates_first(self):
        sup = self.start()
        wait_for(lambda: sup.state == 'running')
        first = sup.proc.pid
        sup.control('restart')
        wait_for(lambda: sup.state == 'running' and sup.proc and sup.proc.pid != first)
        self.assertEqual(self.steam_runs(), 2)
        self.assertEqual(self.console().count('fake game: quit'), 1)
        self.assertEqual(sup.failures, 0)

    def test_start_while_stopping(self):
        sup = self.start()
        wait_for(lambda: sup.state == 'running')
        first = sup.proc.pid
        self.flag('deaf')   # takes its time to quit
        sup.control('stop')
        self.assertEqual(sup.control('start'), 'Starting: updating the game first.')
        time.sleep(0.5)
        self.flag('deaf', False)
        wait_for(lambda: sup.state == 'running' and sup.proc.pid != first)
        self.assertEqual((sup.failures, zs.load_state()['wanted']), (0, 'running'))   # not counted as a crash
        self.assertEqual(sup.control('start'), 'Already running.')

    def test_crash_restarts_with_backoff(self):
        self.flag('crash')
        sup = self.start()
        wait_for(lambda: sup.state == 'waiting')
        self.assertIn('stopped unexpectedly', sup.message)
        wait_for(lambda: sup.failures >= 2)
        self.assertIn('Trying again in 1.0 s', sup.message)   # 0.5 s, then doubled
        self.flag('crash', False)
        wait_for(lambda: sup.state == 'running')
        self.assertEqual(zs.load_state()['wanted'], 'running')

    def test_stop_while_waiting(self):
        self.flag('crash')
        zs.BACKOFF = 30
        sup = self.start()
        wait_for(lambda: sup.state == 'waiting')
        sup.control('stop')
        wait_for(lambda: sup.state == 'stopped')

    def test_stuck_game_is_stopped(self):
        sup = self.start()
        wait_for(lambda: sup.state == 'running')
        self.flag('deaf')
        sup.control('stop')
        self.assertEqual(sup.state, 'stopping')
        wait_for(lambda: sup.state == 'stopped')
        self.assertIn('sending SIGTERM', self.console())

    def test_update_failure(self):
        Path(self.tmp.name, 'steamfail').touch()
        sup = self.start()
        wait_for(lambda: sup.state == 'waiting')
        self.assertIn("Couldn't install", sup.message)
        self.assertEqual(self.steam_runs(), zs.STEAM_TRIES)
        Path(self.tmp.name, 'steamfail').unlink()
        wait_for(lambda: sup.state == 'running')
        # Installed now: a failed update starts the installed version anyway.
        Path(self.tmp.name, 'steamfail').touch()
        sup.control('restart')
        wait_for(lambda: 'starting the installed version' in self.console())
        wait_for(lambda: sup.state == 'running')

    def test_docker_stop(self):
        sup = self.start()
        wait_for(lambda: sup.state == 'running')
        sup.shutdown()
        sup.thread.join(10)
        self.assertFalse(sup.thread.is_alive())
        self.assertIn('fake game: quit', self.console())
        self.assertEqual(zs.load_state()['wanted'], 'running')   # starts again with the container


if __name__ == '__main__':
    unittest.main()
