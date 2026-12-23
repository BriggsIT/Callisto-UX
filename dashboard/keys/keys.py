#!/usr/bin/env python3
"""Storage for the dashboard's Keys page: one encrypted file, nothing else.

The browser encrypts with the person's passphrase before sending (site/keys-crypto.js), so this
only ever sees ciphertext. Only the main Caddy can reach it (the 'keys' Docker network), and it
puts single sign-on in front. Standard library only.

GET /api/keys  -> the stored file, or 404 before the first save
PUT /api/keys  -> store a new file if its "rev" matches the stored one (else 409)
"""
import base64
import json
import os
import re
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DATA = os.environ.get('KEYS_DATA', '/data')
ORIGIN = os.environ.get('KEYS_ORIGIN', 'https://example.com')
MAX_BODY = 4 * 1024 * 1024
B64 = re.compile(r'^[A-Za-z0-9+/]+={0,2}$')
LOCK = threading.Lock()


def paths():
    return os.path.join(DATA, 'keys.json'), os.path.join(DATA, 'keys.prev.json')


def b64_len(value):
    if not isinstance(value, str) or not B64.match(value):
        return -1
    try:
        return len(base64.b64decode(value, validate=True))
    except ValueError:
        return -1


def validate(doc):
    """Accept only the encrypted-file shape. Returns an error message, or None if fine."""
    if not isinstance(doc, dict) or set(doc) != {'v', 'kdf', 'iv', 'data', 'rev'}:
        return 'unexpected fields'
    if doc['v'] != 1:
        return 'unknown version'
    kdf = doc['kdf']
    if not isinstance(kdf, dict) or set(kdf) != {'name', 'hash', 'iterations', 'salt'}:
        return 'bad kdf'
    if kdf['name'] != 'PBKDF2' or kdf['hash'] != 'SHA-256':
        return 'bad kdf'
    if type(kdf['iterations']) is not int or not 100_000 <= kdf['iterations'] <= 10_000_000:
        return 'bad iterations'
    if not 16 <= b64_len(kdf['salt']) <= 64:
        return 'bad salt'
    if b64_len(doc['iv']) != 12:
        return 'bad iv'
    if b64_len(doc['data']) < 16:  # AES-GCM output is at least its 16-byte tag
        return 'bad data'
    if type(doc['rev']) is not int or doc['rev'] < 0:
        return 'bad rev'
    return None


def read():
    current, _ = paths()
    try:
        with open(current) as f:
            return json.load(f)
    except FileNotFoundError:
        return None


def write_atomic(path, obj):
    fd, tmp = tempfile.mkstemp(dir=DATA, prefix='.keys-')
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(obj, f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def save(doc):
    """Store doc if doc['rev'] is the stored rev (0 before the first save). Returns (status, body)."""
    current_path, prev_path = paths()
    with LOCK:
        current = read()
        current_rev = current['rev'] if current else 0
        if doc['rev'] != current_rev:
            return 409, {'error': 'changed on another device', 'rev': current_rev}
        if current:
            write_atomic(prev_path, current)  # one step of undo, for a save that went wrong
        doc = dict(doc, rev=current_rev + 1)
        write_atomic(current_path, doc)
        return 200, {'rev': doc['rev']}


class Handler(BaseHTTPRequestHandler):
    server_version = 'keys'
    sys_version = ''

    def send_json(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path != '/api/keys':
            return self.send_json(404, {'error': 'not found'})
        doc = read()
        return self.send_json(200, doc) if doc else self.send_json(404, {'error': 'nothing saved yet'})

    def do_PUT(self):
        if self.path != '/api/keys':
            return self.send_json(404, {'error': 'not found'})
        # Browsers always send Origin on a PUT: refuses requests started by any other site.
        if self.headers.get('Origin') != ORIGIN:
            return self.send_json(403, {'error': 'wrong origin'})
        if self.headers.get_content_type() != 'application/json':
            return self.send_json(415, {'error': 'expected JSON'})
        try:
            length = int(self.headers.get('Content-Length', ''))
        except ValueError:
            return self.send_json(411, {'error': 'length required'})
        if not 0 < length <= MAX_BODY:
            return self.send_json(413, {'error': 'too large'})
        try:
            doc = json.loads(self.rfile.read(length))
        except (ValueError, RecursionError):   # RecursionError: deeply nested JSON
            return self.send_json(400, {'error': 'not JSON'})
        error = validate(doc)
        if error:
            return self.send_json(400, {'error': error})
        return self.send_json(*save(doc))

    def log_message(self, *args):
        pass  # no request log: nothing useful in it


if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0', 8080), Handler).serve_forever()
