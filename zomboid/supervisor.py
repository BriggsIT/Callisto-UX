#!/usr/bin/env python3
"""Project Zomboid dedicated server, and the API behind the dashboard's Zomboid page
(dashboard/site/zomboid.js). The zomboid container's entrypoint. Standard library only.

- Installs or updates the game with SteamCMD before every start, so it matches the players' Steam
  version (an out-of-date server turns players away).
- Runs the game as a child process. After a crash it starts it again after 10 s, then 20 s, 40 s...
  up to 5 minutes, unless you stopped it. A stop is saved in data/state.json, so it lasts across reboots.
- Keeps the last console lines in memory for the page, and passes every line on to `docker logs`.
- Talks RCON to the game on 127.0.0.1 only. The RCON port is never published.
- Serves the API on :8080. Only the main Caddy can reach it (the 'zomboid' Docker network), after
  single sign-on, from Tailscale or the trusted desktop only (Authelia).

GET  /api/zomboid/status      game state, Steam build, players online, uptime, memory
GET  /api/zomboid/health      the supervisor is alive (Docker's health check)
GET  /api/zomboid/console     console lines after ?after=N
POST /api/zomboid/console     {"command"}: one console command over RCON, and its reply
POST /api/zomboid/control     {"action": "start" | "stop" | "restart"}: start and restart update first
POST /api/zomboid/players     {"action", "username", ...}: kick, ban, unban, whitelist, adduser, access
POST /api/zomboid/message     {"text"}: a message to everyone on the server
POST /api/zomboid/save        save the world now; answers once the game says it has finished
PUT  /api/zomboid/memory      {"gb"}: the game's Java heap
GET|PUT /api/zomboid/settings servertest.ini: passwords never shown, ports and RCON fixed
GET|PUT /api/zomboid/sandbox  servertest_SandboxVars.lua: plain values only, because the game runs it
GET|PUT /api/zomboid/mods     Workshop item IDs and mod IDs
Settings, sandbox, mods and memory apply the next time the game starts.

`python3 /app/supervisor.py save` saves the world from inside the container: the nightly backup runs it.
"""
import collections
import contextlib
import json
import os
import re
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ORIGIN = os.environ.get('ZOMBOID_ORIGIN', 'https://example.com')
APP_ID = '380870'           # Project Zomboid Dedicated Server on Steam (anonymous login)
NAME = 'servertest'         # the game's default server name: Server/servertest.ini, db/servertest.db
RCON_PORT = 27015           # the game's default; only ever used on 127.0.0.1
GAME_PORTS = {'DefaultPort': '16261', 'UDPPort': '16262'}   # published in compose.yaml
MEMORY_GB = range(2, 9)     # heap choices; compose.yaml's mem_limit is the largest plus ~3 GB Build 42 uses outside it
DEFAULT_GB = 6
QUIT_WAIT = 90              # seconds for "quit" (save, then exit) before the game is killed; Docker waits 120
BACKOFF = 10                # first wait after a crash, doubled each time, up to BACKOFF_MAX
BACKOFF_MAX = 300
STEAM_TRIES = 3             # SteamCMD fails now and then on a first run; it works when run again
POLL = 3                    # seconds between checks that a starting game answers RCON
LOG_LINES = 2000
MAX_BODY = 64 * 1024
STEAMCMD_SEED = '/home/steam/steamcmd'   # the image's copy (Dockerfile)
FILES = threading.Lock()    # servertest.ini and SandboxVars.lua: one writer at a time


def configure(data):
    """Paths under the data folder: /data in the container (zomboid/data on the server)."""
    global DATA, SERVER, GAME, HOME, STEAMCMD, ZOMBOID, INI, SANDBOX, SECRETS, STATE
    DATA = data
    SERVER = os.path.join(data, 'server')     # game files, SteamCMD and its caches: big, downloaded again on demand, not backed up
    GAME = os.path.join(SERVER, 'pz')
    HOME = os.path.join(SERVER, 'home')       # SteamCMD's ~/Steam and ~/.steam (the container's own root is read-only)
    STEAMCMD = os.path.join(SERVER, 'steamcmd', 'steamcmd.sh')
    ZOMBOID = os.path.join(data, 'Zomboid')   # the game's own folder (-cachedir): world, accounts, settings, logs
    INI = os.path.join(ZOMBOID, 'Server', NAME + '.ini')
    SANDBOX = os.path.join(ZOMBOID, 'Server', NAME + '_SandboxVars.lua')
    SECRETS = os.path.join(data, 'secrets.json')   # RCON and in-game admin passwords, made at first start, mode 600
    STATE = os.path.join(data, 'state.json')       # {"wanted": "running" | "stopped", "memory": GB}


configure(os.environ.get('ZOMBOID_DATA', '/data'))


# ---- files

def read_text(path):
    try:
        with open(path, encoding='utf-8') as f:
            return f.read()
    except FileNotFoundError:
        return None


