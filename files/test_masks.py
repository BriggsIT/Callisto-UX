"""Run: python3 -m unittest discover -s files"""
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

FILES = Path(__file__).resolve().parent
REPO = FILES.parent
COMPOSE = (FILES / 'compose.yaml').read_text()


def masked():
    files = re.findall(r'- /dev/null:/srv/home/homeserver/(\S+):ro', COMPOSE)
    folders = re.findall(r'^\s+- /srv/home/homeserver/([^\s:]+)(?::mode=0755)?$', COMPOSE, re.M)
    return set(files + folders)


def health_command(root):
    # The folded (>-) CMD-SHELL line from compose.yaml, run against a fake home folder.
    block = re.search(r'- CMD-SHELL\n\s+- >-\n((?:\s{10}.*\n)+)', COMPOSE).group(1)
    cmd = ' '.join(line.strip() for line in block.splitlines())
    return cmd.replace('curl -fs http://localhost/health >/dev/null', 'true').replace('/srv/home', root)


class Masks(unittest.TestCase):
    def test_every_repo_secret_is_masked(self):
        want = set()
        for compose in REPO.glob('*/compose.yaml'):
            text, name = compose.read_text(), compose.parent.name
            if re.search(r'env_file:\s*\.env|\$\{', text):
                want.add(f'{name}/.env')
            if './data:' in text:
                want.add(f'{name}/data')
        # Named secret paths in .gitignore (globs like */data/ are covered above).
        for line in (REPO / '.gitignore').read_text().splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '*' not in line and '/' in line.rstrip('/'):
                want.add(line.rstrip('/'))
        self.assertIn('proxy/.env', want)
        self.assertIn('terminal/keys', want)
        self.assertEqual(want - masked(), set())

    def test_home_is_read_only(self):
        self.assertRegex(COMPOSE, r'- /home/[^/:\s]+:/srv/home:ro\n')

    def test_home_secret_folders_are_masked(self):
        # SSH keys, the gh token and Claude's settings: FileBrowser's own rules don't stop downloads (README.md).
        for name in ('.ssh', '.config', '.claude'):
            self.assertIn(f'- /srv/home/{name}:mode=0755\n', COMPOSE)


class HealthCheck(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name
        home = Path(self.root, 'homeserver')
        # Masked: an empty folder, and a file that isn't a regular file (the real mask is /dev/null).
        for name in ('authelia/data', 'files/data', 'authelia/config', 'proxy'):
            (home / name).mkdir(parents=True)
        for name in ('proxy/.env', 'authelia/config/users_database.yml'):
            os.symlink('/dev/null', home / name)
        self.home = home

    def tearDown(self):
        self.tmp.cleanup()

    def run_check(self):
        return subprocess.run(['sh', '-c', health_command(self.root)], capture_output=True, text=True)

    def test_healthy_when_all_masked(self):
        self.assertEqual(self.run_check().returncode, 0)

    def test_unmasked_env_file(self):
        (self.home / 'proxy/.env').unlink()
        (self.home / 'proxy/.env').write_text('CF_API_TOKEN=x\n')
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn('proxy/.env', result.stdout)

    def test_new_service_env_file(self):
        (self.home / 'newapp').mkdir()
        (self.home / 'newapp/.env').write_text('KEY=x\n')
        self.assertEqual(self.run_check().returncode, 1)

    def test_unmasked_data_folder(self):
        (self.home / 'authelia/data/db.sqlite3').write_text('x')
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn('authelia/data/db.sqlite3', result.stdout)


if __name__ == '__main__':
    unittest.main()
