#!/usr/bin/env python3
"""A stand-in for the Project Zomboid server, for test_supervisor.py and trying the Zomboid page
without the game. Never used on the server.

Like the game, it reads start-server.sh's arguments (-cachedir, -servername), asks for the admin
password on its console while its db has no admin account, serves RCON with RCONPort and RCONPassword from
Server/<name>.ini, writes the full ini and a SandboxVars.lua on first start, logs "Saving finish"
after a save, and saves and exits on "quit" (console or RCON).
Files next to the ini steer it in tests: crash (exit 3 at once), deaf (ignore quit).
"""
import os
import socket
import struct
import sys
import threading
import time

INI = """# Players can hurt and kill other players
PVP=true

# Game time stops when there are no players online
PauseEmpty=true

# If true, every new account can join; otherwise only accounts made by an admin (adduser)
Open=true

# Shown to players in the server browser
PublicName=My PZ Server

# The maximum number of players that can be on the server at one time
MaxPlayers=32

# Minutes between automatic world saves. 0 = off
SaveWorldEveryMinutes=0

# Loot respawn: in-game hours, 0 = never
HoursForLootRespawn=0

# Minutes per page when reading
MinutesPerPage=1.0

# Clients may join with this password
Password=

# Port for the first connection. UDP
DefaultPort=16261

# Port for the direct connection after it. UDP
UDPPort=16262

# Workshop items to download
WorkshopItems=

# Mods to load
Mods=

# Map folders, in loading order
Map=Muldraugh, KY

RCONPort=27015

RCONPassword=

DiscordToken=

UPnP=true

ResetID=123456789
"""

SANDBOX = """SandboxVars = {
    VERSION = 6,
    -- Changing this also sets the "Population Multiplier" in Advanced Zombie Options. Default=Normal
    -- 1 = Insane
    -- 4 = Normal
    Zombies = 4,
    -- Default=Normal
    StartMonth = 7,
    -- If enabled, zombies can be killed by setting them on fire
    FireSpread = true,
    -- Items in this list are removed from the world. Comma-separated
    WorldItemRemovalList = "Base.Hat,Base.Glasses",
    ZombieConfig = {
        -- Default=1.0
        PopulationMultiplier = 1.0,
        RespawnHours = 72.0,
    },
    ZombieLore = {
        Speed = 2,
    },
}
"""


def packet(rid, kind, body):
    data = struct.pack('<ii', rid, kind) + body.encode() + b'\0\0'
    return struct.pack('<i', len(data)) + data


def read_packet(conn):
    head = conn.recv(4, socket.MSG_WAITALL)
    if len(head) < 4:
        return None
    data = conn.recv(struct.unpack('<i', head)[0], socket.MSG_WAITALL)
    rid, kind = struct.unpack('<ii', data[:8])
    return rid, kind, data[8:-2].decode()


def serve_rcon(port, password, handle):
    """A Source RCON server on 127.0.0.1:port (0 picks one). handle(command) -> reply. Returns the port."""
    listener = socket.create_server(('127.0.0.1', port))

    def client(conn):
        with conn:
            authed = False
            while pkt := read_packet(conn):
                rid, kind, body = pkt
                if kind == 3:   # login: an empty RESPONSE_VALUE, then the verdict, as the game does
                    authed = body == password
                    conn.sendall(packet(rid, 0, '') + packet(rid if authed else -1, 2, ''))
                elif kind == 2 and authed:
                    reply = handle(body) or ''
                    for i in range(0, max(len(reply), 1), 4096):   # long replies in several packets
                        conn.sendall(packet(rid, 0, reply[i:i + 4096]))
                else:
                    return

    def accept():
        while True:
            conn, _ = listener.accept()
            threading.Thread(target=client, args=(conn,), daemon=True).start()

    threading.Thread(target=accept, daemon=True).start()
    return listener.getsockname()[1]


def main():
    args = sys.argv[1:]
    cache = next(a.split('=', 1)[1] for a in args if a.startswith('-cachedir='))
    name = args[args.index('-servername') + 1]
    server = os.path.join(cache, 'Server')
    ini = os.path.join(server, name + '.ini')
    print('fake game: args ' + ' '.join(args), flush=True)
    if os.path.exists(os.path.join(server, 'crash')):
        sys.exit(3)
    # Like the game: the db file is made first, then the admin password asked for while it has none.
    db = os.path.join(cache, 'db', name + '.db')
    os.makedirs(os.path.dirname(db), exist_ok=True)
    open(db, 'a').close()
    if not open(db).read():
        print('LOG  : General f:0 st:1> Enter new administrator password: ', end='', flush=True)
        first = sys.stdin.readline().strip()
        print('LOG  : General f:0 st:2> Confirm the password: ', flush=True)
        if sys.stdin.readline().strip() != first:
            sys.exit(1)
        with open(db, 'w') as f:
            f.write(first)
    # The game writes every setting it knows, keeping the values already there.
    values = {}
    for line in open(ini).read().splitlines():
        if '=' in line and not line.startswith('#'):
            key, value = line.split('=', 1)
            values.setdefault(key, value)
    lines = []
    for line in INI.splitlines():
        if '=' in line and not line.startswith('#'):
            key, value = line.split('=', 1)
            line = f'{key}={values.setdefault(key, value)}'
        lines.append(line)
    with open(ini, 'w') as f:
        f.write('\n'.join(lines) + '\n')
    sandbox = os.path.join(server, name + '_SandboxVars.lua')
    if not os.path.exists(sandbox):
        with open(sandbox, 'w') as f:
            f.write(SANDBOX)
    print('LOG  : General f:0 st:3> versionNumber=42.22.2 demo=false', flush=True)
    time.sleep(0.5)   # loading the world

    def saved():
        time.sleep(0.3)
        print('LOG  : General f:0 st:4> Saving finish', flush=True)

    def handle(command):
        print(f'fake game: RCON {command}', flush=True)
        if command == 'players':
            return 'Players connected (2): \n-yourname\n-sam\n'
        if command == 'save':
            threading.Thread(target=saved).start()
            return 'Saving the world'
        if command == 'quit':
            os._exit(0)
        return 'fake: ' + command

    serve_rcon(int(values['RCONPort']), values['RCONPassword'], handle)
    print('LOG  : General f:0 st:5> *** SERVER STARTED ***', flush=True)
    for line in sys.stdin:
        if line.strip() == 'quit' and not os.path.exists(os.path.join(server, 'deaf')):
            saved()
            print('fake game: quit', flush=True)
            sys.exit(0)


if __name__ == '__main__':
    main()
