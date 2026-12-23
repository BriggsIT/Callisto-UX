// Run: node --test stremio/web/addon-fetch.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('./addon-fetch.js', import.meta.url), 'utf8');

// Runs addon-fetch.js in a worker-like global whose own fetch records what it was handed.
function load() {
  const calls = [];
  const self = { fetch: (...args) => { calls.push(args); return Promise.resolve('response'); } };
  vm.runInNewContext(source, { self, Request, URL });
  return { fetch: self.fetch, calls };
}

// An add-on settings path: base64 with '/', '+' and '='.
const cfg = 'eyJrZXkiOiJhYmM+/CJ9eA==';
const addon = `https://stream-addon.example.net/${cfg}`;

test('add-on stream requests go to /bserver-addon, path and query unchanged', async () => {
  const { fetch, calls } = load();
  const cases = [
    [`${addon}/stream/series/tt0944947%3A1%3A1.json`, `/bserver-addon/${cfg}/stream/series/tt0944947%3A1%3A1.json`],
    [`${addon}/stream/movie/tt1.json?a=1&b=x%2By`, `/bserver-addon/${cfg}/stream/movie/tt1.json?a=1&b=x%2By`],
    // Escapes in the config stay escaped.
    ['https://stream-addon.example.net/eyJ%2Bab%2Fcd%3D%3D/stream/movie/tt1.json', '/bserver-addon/eyJ%2Bab%2Fcd%3D%3D/stream/movie/tt1.json'],
  ];
  for (const [from] of cases) assert.equal(await fetch(new Request(from)), 'response');
  assert.deepEqual(calls, cases.map(([, to]) => [to]));
});

test('other add-on resources, other hosts and other methods pass through untouched', async () => {
  const { fetch, calls } = load();
  const untouched = [
    `${addon}/manifest.json`,
    `${addon}/catalog/movie/top.json`,
    `${addon}/meta/series/tt0944947.json`,
    'https://other-addon.example.org/stream/movie/tt1.json',
    'https://other.stream-addon.example.net/x/stream/movie/tt1.json',
    'https://stream-addon.example.net.example.org/x/stream/movie/tt1.json',
    'https://stream-addon.example.net:8443/x/stream/movie/tt1.json',
  ];
  for (const url of untouched) await fetch(url);
  await fetch(`${addon}/stream/movie/tt1.json`, { method: 'POST', body: '{"a":1}' });
  await fetch(new Request(`${addon}/stream/movie/tt1.json`, { method: 'HEAD' }));

  assert.deepEqual(calls.map(([request]) => request.url), [...untouched, `${addon}/stream/movie/tt1.json`, `${addon}/stream/movie/tt1.json`]);
  assert.deepEqual(calls.map(([request]) => request.method), [...untouched.map(() => 'GET'), 'POST', 'HEAD']);
  assert.equal(await calls[untouched.length][0].text(), '{"a":1}');
});

test('a bad request rejects instead of throwing', async () => {
  const { fetch } = load();
  await assert.rejects(fetch('not a url'), TypeError);
});
