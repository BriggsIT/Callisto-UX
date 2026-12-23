"""Run: python3 -m unittest discover -s dashboard/keys"""
import base64
import http.client
import json
import os
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer

import keys


def b64(n):
    return base64.b64encode(bytes(n)).decode()


def doc(rev=0):
    return {'v': 1, 'kdf': {'name': 'PBKDF2', 'hash': 'SHA-256', 'iterations': 600000, 'salt': b64(16)}, 'iv': b64(12), 'data': b64(40), 'rev': rev}


class Validate(unittest.TestCase):
    def test_good(self):
        self.assertIsNone(keys.validate(doc()))

    def test_bad_shapes(self):
        cases = [
            dict(doc(), extra=1),
            dict(doc(), v=2),
            dict(doc(), kdf=dict(doc()['kdf'], iterations=1000)),
            dict(doc(), kdf=dict(doc()['kdf'], iterations=True)),
            dict(doc(), kdf=dict(doc()['kdf'], name='scrypt')),
            dict(doc(), iv=b64(16)),
            dict(doc(), iv='not base64!'),
            dict(doc(), data=b64(4)),
            dict(doc(), rev=-1),
            dict(doc(), rev='1'),
            ['not', 'a', 'dict'],
        ]
        for case in cases:
            self.assertIsNotNone(keys.validate(case), case)


class Server(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        keys.DATA = self.tmp.name
        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), keys.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmp.cleanup()

    def request(self, method, body=None, origin=keys.ORIGIN, ctype='application/json'):
        conn = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port)
        headers = {'Content-Type': ctype}
        if origin:
            headers['Origin'] = origin
        conn.request(method, '/api/keys', body=body if body is None or isinstance(body, str) else json.dumps(body), headers=headers)
        res = conn.getresponse()
        return res.status, json.loads(res.read() or b'null')

    def test_save_and_conflict(self):
        self.assertEqual(self.request('GET')[0], 404)
        self.assertEqual(self.request('PUT', doc(rev=0)), (200, {'rev': 1}))
        status, stored = self.request('GET')
        self.assertEqual((status, stored['rev']), (200, 1))
        # A second device still on rev 0 is refused instead of overwriting.
        self.assertEqual(self.request('PUT', doc(rev=0))[0], 409)
        self.assertEqual(self.request('PUT', doc(rev=1)), (200, {'rev': 2}))
        self.assertTrue(os.path.exists(os.path.join(keys.DATA, 'keys.prev.json')))

    def test_refuses_other_sites_and_bad_input(self):
        self.assertEqual(self.request('PUT', doc(), origin='https://evil.example')[0], 403)
        self.assertEqual(self.request('PUT', doc(), origin=None)[0], 403)
        self.assertEqual(self.request('PUT', doc(), ctype='text/plain')[0], 415)
        self.assertEqual(self.request('PUT', dict(doc(), v=9))[0], 400)
        self.assertEqual(self.request('PUT', '[' * 30000 + ']' * 30000)[0], 400)   # too deep for json
        self.assertEqual(self.request('GET')[0], 404)  # nothing was stored


if __name__ == '__main__':
    unittest.main()
