// The Keys page (#keys): entries of labelled fields and notes, encrypted in this browser with a
// passphrase before they reach the server (keys-crypto.js). The server stores one file of ciphertext
// (keys/keys.py). Values are shown as text only (textContent), never as markup.
import { ITERATIONS, newKey, seal, open, openWithKey } from './keys-crypto.js';

const $ = (id) => document.getElementById(id);
const IDLE_MS = 5 * 60 * 1000;
const REVEAL_MS = 20 * 1000;
const CLIPBOARD_MS = 30 * 1000;
const MASK = '••••••••';
const PARTS = ['keys-setup', 'keys-unlock', 'keys-rekey', 'keys-main', 'keys-editor'];

let file = null; // the encrypted file as the server has it (null before the first save)
let unlocked = null; // { key, kdf } while unlocked; the passphrase itself is never kept
let doc = null; // { entries: [...] } while unlocked
let editing = null; // id of the entry in the editor, or 'new'
let idleTimer = 0;
let clipTimer = 0;

const status = (text) => {
  $('keys-status').textContent = text;
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(text, onClick, cls = 'chip small') {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function show(part) {
  for (const id of PARTS) $(id).hidden = id !== part;
  $('keys-actions').hidden = part !== 'keys-main';
}

// Decrypted content is still treated as untrusted input: keep only the expected shape, as strings.
function normalize(d) {
  const entries = Array.isArray(d?.entries) ? d.entries : [];
  return {
    entries: entries.map((e) => ({
      id: String(e?.id ?? crypto.randomUUID()),
      title: String(e?.title ?? ''),
      fields: (Array.isArray(e?.fields) ? e.fields : []).map((f) => ({ label: String(f?.label ?? ''), value: String(f?.value ?? ''), secret: Boolean(f?.secret) })),
      notes: String(e?.notes ?? ''),
      updated: String(e?.updated ?? ''),
    })),
  };
}

// Throws an Error whose message is ready to show.
async function fetchFile() {
  let res;
  try {
    res = await fetch('/api/keys', { cache: 'no-store', redirect: 'manual' }); // a sign-in redirect is a sign-in problem, not a page to follow
  } catch {
    throw new Error("Can't reach the keys store right now. Is the keys container running?");
  }
  if (res.type === 'opaqueredirect' || res.status === 401) throw new Error('You were signed out (an update restarts sign-in): reload the page and sign in again.');
  // 404 with JSON is the store saying "nothing saved yet"; any other failure means it isn't reachable.
  if (res.status === 404 && (res.headers.get('Content-Type') || '').includes('json')) return null;
  if (res.status === 403) throw new Error('The Keys page is for the admins group only (authelia/README.md).'); // keys.py never refuses a read: Authelia does
  if (!res.ok) throw new Error(`Can't reach the keys store right now (error ${res.status}). Is the keys container running?`);
  return res.json();
}

// Returns 'ok', 'conflict' (another device saved first: reloaded) or 'error' (nothing changed).
async function save() {
  let res;
  const sealed = await seal(doc, unlocked, file ? file.rev : 0);
  try {
    res = await fetch('/api/keys', { method: 'PUT', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sealed) });
  } catch {
    status("Couldn't reach the server, so nothing was saved. Your change is still on screen: try again.");
    return 'error';
  }
  if (res.type === 'opaqueredirect' || res.status === 401) {
    status('You were signed out, so nothing was saved. Sign in again in another tab, then save here again: your change is still on screen.');
    return 'error';
  }
  if (res.status === 409) return (await reloadAfterConflict()) ? 'conflict' : 'error';
  if (!res.ok) {
    status(`Couldn't save (error ${res.status}), so nothing was saved. Try again.`);
    return 'error';
  }
  file = { ...sealed, rev: (await res.json()).rev };
  status('Saved.');
  return 'ok';
}

// Another device saved first. Returns false (nothing changed here) if its copy can't be loaded.
async function reloadAfterConflict() {
  let latest;
  try {
    latest = await fetchFile();
    if (latest && latest.kdf.salt === unlocked.kdf.salt) {
      doc = normalize(await openWithKey(latest, unlocked.key));
      file = latest;
      renderList();
      // Keep the editor and what was typed in it: saving again puts the change on top of the reloaded copy.
      if (editing && editing !== 'new' && !doc.entries.some((x) => x.id === editing)) editing = 'new';
      show(editing ? 'keys-editor' : 'keys-main');
      status('This was changed on another device, so it has been reloaded. Your change is still on screen: save (or delete) it again.');
      return true;
    }
  } catch {
    status("Another device saved first, and its copy couldn't be loaded. Your change is still on screen: try again.");
    return false;
  }
  file = latest;
  lock('This was changed on another device, with a different passphrase. Unlock again.');
  return true;
}

function lock(message = '') {
  unlocked = null;
  doc = null;
  editing = null;
  clearTimeout(idleTimer);
  $('keys-list').replaceChildren();
  $('ed-fields').replaceChildren();
  $('keys-editor').reset();
  $('keys-search').value = '';
  show(file ? 'keys-unlock' : 'keys-setup');
  status(message);
}

let lastActive = 0;
function resetIdle() {
  clearTimeout(idleTimer);
  lastActive = Date.now();
  if (unlocked) idleTimer = setTimeout(() => lock('Locked after 5 idle minutes.'), IDLE_MS);
}
// Timers don't run while the device sleeps or the page sits in the back/forward cache, so also check the
// clock, before counting any activity (else the first tap after a night asleep restarts the 5 minutes).
function lockIfIdle() {
  if (unlocked && Date.now() - lastActive >= IDLE_MS) lock('Locked after 5 idle minutes.');
}
for (const ev of ['pointerdown', 'keydown', 'scroll']) {
  document.addEventListener(ev, () => {
    lockIfIdle();
    resetIdle();
  }, { passive: true });
}
for (const ev of ['visibilitychange', 'pageshow']) window.addEventListener(ev, lockIfIdle);
setInterval(lockIfIdle, 15_000);

// Browsers only let a page write the clipboard while it's focused (Chrome) or during a click or key
// press (Firefox, Safari), so a clear the timer couldn't do is retried on the next click or key here.
let clipPending = false;
function clearClipboard() {
  navigator.clipboard.writeText('').then(() => {
    clipPending = false;
  }, () => {
    clipPending = true;
  });
}
for (const ev of ['click', 'keydown']) document.addEventListener(ev, () => clipPending && clearClipboard());

async function copy(text) {
  clipPending = false; // before the await: the Copy click itself must not trigger the retry above
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    status("Couldn't copy: the browser refused.");
    return;
  }
  status('Copied. Cleared from the clipboard after 30 s, or the next time you click here if the browser blocks that.');
  clearTimeout(clipTimer);
  clipTimer = setTimeout(clearClipboard, CLIPBOARD_MS);
}