def write_atomic(path, text):
    """Write then rename, so the game never reads half a file. mkstemp makes it mode 600."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.zomboid-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(tmp)
        raise


STATE_LOCK = threading.Lock()


def load_state():
    try:
        with open(STATE) as f:
            s = json.load(f)
    except (OSError, ValueError):
        s = {}
    if not isinstance(s, dict):
        s = {}
    return {
        'wanted': s.get('wanted') if s.get('wanted') in ('running', 'stopped') else 'running',
        'memory': s['memory'] if type(s.get('memory')) is int and s['memory'] in MEMORY_GB else DEFAULT_GB,
    }


def save_state(**change):
    with STATE_LOCK:
        write_atomic(STATE, json.dumps({**load_state(), **change}))


def load_secrets():
    """The RCON and in-game admin passwords, made on first use. Letters, digits, - and _ only."""
    try:
        with open(SECRETS) as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):   # ValueError: left empty or half written by a power cut at the first start
        pass
    made = {'rcon': secrets.token_urlsafe(24), 'admin': secrets.token_urlsafe(24)}
    write_atomic(SECRETS, json.dumps(made))   # mkstemp: mode 600
    return made


def installed_build():
    """Steam's build id of the installed game, from SteamCMD's manifest."""
    text = read_text(os.path.join(GAME, 'steamapps', f'appmanifest_{APP_ID}.acf')) or ''
    m = re.search(r'"buildid"\s+"(\d+)"', text)
    return m.group(1) if m else None


# ---- input checks

def printable(value, limit, forbid='', empty=False):
    """A single line of printable characters (no tabs, newlines or control codes), at most limit long."""
    return (isinstance(value, str) and (empty or value != '') and len(value) <= limit
            and value.isprintable() and not any(c in forbid for c in value))


def name_ok(value, limit):
    """A player name or password that goes inside "..." in a console command."""
    return printable(value, limit, '"\\') and value == value.strip()


# ---- servertest.ini: "# comment" lines, each above its Key=Value line

def ini_entries(text):
    """[(key, value, help)] for every Key=Value line, in file order. help is the # lines just above it."""
    out, notes = [], []
    for line in (text or '').splitlines():
        stripped = line.strip()
        if stripped.startswith('#'):
            notes.append(stripped.lstrip('#').strip())
        elif '=' in line:
            key, value = line.split('=', 1)
            out.append((key.strip(), value, '\n'.join(notes)))
            notes = []
        else:
            notes = []
    return out


def ini_values(text):
    values = {}
    for key, value, _ in ini_entries(text):
        values.setdefault(key, value)   # the first one, as ini_set changes the first one
    return values


def ini_set(text, changes):
    """text with each key's value replaced where it is, comments and order kept; new keys at the end."""
    lines = (text or '').splitlines()
    todo = dict(changes)
    for i, line in enumerate(lines):
        key = line.split('=', 1)[0].strip()
        if '=' in line and not line.lstrip().startswith('#') and key in todo:
            lines[i] = f'{key}={todo.pop(key)}'
    lines += [f'{key}={value}' for key, value in todo.items()]
    return '\n'.join(lines) + '\n'


# Never sent to the page (the join Password can only be replaced), or edited in the Mods section.
HIDDEN = re.compile(r'password|token|secret|webhook|^Mods$|^WorkshopItems$', re.I)
# Shown, but fixed: the published ports, RCON, UPnP (off: the game must never open router ports), the game's own IDs.
LOCKED = {'RCONPort', 'DefaultPort', 'UDPPort', 'UPnP', 'ResetID', 'ServerPlayerID'}
# [0-9], not \d: \d also matches other scripts' digits, which the game can't read.
TYPED = {'bool': re.compile(r'true|false'), 'int': re.compile(r'-?[0-9]{1,10}'), 'float': re.compile(r'-?[0-9]{1,10}(\.[0-9]{1,6})?')}
EXPECTED = {'bool': 'true or false', 'int': 'a whole number', 'float': 'a number', 'text': 'one line of text'}


def ini_type(value):
    if value in ('true', 'false'):
        return 'bool'
    if re.fullmatch(r'-?[0-9]+', value):
        return 'int'
    return 'float' if re.fullmatch(r'-?[0-9]+\.[0-9]+', value) else 'text'


def typed_ok(kind, value):
    if kind in TYPED:
        return isinstance(value, str) and bool(TYPED[kind].fullmatch(value))
    return printable(value, 2000, empty=True)


def settings_view(text):
    items = [{'key': k, 'value': v, 'type': ini_type(v), 'help': h, 'locked': k in LOCKED}
             for k, v, h in ini_entries(text) if not HIDDEN.search(k)]
    return {'settings': items, 'passwordSet': bool(ini_values(text).get('Password'))}


def settings_changes(text, values, password=None):
    """The ini changes for a request, or raise ValueError with a message for the page."""
    current = ini_values(text)
    changes = {}
    for key, value in values.items():
        if key not in current or HIDDEN.search(key) or key in LOCKED:
            raise ValueError(f"{key[:60]} can't be changed here.")
        kind = ini_type(current[key])
        if not typed_ok(kind, value):
            raise ValueError(f'{key}: expected {EXPECTED[kind]}.')
        changes[key] = value
    if password is not None:
        if not printable(password, 64, empty=True) or password != password.strip():
            raise ValueError('The join password must be one line of at most 64 characters, with no spaces at either end.')
        changes['Password'] = password
    return changes


