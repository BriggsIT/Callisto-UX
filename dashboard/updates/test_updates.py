"""Run: python3 -m unittest discover -s dashboard/updates"""
import contextlib
import http.client
import io
import json
import os
import socket
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer

import updates

GOOD = {'origin': updates.ORIGIN, 'site': 'same-origin', 'ctype': 'application/json', 'body': b'{}'}


class Server(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        updates.SPOOL = self.dir.name
        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), updates.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.dir.cleanup()

    def post(self, path, method='POST', **kw):
        kw = {**GOOD, **kw}
        headers = {'Content-Type': kw['ctype'], 'Origin': kw['origin'], 'Sec-Fetch-Site': kw['site'], 'Remote-User': 'yourname',
                   'X-Forwarded-For': '100.101.102.103'}
        headers = {k: v for k, v in headers.items() if v is not None}
        conn = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            conn.request(method, path, body=kw['body'], headers=headers)
            res = conn.getresponse()
            data = res.read()
        conn.close()
        self.printed = out.getvalue()
        return res.status, json.loads(data) if data.startswith(b'{') else None

    def queued(self):
        return sorted(os.listdir(self.dir.name))

    def test_queues_each_job_once(self):
        for job in ('all', 'system', 'apps', 'reboot', 'check'):
            self.assertEqual(self.post(f'/api/updates/{job}'), (202, {'message': 'queued'}))
            self.assertEqual(self.printed, f'{job} queued by yourname from 100.101.102.103\n')
        self.assertEqual(self.post('/api/updates/system'), (409, {'error': 'already queued'}))
        self.assertEqual(self.printed, '')  # one line per accepted job only
        self.assertEqual(self.queued(), ['all', 'apps', 'check', 'reboot', 'system'])
        for job in self.queued():
            self.assertEqual(os.path.getsize(os.path.join(self.dir.name, job)), 0)  # empty: root only looks at the name
        self.assertEqual(self.post('/api/updates/check', body=b'x' * 64)[0], 409)  # 64 bytes is still allowed

    def test_spool_not_writable(self):
        updates.SPOOL = os.path.join(self.dir.name, 'missing')
        self.assertEqual(self.post('/api/updates/check'), (500, {'error': "can't write /run/homeserver-update on the server"}))

    def test_refuses_everything_else(self):
        cases = [
            ('/api/updates/everything', {}, 404),
            ('/api/updates/../system', {}, 404),
            ('/api/updates/system/', {}, 404),
            ('/api/updates/system?x=1', {}, 404),
            ('/api/updates/', {}, 404),
            ('/api/updates/SYSTEM', {}, 404),
            ('/api/%75pdates/system', {}, 404),
            ('/x/api/updates/system', {}, 404),
            ('/api/updates/system', {'origin': 'https://jellyfin.example.com'}, 403),
            ('/api/updates/system', {'origin': 'null'}, 403),
            ('/api/updates/system', {'origin': None}, 403),
            ('/api/updates/system', {'site': 'same-site'}, 403),
            ('/api/updates/system', {'site': 'cross-site'}, 403),
            ('/api/updates/system', {'site': None}, 403),
            ('/api/updates/system', {'ctype': 'text/plain'}, 415),
            ('/api/updates/system', {'ctype': 'application/x-www-form-urlencoded'}, 415),
            ('/api/updates/system', {'ctype': None}, 415),
            ('/api/updates/system', {'body': b'x' * 65}, 413),
        ]
        for path, kw, status in cases:
            with self.subTest(path=path, **{k: str(v)[:20] for k, v in kw.items()}):
                self.assertEqual(self.post(path, **kw)[0], status)
        for method in ('GET', 'PUT', 'DELETE', 'OPTIONS', 'HEAD'):
            with self.subTest(method=method):
                self.assertEqual(self.post('/api/updates/system', method=method)[0], 501)
        self.assertEqual(self.queued(), [])
        self.assertEqual(self.printed, '')

    def test_bad_length(self):
        conn = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port)
        conn.putrequest('POST', '/api/updates/check')
        for k, v in (('Origin', updates.ORIGIN), ('Sec-Fetch-Site', 'same-origin'), ('Content-Type', 'application/json'),
                     ('Content-Length', '-1')):
            conn.putheader(k, v)
        conn.endheaders()
        self.assertEqual(conn.getresponse().status, 413)
        conn.close()
        self.assertEqual(self.queued(), [])


    def test_a_stalled_request_is_dropped(self):
        self.assertLessEqual(updates.Handler.timeout, 30)
        self.addCleanup(setattr, updates.Handler, 'timeout', updates.Handler.timeout)
        updates.Handler.timeout = 0.5  # the same rule, quicker
        with socket.create_connection(('127.0.0.1', self.httpd.server_port)) as s:
            s.sendall(f'POST /api/updates/check HTTP/1.1\r\nHost: x\r\nOrigin: {updates.ORIGIN}\r\nSec-Fetch-Site: same-origin\r\n'
                      'Content-Type: application/json\r\nContent-Length: 64\r\n\r\n'.encode())  # and never the body
            s.settimeout(5)
            self.assertEqual(s.recv(100), b'')  # closed by the server, with no answer
        self.assertEqual(self.queued(), [])


if __name__ == '__main__':
    unittest.main()