function fieldRow(f) {
  const row = el('div', 'key-field');
  const value = el('span', 'key-value', f.secret ? MASK : f.value);
  const actions = el('span', 'key-actions');
  if (f.secret) {
    let shown = false;
    let timer = 0;
    const reveal = button('Reveal', () => {
      shown = !shown;
      clearTimeout(timer);
      value.textContent = shown ? f.value : MASK;
      reveal.textContent = shown ? 'Hide' : 'Reveal';
      if (shown) timer = setTimeout(() => reveal.click(), REVEAL_MS);
    });
    actions.append(reveal);
  }
  actions.append(button('Copy', () => copy(f.value)));
  row.append(el('span', 'key-label', f.label || 'Value'), value, actions);
  return row;
}

function entryCard(entry) {
  const li = el('li', 'key-card');
  const head = el('div', 'key-head');
  head.append(el('span', 'key-title', entry.title || 'Untitled'), button('Edit', () => openEditor(entry.id)));
  li.append(head, ...entry.fields.map(fieldRow));
  if (entry.notes) li.append(el('p', 'key-notes', entry.notes));
  return li;
}

function renderList() {
  const q = $('keys-search').value.trim().toLowerCase();
  // Search titles, labels, notes and non-secret values; never secret values.
  const matches = (e) => !q || [e.title, e.notes, ...e.fields.flatMap((f) => (f.secret ? [f.label] : [f.label, f.value]))].some((t) => t.toLowerCase().includes(q));
  const entries = doc.entries.filter(matches).sort((a, b) => a.title.localeCompare(b.title));
  $('keys-list').replaceChildren(...entries.map(entryCard));
  $('keys-empty').hidden = doc.entries.length > 0;
}

function editRow(f = { label: '', value: '', secret: false }) {
  const row = el('div', 'ed-row');
  const label = el('input', 'ed-label');
  label.value = f.label;
  label.placeholder = 'Label';
  label.setAttribute('aria-label', 'Field label');
  const value = el('input', 'ed-value');
  value.value = f.value;
  value.placeholder = 'Value';
  value.type = f.secret ? 'password' : 'text';
  value.autocomplete = 'off';
  value.setAttribute('aria-label', 'Field value');
  const secretLabel = el('label', 'ed-secret');
  const secret = el('input');
  secret.type = 'checkbox';
  secret.checked = f.secret;
  secret.addEventListener('change', () => {
    value.type = secret.checked ? 'password' : 'text';
  });
  secretLabel.append(secret, ' Secret');
  row.append(label, value, secretLabel, button('Remove', () => row.remove()));
  return row;
}

function openEditor(id) {
  editing = id;
  const entry = id === 'new'
    ? { title: '', notes: '', fields: [{ label: 'Username', value: '', secret: false }, { label: 'Password', value: '', secret: true }] }
    : doc.entries.find((e) => e.id === id);
  $('ed-title').value = entry.title;
  $('ed-notes').value = entry.notes;
  $('ed-fields').replaceChildren(...entry.fields.map(editRow));
  $('ed-delete').hidden = id === 'new';
  clearTimeout(deleteArmed); // a Delete armed in another entry's editor must not carry over
  deleteArmed = 0;
  $('ed-delete').textContent = 'Delete';
  show('keys-editor');
  status('');
  $('ed-title').focus();
}