# ---- servertest_SandboxVars.lua. The game runs this file, so only plain values are read or written.

LUA_NAME = r'[A-Za-z_][A-Za-z0-9_]*'
LUA_NUMBER = r'-?[0-9]+(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?'
LUA_VALUE = rf'{LUA_NUMBER}|true|false|"[^"\\]*"'
LUA_LEAF = re.compile(rf'\s*({LUA_NAME})\s*=\s*({LUA_VALUE})\s*,?\s*')
LUA_OPEN = re.compile(rf'\s*({LUA_NAME})\s*=\s*\{{\s*')
LUA_CLOSE = re.compile(r'\s*\}\s*,?\s*')
LUA_NOTE = re.compile(r'\s*(?:--(?!\[=*\[)(.*))?')   # a blank line or a one-line comment, never a --[[ block ]]


def sandbox_parse(text):
    """{'Group.Name': (line index, value as written, help)} for every setting. The file must be one table,
    SandboxVars, of numbers, true/false, "strings" without escapes, and nested tables of the same, one per
    line. Anything else raises ValueError: it could be code."""
    found, path, notes, done = {}, [], [], False
    for n, line in enumerate(text.splitlines()):
        note = LUA_NOTE.fullmatch(line)
        if note:
            if note.group(1) is not None:
                notes.append(note.group(1).strip())
            continue
        if done:
            raise ValueError(f'line {n + 1}: something after the SandboxVars table')
        if m := LUA_OPEN.fullmatch(line):
            if not path and m.group(1) != 'SandboxVars':
                raise ValueError(f'line {n + 1}: expected SandboxVars = {{')
            path.append(m.group(1))
        elif LUA_CLOSE.fullmatch(line) and path:
            path.pop()
            done = not path
        elif (m := LUA_LEAF.fullmatch(line)) and path:
            key = '.'.join(path[1:] + [m.group(1)])
            if key in found:
                raise ValueError(f'line {n + 1}: {key} appears twice')
            found[key] = (n, m.group(2), '\n'.join(notes))
        else:
            raise ValueError(f'line {n + 1} is not a plain setting')
        notes = []
    if not done:
        raise ValueError('no complete SandboxVars table')
    return found


def lua_type(value):
    if value in ('true', 'false'):
        return 'bool'
    if value.startswith('"'):
        return 'text'
    return 'int' if re.fullmatch(r'-?[0-9]+', value) else 'float'


def sandbox_view(text):
    return {'settings': [{'key': k, 'value': v[1:-1] if lua_type(v) == 'text' else v, 'type': lua_type(v), 'help': h,
                          'locked': k == 'VERSION'}
                         for k, (_, v, h) in sandbox_parse(text).items()]}


def sandbox_set(text, changes):
    """text with the given settings changed in place (same type as now), or raise ValueError."""
    found = sandbox_parse(text)
    lines = text.splitlines()
    for key, value in changes.items():
        if key not in found or key == 'VERSION':
            raise ValueError(f"{key[:60]} can't be changed here.")
        n, current, _ = found[key]
        kind = lua_type(current)
        if kind == 'text':
            if not printable(value, 2000, '"\\', empty=True):
                raise ValueError(f'{key}: expected one line of text without " or \\.')
            value = f'"{value}"'
        elif not typed_ok(kind, value):
            raise ValueError(f'{key}: expected {EXPECTED[kind]}.')
        m = LUA_LEAF.fullmatch(lines[n])
        lines[n] = lines[n][:m.start(2)] + value + lines[n][m.end(2):]
    out = '\n'.join(lines) + '\n'
    sandbox_parse(out)   # still only plain settings
    return out


# ---- mods. Build 42 writes each mod ID with a backslash in front: Mods=\ModA;\ModB

WORKSHOP_ID = re.compile(r'[0-9]{1,20}')
MOD_ID = re.compile(r'[!-~](?:[ -~]{0,98}[!-~])?')   # printable ASCII, no spaces at either end (; \ = checked too)


def split_list(value):
    return [x.strip() for x in (value or '').split(';') if x.strip()]


def mods_view(text):
    values = ini_values(text)
    return {'workshop': split_list(values.get('WorkshopItems')),
            'mods': [m.removeprefix('\\') for m in split_list(values.get('Mods'))]}


def mods_changes(workshop, mods):
    if not (isinstance(workshop, list) and isinstance(mods, list) and len(workshop) <= 200 and len(mods) <= 200):
        raise ValueError('Expected two lists of at most 200 IDs.')
    for w in workshop:
        if not (isinstance(w, str) and WORKSHOP_ID.fullmatch(w)):
            raise ValueError(f'Workshop item IDs are digits only: {str(w)[:40]}')
    for m in mods:
        if not (isinstance(m, str) and MOD_ID.fullmatch(m) and not any(c in m for c in ';\\=')):
            raise ValueError(f'Not a mod ID: {str(m)[:40]}')
    return {'WorkshopItems': ';'.join(dict.fromkeys(workshop)), 'Mods': ';'.join('\\' + m for m in dict.fromkeys(mods))}


