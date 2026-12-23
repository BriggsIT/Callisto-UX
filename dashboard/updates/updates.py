#!/usr/bin/env python3
"""The Updates page's buttons: queues one of five fixed jobs, nothing else.

POST /api/updates/<job> makes an empty file named <job> in /requests (/run/homeserver-update on the host, a tiny
tmpfs of its own); root's homeserver-update.path then runs that job (system/updates/). Which of the five names it
was is all that ever reaches root. Only the main Caddy can reach this (the 'updates' Docker network), and Caddy and
Authelia allow /api/updates from Tailscale and the trusted desktop only, after two-factor sign-in. Standard library only.
"""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SPOOL = os.environ.get('UPDATES_SPOOL', '/requests')
ORIGIN = os.environ.get('UPDATES_ORIGIN', 'https://example.com')
JOBS = ('all', 'system', 'apps', 'reboot', 'check')
MAX_BODY = 64


def queue(job):
    try:
        os.close(os.open(os.path.join(SPOOL, job), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    except FileExistsError:
        return 409, {'error': 'already queued'}
    except OSError:  # the tmpfs isn't mounted (Docker made a root-owned folder instead): system/updates/README.md
        return 500, {'error': "can't write /run/homeserver-update on the server"}
    return 202, {'message': 'queued'}


class Handler(BaseHTTPRequestHandler):
    server_version = 'updates'
    sys_version = ''
    timeout = 10  # seconds: a request that stalls (a body promised and never sent) can't hold a thread

    def send_json(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # POST only: there's no GET, so nothing here can be read, and no OPTIONS, so no other site gets a preflight answer.
    def do_POST(self):
        job = self.path.removeprefix('/api/updates/')
        if job not in JOBS:
            return self.send_json(404, {'error': 'not found'})
        # Browsers send both on every POST: refuses anything another site, or another app on *.example.com, started.
        if self.headers.get('Origin') != ORIGIN or self.headers.get('Sec-Fetch-Site') != 'same-origin':
            return self.send_json(403, {'error': 'wrong origin'})
        # JSON: another site's request would need a preflight first, which this never answers.
        if self.headers.get_content_type() != 'application/json':
            return self.send_json(415, {'error': 'expected JSON'})
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            return self.send_json(411, {'error': 'length required'})
        if not 0 <= length <= MAX_BODY:
            return self.send_json(413, {'error': 'too large'})
        self.rfile.read(length)  # never used: the job is the path
        status, body = queue(job)
        if status == 202:
            # The one log line (docker logs updates): who asked for what. Caddy sets both headers, replacing any a client sent.
            print(f"{job} queued by {self.headers.get('Remote-User', '?')} from {self.headers.get('X-Forwarded-For', '?')}", flush=True)
        return self.send_json(status, body)

    def log_message(self, *args):
        pass  # no request log: the line above is the record


if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0', 8080), Handler).serve_forever()