// One save at a time: a second click while the first is on its way would be refused as "changed on another device".
let saving = false;
async function commit(entries, done) {
  if (saving) return status('Still saving the last change: try again in a moment.');
  saving = true;
  const before = doc.entries;
  doc.entries = entries;
  status('Saving…');
  const result = await save().finally(() => {
    saving = false;
  });
  if (result === 'error') doc.entries = before;
  if (result === 'ok') {
    editing = null;
    renderList();
    show('keys-main');
    status(done);
  }
}

// ---- events

$('keys-setup').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pass = $('setup-pass').value;
  if (pass !== $('setup-pass2').value) return status("The two passphrases don't match.");
  status('Creating…');
  unlocked = await newKey(pass);
  doc = { entries: [] };
  $('keys-setup').reset();
  const result = await save();
  if (result === 'ok') {
    renderList();
    show('keys-main');
    resetIdle();
    status('Created. Nothing is saved anywhere readable: only you can unlock this.');
  } else if (result === 'error') {
    unlocked = null;
    doc = null;
  }
});

$('keys-unlock').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pass = $('unlock-pass').value;
  $('keys-unlock').reset();
  status('Unlocking…');
  try {
    file = (await fetchFile()) ?? file;
  } catch (err) {
    status(err.message);
    return;
  }
  try {
    const opened = await open(file, pass);
    doc = normalize(opened.doc);
    // A file saved with fewer rounds than today's setting gets a fresh, stronger key on its next save.
    unlocked = file.kdf.iterations < ITERATIONS ? await newKey(pass) : opened.unlocked;
  } catch {
    status("Wrong passphrase, or the saved file couldn't be read.");
    return;
  }
  renderList();
  show('keys-main');
  resetIdle();
  status('');
});

$('keys-rekey').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pass = $('rekey-pass').value;
  if (pass !== $('rekey-pass2').value) return status("The two passphrases don't match.");
  const previous = unlocked;
  unlocked = await newKey(pass);
  $('keys-rekey').reset();
  const result = await save();
  if (result === 'ok') {
    show('keys-main');
    status('Passphrase changed.');
  } else if (result === 'error') {
    unlocked = previous;
  } else if (result === 'conflict') {
    status('Another device saved first, so the passphrase was NOT changed. Unlock with your current passphrase, then change it again.');
  }
});

$('keys-editor').addEventListener('submit', (e) => {
  e.preventDefault();
  try {
    // Only the page's own rows: a password manager can add elements of its own in here.
    const fields = [...$('ed-fields').querySelectorAll('.ed-row')]
      .map((row) => ({ label: row.querySelector('.ed-label').value.trim(), value: row.querySelector('.ed-value').value, secret: row.querySelector('.ed-secret input').checked }))
      .filter((f) => f.label || f.value);
    const entry = { id: editing === 'new' ? crypto.randomUUID() : editing, title: $('ed-title').value.trim(), fields, notes: $('ed-notes').value, updated: new Date().toISOString() };
    commit(editing === 'new' ? [...doc.entries, entry] : doc.entries.map((x) => (x.id === editing ? entry : x)), 'Saved.');
  } catch (err) {
    // Never fail silently: a message on screen says what went wrong without opening DevTools.
    console.error(err);
    status(`Couldn't save, so nothing was saved: ${err.message}. Your change is still on screen.`);
  }
});

let deleteArmed = 0;
$('ed-delete').addEventListener('click', () => {
  // Two clicks: the first arms it for 5 s (pop-up confirmations aren't allowed everywhere).
  if (!deleteArmed) {
    $('ed-delete').textContent = 'Click again to delete';
    deleteArmed = setTimeout(() => {
      deleteArmed = 0;
      $('ed-delete').textContent = 'Delete';
    }, 5000);
    return;
  }
  clearTimeout(deleteArmed);
  deleteArmed = 0;
  commit(doc.entries.filter((x) => x.id !== editing), 'Deleted.');
});

$('ed-add').addEventListener('click', () => $('ed-fields').append(editRow()));
$('ed-cancel').addEventListener('click', () => {
  editing = null;
  show('keys-main');
  status('');
});
$('keys-new').addEventListener('click', () => openEditor('new'));
$('keys-change').addEventListener('click', () => {
  show('keys-rekey');
  status('');
  $('rekey-pass').focus();
});
$('rekey-cancel').addEventListener('click', () => show('keys-main'));
$('keys-lock').addEventListener('click', () => lock('Locked.'));
$('keys-search').addEventListener('input', () => doc && renderList());

// Called by the router whenever #keys is shown.
export async function showKeys() {
  lockIfIdle(); // resetIdle() below counts as activity, so check the clock first
  if (unlocked) {
    resetIdle();
    return;
  }
  try {
    file = await fetchFile();
  } catch (err) {
    show(null);
    status(err.message);
    return;
  }
  show(file ? 'keys-unlock' : 'keys-setup');
  status('');
  $(file ? 'unlock-pass' : 'setup-pass').focus();
}