# ---- RCON (the Source RCON protocol): 127.0.0.1 only

class RconError(Exception):
    pass


def rcon_packet(rid, kind, body):
    data = struct.pack('<ii', rid, kind) + body.encode() + b'\0\0'
    return struct.pack('<i', len(data)) + data


def rcon_read(sock):
    """(id, type, body) of the next packet."""
    def exactly(n):
        buf = b''
        while len(buf) < n:
            chunk = sock.recv(n - len(buf))
            if not chunk:
                raise RconError('the game closed the connection')
            buf += chunk
        return buf
    size = struct.unpack('<i', exactly(4))[0]
    if not 10 <= size <= 1 << 20:
        raise RconError('bad packet')
    data = exactly(size)
    rid, kind = struct.unpack('<ii', data[:8])
    return rid, kind, data[8:-2].decode('utf-8', 'replace')


def rcon(command, password, port=None, timeout=10):
    """Run one console command on the game; returns its reply."""
    try:
        with socket.create_connection(('127.0.0.1', port or RCON_PORT), timeout=3) as s:
            s.settimeout(timeout)
            s.sendall(rcon_packet(1, 3, password))   # SERVERDATA_AUTH
            # The game answers a login with an empty RESPONSE_VALUE, then AUTH_RESPONSE (type 2), id -1 if refused.
            while (answer := rcon_read(s))[1] != 2:
                pass
            if answer[0] == -1:
                raise RconError('the game refused the RCON password')
            s.sendall(rcon_packet(2, 2, command))     # SERVERDATA_EXECCOMMAND
            parts = [rcon_read(s)[2]]
            s.settimeout(0.3)                          # a long reply can come in more than one packet
            with contextlib.suppress(TimeoutError, RconError):
                while sum(map(len, parts)) < 65536:
                    parts.append(rcon_read(s)[2])
            return ''.join(parts)
    except OSError as e:
        raise RconError(f"the game isn't answering ({e.strerror or e})") from None


def parse_players(reply):
    """'Players connected (2): \n-yourname\n-sam' -> ['yourname', 'sam']"""
    return [line[1:].strip() for line in reply.splitlines() if line.startswith('-') and line[1:].strip()]


# ---- the supervisor

PROMPT = re.compile(r'Enter new administrator password|Confirm the password')
VERSION_LINE = re.compile(r'\bversion(?:Number)?\s*[=:]\s*(\d+\.\d+(?:\.\d+)?)', re.I)
SAVED_LINE = 'Saving finish'   # what the game logs once a save is on disk


