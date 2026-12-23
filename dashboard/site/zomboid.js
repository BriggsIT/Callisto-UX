// The Zomboid page (#zomboid): runs the Project Zomboid server without SSH. Its API is the zomboid
// container's supervisor (zomboid/supervisor.py), at /api/zomboid/ on this site, behind single sign-on
// from Tailscale or the trusted desktop only. Everything from the server is shown as text (textContent).

const $ = (id) => document.getElementById(id);
const STATUS_MS = 5000;
const CONSOLE_MS = 2500;
const MAX_LINES = 2000;

let timer = 0;
let after = 0; // the last console line shown
let lines = [];
let shownPlayers = '';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function say(text) {
  $('zb-status').textContent = text;
}

// One API call. Returns the JSON answer, or throws an Error whose message is ready to show.
async function api(path, method = 'GET', body = undefined) {
  let res;
  try {
    res = await fetch(`/api/zomboid/${path}`, {
      method,
      cache: 'no-store',
      redirect: 'manual', // a sign-in redirect is a sign-in problem, not a page to follow
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Couldn't reach the server.");
  }
  if (res.type === 'opaqueredirect' || res.status === 401) throw new Error('Your sign-in has expired: reload the page.');
  const json = (res.headers.get('Content-Type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
  // Authelia's refusal is plain text; the API's own answers are JSON.
  $('zb-refused').hidden = !(res.status === 403 && !json);
  if (res.status === 403 && !json) throw new Error('Refused: use Tailscale or the trusted desktop.');
  if (!json) throw new Error(res.status === 502 ? "Can't reach the zomboid container. Is it running?" : `Error ${res.status}.`);
  if (!res.ok) throw new Error(json.error || `Error ${res.status}.`);
  return json;
}

// Runs an action, showing its outcome (or error) in the status line. Returns the answer, or null.
async function act(busy, path, method, body) {
  say(busy);
  try {
    const answer = await api(path, method, body);
    // First line only: a long reply (help, showoptions) would fill the sticky status line; it's all in the reply box.
    say(answer.message || (answer.reply ? `Server: ${answer.reply.trim().split('\n')[0]}` : 'Done.'));
    if (answer.reply !== undefined) showReply(answer.reply);
    return answer;
  } catch (e) {
    say(e.message);
    return null;
  } finally {
    refreshStatus();
  }
}

function showReply(text) {
  $('zb-reply').hidden = false;
  $('zb-reply').textContent = text.trim() || '(no reply)';
}

// Two clicks: the first arms the button for 5 s, as on the Keys page (pop-up confirmations aren't allowed everywhere).
function confirmed(button, question) {
  if (button.dataset.armed) {
    clearTimeout(Number(button.dataset.armed));
    delete button.dataset.armed;
    button.textContent = button.dataset.label;
    return true;
  }
  button.dataset.label = button.textContent;
  button.textContent = question;
  button.dataset.armed = String(setTimeout(() => {
    delete button.dataset.armed;
    button.textContent = button.dataset.label;
  }, 5000));
  return false;
}

function uptime(s) {
  if (!Number.isFinite(s)) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

// ---- status, every 5 s while the page is open

function renderStatus(s) {
  const version = [s.version, s.build && `Steam build ${s.build}`].filter(Boolean).join(', ');
  const rows = [
    ['State', s.message || s.state],
    ['Version', version || 'not installed yet'],
    ['Players', s.players ? `${s.players.length} online` : '—'],
    ['Uptime', uptime(s.uptime)],
    ['Memory', `${s.memory} GB`],
  ];
  $('zb-facts').replaceChildren(...rows.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]));
  $('zb-pending').hidden = !s.pending;

  const running = s.state === 'running';
  $('zb-start').disabled = !['stopped', 'waiting', 'stopping'].includes(s.state);
  $('zb-stop').disabled = s.state === 'stopped' && s.wanted === 'stopped';
  $('zb-restart').disabled = s.state === 'stopped';
  $('zb-save').disabled = !running;

  const select = $('zb-memory');
  if (!select.options.length) {
    select.replaceChildren(...s.memoryChoices.map((gb) => {
      const o = el('option', '', `${gb} GB`);
      o.value = String(gb);
      return o;
    }));
  }
  if (document.activeElement !== select && !select.dataset.dirty) select.value = String(s.memory);

  const names = s.players || [];
  const shown = JSON.stringify([running, names]); // running too: "nobody on" and "stopped" are both []
  if (shown !== shownPlayers) { // only when it changes, so an armed Kick or Ban survives
    shownPlayers = shown;
    $('zb-online').replaceChildren(...(names.length ? names.map(playerItem) : [el('li', 'zb-none', running ? 'Nobody online.' : 'The server isn\'t running.')]));
  }
}

function playerItem(name) {
  const li = el('li', 'zb-player');
  // The group names the player, so the buttons keep their visible text (and "Click again to kick" is announced).
  li.setAttribute('role', 'group');
  li.setAttribute('aria-label', name);
  li.append(el('span', 'zb-name', name));
  for (const [action, label, question, verb] of [['kick', 'Kick', 'Click again to kick', 'Kicking'], ['ban', 'Ban', 'Click again to ban', 'Banning']]) {
    const b = el('button', 'chip small danger', label);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (confirmed(b, question)) act(`${verb} ${name}…`, 'players', 'POST', { action, username: name });
    });
    li.append(b);
  }
  return li;
}

let pollError = '';
async function refreshStatus() {
  try {
    renderStatus(await api('status'));
    if ($('zb-status').textContent === pollError) say(''); // the problem has gone: don't leave its message up
    pollError = '';
  } catch (e) {
    say(pollError = e.message);
  }
}

// ---- console

async function refreshConsole() {
  try {
    const from = after;
    const c = await api(`console?after=${from}`);
    if (!c.lines.length || from !== after) return; // a slower, overlapping poll already added these
    const log = $('zb-log');
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    if (c.first > after + 1 && after) lines.push('…');
    lines = lines.concat(c.lines).slice(-MAX_LINES);
    after = c.next;
    log.textContent = lines.join('\n');
    if (atEnd) log.scrollTop = log.scrollHeight;
  } catch {
    // The status line already says why.
  }
}

function tick() {
  clearTimeout(timer);
  if (location.hash !== '#zomboid' || document.hidden) return;
  refreshConsole();
  timer = setTimeout(tick, CONSOLE_MS);
}

let statusTimer = 0;
function tickStatus() {
  clearTimeout(statusTimer);
  if (location.hash !== '#zomboid' || document.hidden) return;
  refreshStatus();
  statusTimer = setTimeout(tickStatus, STATUS_MS);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && location.hash === '#zomboid') {
    tick();
    tickStatus();
  }
});

