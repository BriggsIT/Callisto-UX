// Encryption for the Keys page. It all happens in the browser: the server only stores the result.
// PBKDF2-SHA-256 (600,000 rounds) turns the passphrase into an AES-256-GCM key; every save gets a
// fresh random IV. AES-GCM also detects a wrong passphrase or an altered file: decrypting throws.
const enc = new TextEncoder();
const dec = new TextDecoder();
const AAD = enc.encode('bserver-keys-v1'); // binds the ciphertext to this format

export const ITERATIONS = 600_000;

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function deriveKey(passphrase, salt, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// A key with a fresh salt: for a new passphrase, a changed one, or upgrading an old file.
export async function newKey(passphrase, iterations = ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(passphrase, salt, iterations), kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toB64(salt) } };
}

// The file the server stores: { v, kdf, iv, data, rev }. rev is the server's version counter.
export async function seal(doc, unlocked, rev) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, unlocked.key, enc.encode(JSON.stringify(doc)));
  return { v: 1, kdf: unlocked.kdf, iv: toB64(iv), data: toB64(new Uint8Array(data)), rev };
}

export async function openWithKey(file, key) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv), additionalData: AAD }, key, fromB64(file.data));
  return JSON.parse(dec.decode(plain));
}

// Throws on a wrong passphrase or an altered file.
export async function open(file, passphrase) {
  const key = await deriveKey(passphrase, fromB64(file.kdf.salt), file.kdf.iterations);
  return { doc: await openWithKey(file, key), unlocked: { key, kdf: file.kdf } };
}