class Supervisor:
    def __init__(self):
        self.secrets = load_secrets()
        self.lock = threading.Lock()
        self.wake = threading.Event()
        self.proc = None            # the game, or SteamCMD while it updates
        self.state, self.message = 'stopped', ''
        self.started = None         # when the game started (time.time())
        self.changed = 0.0          # when settings last changed, to say "restart to apply"
        self.restart = False
        self.exiting = False
        self.failures = 0
        self.version = None
        self.join_password = ''
        self.log = collections.deque(maxlen=LOG_LINES)
        # Console line numbers start from the clock, so they keep rising across container restarts and an open
        # page's last number stays valid: it picks up the new run instead of waiting for it to pass the old count.
        self.count = time.time_ns() // 10**6
        self.players_at, self.players_list = 0.0, None
        self.thread = None

    # -- state and log

    def set(self, state, message, only_from=None):
        with self.lock:
            if only_from is None or self.state == only_from:
                self.state, self.message = state, message

    def note(self, text):
        self.add_line(f'[supervisor] {text}')

    def add_line(self, text):
        for secret in (self.secrets['rcon'], self.secrets['admin'], self.join_password):
            if len(secret) >= 4:
                text = text.replace(secret, '******')
        with self.lock:
            self.count += 1
            self.log.append((self.count, text))
            playing = self.state in ('starting', 'running')
        print(text, flush=True)
        if playing and (m := VERSION_LINE.search(text)):
            self.version = m.group(1)

    def lines_after(self, n, limit=LOG_LINES):
        with self.lock:
            return [x for x in self.log if x[0] > n][-limit:]

    def read_output(self, proc, answer):
        """Console lines into the log. A game with no admin account yet asks for its password on the console,
        twice (password, then again to confirm): answered only while the game is starting, before anyone can join."""
        buf, answered = b'', 0
        while chunk := os.read(proc.stdout.fileno(), 65536):
            *lines, buf = (buf + chunk).split(b'\n')
            if PROMPT.search(buf.decode('utf-8', 'replace')):   # a question can wait on the same line, with no newline
                lines.append(buf)
                buf = b''
            for raw in lines:
                text = raw.decode('utf-8', 'replace').rstrip('\r')
                self.add_line(text)
                if answer and answered < 2 and self.state == 'starting' and PROMPT.search(text):
                    answered += 1
                    with contextlib.suppress(OSError, ValueError):
                        proc.stdin.write(self.secrets['admin'].encode() + b'\n')
                        proc.stdin.flush()
        if buf:
            self.add_line(buf.decode('utf-8', 'replace'))

    # -- children

    def spawn(self, cmd, cwd=None, answer=False):
        env = dict(os.environ, HOME=HOME)
        if cwd:   # the game's start-server.sh preloads libjsig.so, which is in its own jre64/lib
            env['LD_LIBRARY_PATH'] = os.path.join(cwd, 'jre64', 'lib') + ':' + env.get('LD_LIBRARY_PATH', '')
        # Its own process group, so a stuck game (start-server.sh and the Java under it) can be stopped whole.
        proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, bufsize=0, start_new_session=True)
        reader = threading.Thread(target=self.read_output, args=(proc, answer), daemon=True)
        reader.start()
        with self.lock:
            self.proc = proc
        return proc, reader

    def finish(self, proc, reader):
        """After a child has exited: its last lines into the log, then its pipes closed."""
        reader.join(5)
        if not reader.is_alive():   # else something the child started still writes to the pipe
            proc.stdin.close()
            proc.stdout.close()
        with self.lock:
            self.proc = None

    def update(self):
        """Install or update the game. False if that failed and there's no installed game to start."""
        self.set('updating', 'Updating the game with SteamCMD.')
        os.makedirs(HOME, exist_ok=True)
        if not os.path.exists(STEAMCMD) and os.path.isdir(STEAMCMD_SEED):
            # SteamCMD updates itself inside its own folder, so it runs from a copy in data/server.
            shutil.copytree(STEAMCMD_SEED, os.path.dirname(STEAMCMD), symlinks=True, dirs_exist_ok=True)
        cmd = [STEAMCMD, '+force_install_dir', GAME, '+login', 'anonymous', '+app_update', APP_ID, 'validate', '+quit']
        for attempt in range(1, STEAM_TRIES + 1):
            proc, reader = self.spawn(cmd)
            code = proc.wait()
            self.finish(proc, reader)
            if code == 0:
                return True
            if self.exiting or self.restart or load_state()['wanted'] != 'running':
                return False
            self.note(f'SteamCMD failed (exit code {code}), attempt {attempt} of {STEAM_TRIES}')
        installed = os.path.exists(os.path.join(GAME, 'start-server.sh'))
        if installed:
            self.note("couldn't update: starting the installed version, which players on a newer one can't join")
        return installed

    def prepare_ini(self):
        """What the page can't change: RCON on its fixed port with this server's own password, the
        published game ports, no UPnP. A new server starts closed (Open=false): only accounts you make can join."""
        fixed = {'RCONPassword': self.secrets['rcon'], 'RCONPort': str(RCON_PORT), **GAME_PORTS, 'UPnP': 'false'}
        with FILES:
            text = read_text(INI)
            if 'Open' not in ini_values(text):
                fixed['Open'] = 'false'
            text = ini_set(text, fixed)
            write_atomic(INI, text)
        self.join_password = ini_values(text).get('Password', '')

    def play(self):
        """Update, start the game and wait until it exits. Returns how many seconds it ran (0: never started)."""
        with self.lock:
            self.restart = False
        self.wake.clear()
        if not self.update():
            return 0
        if self.exiting or self.restart or load_state()['wanted'] != 'running':
            return 0
        first = not os.path.exists(os.path.join(ZOMBOID, 'db', NAME + '.db'))
        self.prepare_ini()
        gb = load_state()['memory']
        self.set('starting', 'Starting: creating the world, which takes several minutes.' if first else 'Starting: loading the world.')
        # Java options, then --, then the game's own (the PZ wiki's "Startup parameters"). The admin
        # password isn't an option here: the game prints its whole command line. -Drconlo binds RCON to 127.0.0.1.
        cmd = [os.path.join(GAME, 'start-server.sh'), f'-Xmx{gb}g', '-Drconlo=true', '--', '-servername', NAME, f'-cachedir={ZOMBOID}']
        # Always ready to answer: the game asks whenever its db has no admin account, which an interrupted first start leaves.
        proc, reader = self.spawn(cmd, cwd=GAME, answer=True)
        started = time.time()
        with self.lock:
            self.started = started
        if self.exiting or self.restart or load_state()['wanted'] != 'running':
            self.stop_game()   # pressed while it was being launched
        while True:
            try:
                code = proc.wait(timeout=POLL)
                break
            except subprocess.TimeoutExpired:
                pass
            if self.state == 'starting' and self.rcon_ok():
                self.set('running', 'Running.', only_from='starting')
        self.finish(proc, reader)
        with self.lock:
            self.started = None
        self.note(f'the game exited with code {code}')
        return time.time() - started

    def run(self):
        delay, ran = 0, 0
        while not self.exiting:
            if load_state()['wanted'] != 'running':
                self.set('stopped', 'Stopped. It stays stopped, even after a reboot, until you start it.')
                self.sleep()
                delay = 0
                continue
            if delay:
                problem = 'The game stopped unexpectedly.' if ran else "Couldn't install or start the game (see the console)."
                self.set('waiting', f'{problem} Trying again in {delay} s.')
                if self.sleep(delay):   # start, stop or restart pressed meanwhile: do that now
                    delay = 0
                    continue
            try:
                ran = self.play()
            except Exception as e:   # keep supervising whatever went wrong
                self.note(f'error: {e!r}')
                ran = 0
            if self.exiting or self.restart or load_state()['wanted'] != 'running':
                delay = 0
                continue
            # A crash after 10 minutes or more starts again after BACKOFF; quick ones back off further each time.
            self.failures = 0 if ran >= 600 else self.failures + 1
            delay = min(BACKOFF * 2 ** max(self.failures - 1, 0), BACKOFF_MAX)

    def sleep(self, timeout=None):
        woken = self.wake.wait(timeout)
        self.wake.clear()
        return woken

    # -- control

    def control(self, action):
        state = self.state
        if action == 'stop':
            save_state(wanted='stopped')
            self.stop_game()
            message = 'Stopping: the game saves the world first.'
        elif action == 'start' and state not in ('stopped', 'waiting', 'stopping'):
            return 'Already running.'
        else:
            save_state(wanted='running')
            if action == 'restart' or state == 'stopping':   # start while it stops: start again once it has
                with self.lock:
                    self.restart = True
                self.stop_game()
            message = 'Restarting: the game saves, updates and starts again.' if action == 'restart' else 'Starting: updating the game first.'
        self.wake.set()
        return message

    def stop_game(self):
        """Ask the game to save and quit, and stop it if it hasn't after QUIT_WAIT. SteamCMD is just stopped."""
        with self.lock:
            proc, state = self.proc, self.state
            if proc is None or proc.poll() is not None:
                return
            if state != 'updating':
                self.state, self.message = 'stopping', 'Stopping: saving the world.'
        if state == 'updating':
            with contextlib.suppress(ProcessLookupError):
                os.killpg(proc.pid, signal.SIGTERM)
            return
        with contextlib.suppress(OSError, ValueError):   # ValueError: it has just exited and its pipe is closed
            proc.stdin.write(b'quit\n')   # the game's console: saves, then exits
            proc.stdin.flush()
        threading.Thread(target=self.stop_if_stuck, args=(proc,), daemon=True).start()

    def stop_if_stuck(self, proc):
        for sig, wait in ((None, QUIT_WAIT), (signal.SIGTERM, 10), (signal.SIGKILL, None)):
            if sig:
                self.note(f'the game is still running: sending {sig.name}')
                with contextlib.suppress(ProcessLookupError):
                    os.killpg(proc.pid, sig)
            with contextlib.suppress(subprocess.TimeoutExpired):
                proc.wait(wait)
                return

    def shutdown(self):
        """docker stop: save and stop the game, then exit. The wanted state is kept for the next start."""
        self.exiting = True
        self.stop_game()
        self.wake.set()

    # -- the running game

    def rcon(self, command, timeout=10):
        return rcon(command, self.secrets['rcon'], timeout=timeout)

    def rcon_ok(self):
        try:
            self.rcon('players', timeout=3)
            return True
        except RconError:
            return False

    def players(self):
        if time.monotonic() - self.players_at > 10:   # each RCON connection can add a line to the game's log
            try:
                self.players_list = parse_players(self.rcon('players', timeout=3))
            except RconError:
                self.players_list = None
            self.players_at = time.monotonic()
        return self.players_list

    def save_world(self, wait=60):
        """(reply, finished): asks the game to save and waits for it to log that it has."""
        n = self.count
        reply = self.rcon('save')
        deadline = time.monotonic() + wait
        while time.monotonic() < deadline:
            if any(SAVED_LINE in text for _, text in self.lines_after(n)):
                return reply, True
            time.sleep(0.25)
        return reply, False

    def status(self):
        with self.lock:
            state, message, started, changed = self.state, self.message, self.started, self.changed
        saved = load_state()
        return {
            'state': state,
            'message': message,
            'wanted': saved['wanted'],
            'version': self.version,
            'build': installed_build(),
            'players': self.players() if state == 'running' else None,
            'uptime': round(time.time() - started) if started and state == 'running' else None,
            'memory': saved['memory'],
            'memoryChoices': list(MEMORY_GB),
            'pending': bool(started) and changed > started,
        }

    def touched(self):
        with self.lock:
            self.changed = time.time()