// ---- settings and sandbox: one row per setting, typed like its current value

function settingRow(s, i, prefix) {
  const row = el('div', 'zb-setting');
  const id = `${prefix}-${i}`;
  const label = el('label', 'zb-key', s.key);
  label.htmlFor = id;
  const input = el('input');
  input.id = id;
  input.dataset.key = s.key;
  input.dataset.original = s.value;
  if (s.type === 'bool') {
    input.type = 'checkbox';
    input.checked = s.value === 'true';
  } else {
    input.value = s.value;
    input.autocomplete = 'off';
    input.spellcheck = false;
    if (s.type !== 'text') input.inputMode = s.type === 'int' ? 'numeric' : 'decimal';
  }
  input.disabled = s.locked;
  row.append(label, input);
  if (s.locked) row.append(el('p', 'zb-help', 'Fixed by this setup.'));
  else if (s.help) row.append(el('p', 'zb-help', s.help));
  const help = row.querySelector('.zb-help');
  if (help) {
    help.id = `${id}-help`;
    input.setAttribute('aria-describedby', help.id);
  }
  row.dataset.search = `${s.key} ${s.help}`.toLowerCase();
  return row;
}

function changedValues(list) {
  const out = {};
  for (const input of list.querySelectorAll('input[data-key]:not(:disabled)')) {
    const value = input.type === 'checkbox' ? String(input.checked) : input.value;
    if (value !== input.dataset.original) out[input.dataset.key] = value;
  }
  return out;
}

function markSaved(list, values) {
  for (const input of list.querySelectorAll('input[data-key]')) {
    if (input.dataset.key in values) input.dataset.original = values[input.dataset.key];
  }
}

function filter(input, list) {
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    for (const row of list.children) row.hidden = Boolean(q) && !row.dataset.search.includes(q);
  });
}
filter($('zb-settings-filter'), $('zb-settings'));
filter($('zb-sandbox-filter'), $('zb-sandbox'));

