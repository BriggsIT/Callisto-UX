// Run: node --test dashboard/keys-crypto.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newKey, seal, open, openWithKey, toB64, fromB64, ITERATIONS } from './site/keys-crypto.js';

const doc = { entries: [{ id: 'a', title: 'Cloudflare', fields: [{ label: 'Password', value: 'correct horse', secret: true }], notes: '' }] };

test('round trip with the real iteration count', async () => {
  const unlocked = await newKey('a long passphrase here');
  assert.equal(unlocked.kdf.iterations, ITERATIONS);
  const file = await seal(doc, unlocked, 3);
  assert.equal(file.rev, 3);
  assert.ok(!JSON.stringify(file).includes('correct horse'), 'plaintext must not appear in the file');
  const { doc: back } = await open(file, 'a long passphrase here');
  assert.deepEqual(back, doc);
});

test('wrong passphrase is rejected', async () => {
  const file = await seal(doc, await newKey('right passphrase', 1000), 0);
  await assert.rejects(open(file, 'wrong passphrase'));
});

test('an altered file is rejected', async () => {
  const unlocked = await newKey('passphrase', 1000);
  const file = await seal(doc, unlocked, 0);
  const bytes = fromB64(file.data);
  bytes[0] ^= 1;
  await assert.rejects(openWithKey({ ...file, data: toB64(bytes) }, unlocked.key));
});

test('every save uses a fresh IV', async () => {
  const unlocked = await newKey('passphrase', 1000);
  const a = await seal(doc, unlocked, 0);
  const b = await seal(doc, unlocked, 0);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.data, b.data);
});

test('base64 handles large documents', async () => {
  const big = new Uint8Array(1_500_000).map((_, i) => i % 251);
  assert.deepEqual(fromB64(toB64(big)), big);
});