# ---- the API

RESTART_NOTE = 'Saved. Restart the server for the changes to take effect.'
PLAYER_COMMANDS = {
    'kick': 'kickuser "{u}"',
    'ban': 'banuser "{u}"',
    'unban': 'unbanuser "{u}"',
    'whitelist-add': 'addusertowhitelist "{u}"',
    'whitelist-remove': 'removeuserfromwhitelist "{u}"',
    'adduser': 'adduser "{u}" "{p}"',
    'access': 'setaccesslevel "{u}" "{level}"',
}
LEVELS = ('admin', 'moderator', 'gm', 'observer', 'priority', 'user')   # Build 42's built-in access levels


class BadRequest(Exception):
    pass


def fields(doc, required, optional=()):
    """The request body's fields, refusing missing or unexpected ones."""
    if set(doc) - set(required) - set(optional) or not set(required) <= set(doc):
        raise BadRequest(f"expected the fields {', '.join(required)}")
    return doc


def game_command(sup, command):
    if sup.state != 'running':
        return 409, {'error': "The server isn't running."}
    try:
        return 200, {'reply': sup.rcon(command)}
    except RconError as e:
        return 502, {'error': f'No answer from the game: {e}.'}


def api_status(sup, query):
    return 200, sup.status()


def api_health(sup, query):
    alive = sup.thread is not None and sup.thread.is_alive()
    return (200, {'ok': True}) if alive else (500, {'error': 'the supervisor loop has stopped'})