async function loadList(path, listId, prefix) {
  const list = $(listId);
  try {
    const answer = await api(path);
    list.replaceChildren(...answer.settings.map((s, i) => settingRow(s, i, prefix)));
    return answer;
  } catch (e) {
    list.replaceChildren(el('p', 'status', e.message));
    return null;
  }
}

async function loadSettings() {
  const answer = await loadList('settings', 'zb-settings', 'zb-set');
  $('zb-password-state').textContent = answer ? (answer.passwordSet ? 'set' : 'none') : 'unknown';
}

async function loadMods() {
  try {
    const m = await api('mods');
    $('zb-workshop').value = m.workshop.join('\n');
    $('zb-mods').value = m.mods.join('\n');
  } catch (e) {
    say(e.message);
  }
}

async function saveList(path, list) {
  const values = changedValues(list);
  if (!Object.keys(values).length) return say('Nothing has changed.');
  if (await act('Saving…', path, 'PUT', { values })) markSaved(list, values);
}

// ---- events

$('zb-start').addEventListener('click', () => act('Starting…', 'control', 'POST', { action: 'start' }));
$('zb-stop').addEventListener('click', (e) => {
  if (confirmed(e.currentTarget, 'Click again to stop')) act('Stopping…', 'control', 'POST', { action: 'stop' });
});
$('zb-restart').addEventListener('click', (e) => {
  if (confirmed(e.currentTarget, 'Click again to restart')) act('Restarting…', 'control', 'POST', { action: 'restart' });
});
$('zb-save').addEventListener('click', () => act('Saving the world…', 'save', 'POST', {}));

$('zb-memory').addEventListener('change', () => {
  $('zb-memory').dataset.dirty = 'yes';
});
$('zb-memory-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await act('Saving…', 'memory', 'PUT', { gb: Number($('zb-memory').value) })) delete $('zb-memory').dataset.dirty;
});

$('zb-message-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await act('Sending…', 'message', 'POST', { text: $('zb-message').value.trim() })) $('zb-message').value = '';
});

$('zb-command-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await act('Running…', 'console', 'POST', { command: $('zb-command').value })) $('zb-command').select();
});

$('zb-adduser-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { action: 'adduser', username: $('zb-new-user').value.trim(), password: $('zb-new-pass').value };
  if (await act('Creating the account…', 'players', 'POST', body)) $('zb-adduser-form').reset();
});

$('zb-player-form').addEventListener('submit', (e) => e.preventDefault());
for (const b of $('zb-player-form').querySelectorAll('button[data-action]')) {
  b.addEventListener('click', () => {
    const username = $('zb-user').value.trim();
    if (!username) {
      say('Type a username first.');
      $('zb-user').focus();
      return;
    }
    const { action } = b.dataset;
    if (['kick', 'ban'].includes(action) && !confirmed(b, `Click again to ${action}`)) return;
    const body = { action, username };
    if (action === 'access') body.level = $('zb-level').value;
    act('Sending…', 'players', 'POST', body);
  });
}

$('zb-password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!$('zb-password').value) return say('Type the new join password first, or choose Remove.');
  if (await act('Saving…', 'settings', 'PUT', { password: $('zb-password').value })) {
    $('zb-password').value = '';
    $('zb-password-state').textContent = 'set';
  }
});
$('zb-password-clear').addEventListener('click', async (e) => {
  if (!confirmed(e.currentTarget, 'Click again to remove')) return;
  if (await act('Saving…', 'settings', 'PUT', { password: '' })) $('zb-password-state').textContent = 'none';
});

$('zb-settings-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveList('settings', $('zb-settings'));
});
$('zb-sandbox-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveList('sandbox', $('zb-sandbox'));
});

const lineList = (text) => text.split('\n').map((x) => x.trim()).filter(Boolean);
$('zb-mods-form').addEventListener('submit', (e) => {
  e.preventDefault();
  act('Saving…', 'mods', 'PUT', { workshop: lineList($('zb-workshop').value), mods: lineList($('zb-mods').value) });
});

// Called by the router whenever #zomboid is shown. Settings are read again each time, so they match the file.
export function showZomboid() {
  window.scrollTo(0, 0); // a long page: start at the top, not where the home page was scrolled to
  say('');
  tick();
  tickStatus();
  $('zb-settings-filter').value = $('zb-sandbox-filter').value = ''; // the lists are reloaded unfiltered
  loadSettings();
  loadList('sandbox', 'zb-sandbox', 'zb-sb');
  loadMods();
}
