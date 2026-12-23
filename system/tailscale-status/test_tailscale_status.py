"""Run: python3 -m unittest discover -s system/tailscale-status"""
import json
import unittest
from datetime import datetime, timezone

from tailscale_status import summarize

NOW = datetime(2026, 12, 6, 19, 30, tzinfo=timezone.utc)

STATUS = {
    'Version': '1.90.6-t1234abcd-gdeadbeef',
    'BackendState': 'Running',
    'Health': [],
    'MagicDNSSuffix': 'tail1234.example.net',
    'CurrentTailnet': {'Name': 'someone@example.com', 'MagicDNSSuffix': 'tail1234.example.net'},
    'ClientVersion': {'RunningLatest': True},
    'Self': {
        'PublicKey': 'nodekey:aaaa', 'ID': 'nSELF', 'HostName': 'myserver', 'DNSName': 'myserver.tail1234.example.net.',
        'OS': 'linux', 'TailscaleIPs': ['100.64.0.1', 'fd7a:115c:a1e0::1'], 'Online': True,
        'PrimaryRoutes': ['192.168.0.10/32'], 'LastSeen': '0001-01-01T00:00:00Z',
    },
    'Peer': {
        'nodekey:bbbb': {
            'PublicKey': 'nodekey:bbbb', 'ID': 'nPHONE', 'HostName': 'localhost', 'DNSName': 'phone.tail1234.example.net.',
            'OS': 'android', 'TailscaleIPs': ['100.101.102.103'], 'Online': True, 'Active': True,
            'CurAddr': '203.0.113.7:41641', 'Addrs': ['203.0.113.7:41641', '10.0.0.5:41641'], 'Relay': 'lhr',
            'RxBytes': 1048576, 'TxBytes': 2048, 'KeyExpiry': '2027-05-01T10:00:00Z',
        },
        'nodekey:cccc': {
            'PublicKey': 'nodekey:cccc', 'ID': 'nLAPTOP', 'HostName': 'laptop', 'DNSName': 'laptop.tail1234.example.net.',
            'OS': 'windows', 'TailscaleIPs': ['100.64.0.9'], 'Online': False, 'Active': False,
            'Relay': 'lhr', 'LastSeen': '2026-12-06T17:00:00Z', 'Expired': True,
        },
        'nodekey:dddd': {
            'DNSName': 'nas.tail1234.example.net.', 'OS': 'linux', 'TailscaleIPs': ['100.64.0.10'],
            'Online': True, 'Active': True, 'Relay': 'ams',
        },
        'nodekey:eeee': {   # a friend's device that myserver is shared with
            'DNSName': 'friend-pc.tail9999.example.net.', 'OS': 'windows', 'TailscaleIPs': ['100.88.1.2'],
            'Online': True, 'Active': True, 'ShareeNode': True,
        },
    },
}


class Summarize(unittest.TestCase):
    def setUp(self):
        self.out = summarize(STATUS, NOW)

    def test_leaves_out_keys_ids_and_public_addresses(self):
        text = json.dumps(self.out)
        for secret in ('nodekey:', 'nPHONE', '203.0.113.7', '10.0.0.5', 'someone@example.com'):
            self.assertNotIn(secret, text)

    def test_connection_wording(self):
        by_name = {p['name']: p for p in self.out['peers']}
        self.assertEqual(by_name['phone']['connection'], 'direct')
        self.assertEqual(by_name['laptop']['connection'], 'idle')
        self.assertEqual(by_name['nas']['connection'], 'relay ams')

    def test_leaves_out_friends_devices(self):
        self.assertNotIn('friend-pc', json.dumps(self.out))

    def test_online_first_then_by_name(self):
        self.assertEqual([p['name'] for p in self.out['peers']], ['nas', 'phone', 'laptop'])

    def test_fields(self):
        self.assertEqual(self.out['version'], '1.90.6')
        self.assertEqual(self.out['tailnet'], 'tail1234.example.net')
        self.assertIsNone(self.out['update'])
        self.assertEqual(self.out['generated'], '2026-12-06T19:30:00Z')
        self.assertEqual(self.out['self']['name'], 'myserver')
        self.assertEqual(self.out['self']['routes'], ['192.168.0.10/32'])
        self.assertIsNone(self.out['self']['lastSeen'])  # Go zero time means never
        laptop = self.out['peers'][-1]
        self.assertTrue(laptop['expired'])
        self.assertEqual(laptop['lastSeen'], '2026-12-06T17:00:00Z')

    def test_update_available(self):
        status = dict(STATUS, ClientVersion={'LatestVersion': '1.92.0', 'UrgentSecurityUpdate': True})
        self.assertEqual(summarize(status, NOW)['update'], {'latest': '1.92.0', 'urgent': True})

    def test_empty_status(self):
        out = summarize({}, NOW)
        self.assertEqual(out['peers'], [])
        self.assertEqual(out['self']['name'], '?')


if __name__ == '__main__':
    unittest.main()