def api_console(sup, query):
    try:
        after = int(query.get('after', ['0'])[0])
    except ValueError:
        raise BadRequest('after must be a number') from None
    lines = sup.lines_after(after)
    return 200, {'lines': [text for _, text in lines], 'first': lines[0][0] if lines else None, 'next': lines[-1][0] if lines else after}


def api_command(sup, doc):
    command = fields(doc, ['command'])['command']
    if not printable(command, 500) or not command.strip():
        raise BadRequest('A command is one line of at most 500 characters.')
    if command.split()[0].lower() == 'quit':
        raise BadRequest('Use the Stop button: a quit typed here would count as a crash and start the game again.')
    return game_command(sup, command.strip())


def api_control(sup, doc):
    action = fields(doc, ['action'])['action']
    if action not in ('start', 'stop', 'restart'):
        raise BadRequest('action must be start, stop or restart')
    return 200, {'message': sup.control(action)}


def api_players(sup, doc):
    action = doc.get('action')
    if not isinstance(action, str) or action not in PLAYER_COMMANDS:
        raise BadRequest('unknown action')
    extra = {'adduser': ['password'], 'access': ['level']}.get(action, [])
    fields(doc, ['action', 'username', *extra])
    if not name_ok(doc['username'], 32):
        raise BadRequest('A username is one line of at most 32 characters, without " or \\.')
    if action == 'adduser' and not name_ok(doc['password'], 64):
        raise BadRequest('A password is one line of at most 64 characters, without " or \\.')
    if action == 'access' and doc['level'] not in LEVELS:
        raise BadRequest(f"level must be one of {', '.join(LEVELS)}")
    return game_command(sup, PLAYER_COMMANDS[action].format(u=doc['username'], p=doc.get('password'), level=doc.get('level')))


def api_message(sup, doc):
    text = fields(doc, ['text'])['text']
    if not name_ok(text, 200):
        raise BadRequest('A message is one line of at most 200 characters, without " or \\.')
    return game_command(sup, f'servermsg "{text}"')


def api_save(sup, doc):
    fields(doc, [])
    if sup.state != 'running':
        return 409, {'error': "The server isn't running."}
    try:
        reply, done = sup.save_world()
    except RconError as e:
        return 502, {'error': f'No answer from the game: {e}.'}
    return 200, {'reply': reply, 'saved': done,
                 'message': 'Saved.' if done else "Asked the game to save; it hasn't said it has finished yet."}


def api_memory(sup, doc):
    gb = fields(doc, ['gb'])['gb']
    if type(gb) is not int or gb not in MEMORY_GB:
        raise BadRequest(f'gb must be a whole number from {MEMORY_GB[0]} to {MEMORY_GB[-1]}')
    save_state(memory=gb)
    sup.touched()
    return 200, {'message': RESTART_NOTE}


NOT_YET = "There are no settings yet: start the server once and the game writes them."


def api_settings_get(sup, query):
    text = read_text(INI)
    return (404, {'error': NOT_YET}) if text is None else (200, settings_view(text))


def api_settings_put(sup, doc):
    fields(doc, [], ['values', 'password'])
    values = doc.get('values', {})
    if not isinstance(values, dict) or len(values) > 500:
        raise BadRequest('values must be an object')
    with FILES:
        text = read_text(INI)
        if text is None:
            return 404, {'error': NOT_YET}
        try:
            changes = settings_changes(text, values, doc.get('password'))
        except ValueError as e:
            raise BadRequest(str(e)) from None
        if not changes:
            raise BadRequest('Nothing to change.')
        write_atomic(INI, ini_set(text, changes))
    sup.touched()
    return 200, {'message': RESTART_NOTE}


def api_sandbox_get(sup, query):
    text = read_text(SANDBOX)
    if text is None:
        return 404, {'error': NOT_YET}
    try:
        return 200, sandbox_view(text)
    except ValueError as e:
        return 422, {'error': f"The sandbox file has something this page won't edit ({e})."}


def api_sandbox_put(sup, doc):
    values = fields(doc, ['values'])['values']
    if not isinstance(values, dict) or not 0 < len(values) <= 500:
        raise BadRequest('values must be an object')
    with FILES:
        text = read_text(SANDBOX)
        if text is None:
            return 404, {'error': NOT_YET}
        try:
            write_atomic(SANDBOX, sandbox_set(text, values))
        except ValueError as e:
            raise BadRequest(str(e)) from None
    sup.touched()
    return 200, {'message': RESTART_NOTE}


def api_mods_get(sup, query):
    return 200, mods_view(read_text(INI))


def api_mods_put(sup, doc):
    fields(doc, ['workshop', 'mods'])
    try:
        changes = mods_changes(doc['workshop'], doc['mods'])
    except ValueError as e:
        raise BadRequest(str(e)) from None
    with FILES:
        write_atomic(INI, ini_set(read_text(INI), changes))
    sup.touched()
    return 200, {'message': RESTART_NOTE}


ROUTES = {
    ('GET', '/api/zomboid/status'): api_status,
    ('GET', '/api/zomboid/health'): api_health,
    ('GET', '/api/zomboid/console'): api_console,
    ('POST', '/api/zomboid/console'): api_command,
    ('POST', '/api/zomboid/control'): api_control,
    ('POST', '/api/zomboid/players'): api_players,
    ('POST', '/api/zomboid/message'): api_message,
    ('POST', '/api/zomboid/save'): api_save,
    ('PUT', '/api/zomboid/memory'): api_memory,
    ('GET', '/api/zomboid/settings'): api_settings_get,
    ('PUT', '/api/zomboid/settings'): api_settings_put,
    ('GET', '/api/zomboid/sandbox'): api_sandbox_get,
    ('PUT', '/api/zomboid/sandbox'): api_sandbox_put,
    ('GET', '/api/zomboid/mods'): api_mods_get,
    ('PUT', '/api/zomboid/mods'): api_mods_put,
}


class Handler(BaseHTTPRequestHandler):
    server_version = 'zomboid'
    sys_version = ''
    sup = None   # set by main()

    def send_json(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        # Browsers always send Origin on a POST or PUT: refuses requests started by any other site.
        if self.headers.get('Origin') != ORIGIN:
            return 403, {'error': 'wrong origin'}
        if self.headers.get_content_type() != 'application/json':
            return 415, {'error': 'expected JSON'}
        try:
            length = int(self.headers.get('Content-Length', ''))
        except ValueError:
            return 411, {'error': 'length required'}
        if not 0 < length <= MAX_BODY:
            return 413, {'error': 'too large'}
        try:
            doc = json.loads(self.rfile.read(length))
        except (ValueError, RecursionError):   # RecursionError: deeply nested JSON
            return 400, {'error': 'not JSON'}
        return (200, doc) if isinstance(doc, dict) else (400, {'error': 'expected a JSON object'})

    def handle_method(self, method):
        path, _, query = self.path.partition('?')
        route = ROUTES.get((method, path))
        if not route:
            return self.send_json(404, {'error': 'not found'})
        if method == 'GET':
            arg = urllib.parse.parse_qs(query)
        else:
            status, arg = self.body()
            if status != 200:
                return self.send_json(status, arg)
        try:
            return self.send_json(*route(self.sup, arg))
        except BadRequest as e:
            return self.send_json(400, {'error': str(e)})
        except Exception as e:   # say so, rather than drop the connection
            self.sup.note(f'API error on {method} {path}: {e!r}')
            return self.send_json(500, {'error': 'internal error (see the console)'})

    def do_GET(self):
        self.handle_method('GET')

    def do_POST(self):
        self.handle_method('POST')

    def do_PUT(self):
        self.handle_method('PUT')

    def log_message(self, *args):
        pass  # no request log: the page polls every few seconds


def save_from_cli():
    """`python3 /app/supervisor.py save`, for the nightly backup (docker exec). Exit 0 once saved."""
    req = urllib.request.Request('http://127.0.0.1:8080/api/zomboid/save', data=b'{}', method='POST',
                                 headers={'Content-Type': 'application/json', 'Origin': ORIGIN})
    try:
        with urllib.request.urlopen(req, timeout=90) as res:
            body = json.load(res)
    except urllib.error.HTTPError as e:
        print(json.load(e).get('error', e))
        return 1
    print(body['message'])
    return 0 if body['saved'] else 1


def main():
    if sys.argv[1:] == ['save']:
        sys.exit(save_from_cli())
    os.umask(0o077)   # the world, accounts and secrets: readable by you (uid 1000) only
    for folder in (SERVER, ZOMBOID):
        os.makedirs(folder, exist_ok=True)
    sup = Handler.sup = Supervisor()
    httpd = ThreadingHTTPServer(('0.0.0.0', 8080), Handler)
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: sup.shutdown())

    def supervise():
        sup.run()
        httpd.shutdown()

    sup.thread = threading.Thread(target=supervise, daemon=True)
    sup.thread.start()
    httpd.serve_forever()


if __name__ == '__main__':
    main()
