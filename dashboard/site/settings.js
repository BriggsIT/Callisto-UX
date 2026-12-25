// Settings (#settings, the gear in the top bar): this device's clock, whether a theme change reloads the open apps,
// and the layout, kept as JSON in localStorage "bserver:settings" (parseSettings in stats.js checks what's read).
// The layout is four lists, edited in place on Home (Edit layout): the top bar's links, the parts of Home, the
// server readings and the app tiles. A list's items are its container's children with a data-id. They're moved,
// never rebuilt (an app's frame is in no list), and a hidden one keeps its place in the page with data-off, which
// style.css hides outside edit mode, so the code that fills it in by id still finds it.
import { parseSettings } from './stats.js';

const $ = (id) => document.getElementById(id);
const KEY = 'bserver:settings';
const boxes = {}; // list name -> its container
const known = {}; // list name -> its ids in the page's own order: the default
let snapshot = null; // the settings as they were when Edit layout started; null when not editing

function read() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // storage turned off: the defaults
  }
}

// fresh (Reset): write only this page's settings. Otherwise a list this page hasn't built (apps.json not loaded
// yet, or failed) keeps what's saved.
function save(fresh = false) {
  let old = null;
  try {
    if (!fresh) old = JSON.parse(read());
  } catch {
    // Corrupt: nothing to keep.
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(old?.v === settings.v ? { ...old, ...settings } : settings));
    return true;
  } catch {
    return false;
  }
}

export let settings = parseSettings(read(), known);

// Clock: the time's options per choice ("off" has none), and whether the date follows. Two spans, so a theme can
// style each (style.css: the time over the date). Without seconds it ticks on the minute.
const HHMM = { hour: '2-digit', minute: '2-digit' };
const CLOCKS = {
  full: { time: { ...HHMM, second: '2-digit' }, date: true },
  noseconds: { time: HHMM, date: true },
  time: { time: HHMM },
};
const span = (className, textContent) => Object.assign(document.createElement('span'), { className, textContent });
let clockTimer = 0;
function tick() {
  clearTimeout(clockTimer);
  const clock = $('clock');
  const format = CLOCKS[settings.clock];
  clock.hidden = !format;
  if (!format) return;
  const now = new Date();
  clock.dateTime = now.toISOString();
  const parts = [span('clock-time', now.toLocaleTimeString('en-GB', format.time))];
  if (format.date) parts.push(' ', span('clock-date', now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })));
  clock.replaceChildren(...parts);
  const step = format.time.second ? 1000 : 60000;
  clockTimer = setTimeout(tick, step - (now % step));
}

// Puts a list's items in its order. Outside edit mode hidden items go last: the Creamy themes colour every other
// item by its position, so the visible ones keep their rhythm. Only moves what's out of place.
function arrange(name) {
  const box = boxes[name];
  const { order, off } = settings[name];
  const items = new Map([...box.children].filter((n) => n.dataset.id).map((n) => [n.dataset.id, n]));
  let next = items.values().next().value;
  for (const id of snapshot ? order : [...order.filter((x) => !off.includes(x)), ...off]) {
    const node = items.get(id);
    if (!node) continue;
    node.toggleAttribute('data-off', off.includes(id));
    if (node === next) next = node.nextElementSibling;
    else box.insertBefore(node, next);
  }
}

// app.js registers the top bar's links and the tiles once it has built them from apps.json.
export function register(name, box) {
  boxes[name] = box;
  known[name] = [...box.children].map((n) => n.dataset.id).filter(Boolean);
  settings[name] = parseSettings(read(), { [name]: known[name] })[name];
  arrange(name);
}

const all = (fn) => Object.keys(boxes).forEach(fn);

// Edit layout
const say = (text) => {
  $('edit-status').textContent = text;
};

function button(text, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip small';
  b.textContent = text;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

// Move earlier, move later, show or hide, then keep focus on the button (moving its item drops it) and say what happened.
function move(name, item, label, by, b) {
  const { order } = settings[name];
  const id = item.dataset.id;
  const from = order.indexOf(id);
  const to = from + by;
  if (to < 0 || to >= order.length) return say(`${label} is already ${by < 0 ? 'first' : 'last'}`);
  order.splice(from, 1);
  order.splice(to, 0, id);
  arrange(name);
  b.focus();
  say(`${label} moved to ${to + 1} of ${order.length}`);
}

function hideLabel(b, item, label) {
  const verb = item.hasAttribute('data-off') ? 'Show' : 'Hide';
  b.textContent = verb;
  b.title = `${verb} ${label}`;
  b.setAttribute('aria-label', b.title);
}

function toggle(name, item, label, b) {
  const list = settings[name];
  const id = item.dataset.id;
  list.off = list.off.includes(id) ? list.off.filter((x) => x !== id) : [...list.off, id];
  arrange(name);
  hideLabel(b, item, label);
  say(`${label} ${list.off.includes(id) ? 'hidden' : 'shown'}`);
}

// Drag by the handle, with a mouse, a pen or a finger (touch-action: none on the handle, so the page doesn't
// scroll instead). The item moves live, past the middle of whatever it's dragged over. Listening on the document,
// not with pointer capture: moving the handle in the page releases a capture. Only the pointer that started it counts.
function drag(e, name, item, label) {
  if (e.button !== 0) return;
  e.preventDefault();
  const box = boxes[name];
  const from = settings[name].order.indexOf(item.dataset.id);
  let x = e.clientX;
  let y = e.clientY;
  let raf = 0;
  item.classList.add('dragging');
  const place = () => {
    let over = document.elementFromPoint(x, y);
    while (over && over.parentElement !== box) over = over.parentElement;
    if (!over?.dataset.id || over === item) return;
    const r = over.getBoundingClientRect();
    const mine = item.getBoundingClientRect();
    const sameRow = r.top < mine.bottom && mine.top < r.bottom;
    const after = sameRow ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
    box.insertBefore(item, after ? over.nextElementSibling : over);
  };
  // Near the top (under the edit bar once it sticks) or the bottom, the page scrolls for as long as the pointer stays.
  const edge = () => {
    if (!snapshot) return end();
    const bar = $('edit-bar').getBoundingClientRect();
    const by = y < (bar.top <= 0 ? bar.bottom : 0) + 40 ? -12 : y > innerHeight - 40 ? 12 : 0;
    raf = by ? requestAnimationFrame(edge) : 0;
    if (by) {
      scrollBy(0, by);
      place();
    }
  };
  const onMove = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    if (!snapshot) return end(); // Esc, or leaving Home, mid-drag: Cancel has put everything back
    x = ev.clientX;
    y = ev.clientY;
    place();
    if (!raf) edge();
  };
  const end = () => {
    cancelAnimationFrame(raf);
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    item.classList.remove('dragging');
  };
  const onUp = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    end();
    if (!snapshot) return;
    const order = [...box.children].map((n) => n.dataset.id).filter(Boolean);
    settings[name].order = order;
    const to = order.indexOf(item.dataset.id);
    if (to !== from) say(`${label} moved to ${to + 1} of ${order.length}`);
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}

// An item's controls, in the page's flow (never in a panel's cut corner): a handle, earlier, later, hide.
// Named from the item before they're added (a link in the bar gets its label wrapped, so it can be dimmed).
function addTools(name, item) {
  const label = (item.querySelector('h2, .name, .label > span, :scope > label') || item).textContent.trim(); // the search box: its own label
  const bar = document.createElement('span');
  bar.className = 'edit-tools';
  const grip = document.createElement('span');
  grip.className = 'grip chip small'; // a chip, so every theme colours and sizes it
  grip.title = `Drag ${label}`;
  grip.setAttribute('aria-hidden', 'true'); // the buttons do the same from the keyboard
  grip.addEventListener('pointerdown', (e) => drag(e, name, item, label));
  const hide = button('', '', () => toggle(name, item, label, hide));
  hideLabel(hide, item, label);
  const earlier = button('←', `Move ${label} earlier`, () => move(name, item, label, -1, earlier));
  const later = button('→', `Move ${label} later`, () => move(name, item, label, 1, later));
  bar.append(grip, earlier, later, hide);
  const head = item.querySelector(':scope > h2');
  if (item.matches('#nav > a')) {
    const text = document.createElement('span');
    text.textContent = label;
    item.replaceChildren(text, bar);
  } else if (head) head.after(bar);
  else item.prepend(bar);
}

// Links don't go anywhere while editing: the tiles', the bar's and the cards' (Electricity, and Health's System card, which
// leads to Updates) lose their href (so they can't be clicked, dragged or tabbed to, and a card's no longer covers its
// controls), and the title and the gear are held.
const LINKS = '#nav > a, #apps a, .card-link';

export function startEdit() {
  if (snapshot || !boxes.nav) return; // not until the bar's links and the tiles are built (apps.json)
  snapshot = structuredClone(settings);
  document.body.classList.add('editing');
  $('edit-bar').hidden = false;
  all((name) => {
    for (const item of [...boxes[name].children]) if (item.dataset.id) addTools(name, item);
    arrange(name);
  });
  for (const a of document.querySelectorAll(LINKS)) {
    a.dataset.href = a.getAttribute('href');
    a.removeAttribute('href');
  }
  say('');
  $('edit-done').focus();
}

function stopEdit() {
  snapshot = null;
  say('');
  document.body.classList.remove('editing');
  $('edit-bar').hidden = true;
  for (const bar of document.querySelectorAll('.edit-tools')) bar.remove();
  for (const a of document.querySelectorAll(LINKS)) {
    a.setAttribute('href', a.dataset.href);
    delete a.dataset.href;
  }
  for (const a of $('nav').children) a.textContent = a.textContent; // the label's wrapper (it dims) goes
  all(arrange);
  // Focus was on Done, Cancel or an item's control, now gone: keep it in the bar, beside Settings
  if (document.activeElement === document.body || $('edit-bar').contains(document.activeElement)) $('gear').focus({ preventScroll: true });
}

// Also when leaving Home some other way (the back button): nothing is saved.
export function cancelEdit() {
  if (!snapshot) return;
  settings = snapshot;
  stopEdit();
}

$('edit-cancel').addEventListener('click', cancelEdit);
$('edit-done').addEventListener('click', () => {
  const kept = save();
  stopEdit();
  if (!kept) say("This browser isn't keeping settings (storage is off or full): this layout lasts until you reload.");
});
document.addEventListener('keydown', (e) => {
  if (snapshot && e.key === 'Escape') cancelEdit();
});
document.addEventListener('click', (e) => {
  if (!snapshot || !e.target.closest('.bar a[href]')) return;
  e.preventDefault();
  say('Press Done or Cancel first');
}, true);
document.addEventListener('dragstart', (e) => {
  if (snapshot) e.preventDefault();
});
document.addEventListener('submit', (e) => {
  if (snapshot) e.preventDefault();
}, true);

// The settings page. Nothing is submitted (the CSP allows forms to post only to the search engine): each control
// saves when it changes.
const status = (text) => {
  $('settings-status').textContent = text;
};
const saved = () => status(save() ? 'Saved on this device.' : "This browser isn't keeping settings (storage is off or full): the change lasts until you reload.");

function fill() {
  $('settings-clock').value = settings.clock;
  $('settings-reload').checked = settings.reloadOnTheme;
}

// Called by the router whenever #settings is shown.
export function showSettings() {
  fill();
  status('');
  clearTimeout(resetArmed); // a Reset armed before leaving the page needs two clicks again
  resetArmed = 0;
  $('settings-reset').textContent = 'Reset layout';
}

$('settings-form').addEventListener('submit', (e) => e.preventDefault());
$('settings-clock').addEventListener('change', (e) => {
  settings.clock = e.target.value;
  tick();
  saved();
});
$('settings-reload').addEventListener('change', (e) => {
  settings.reloadOnTheme = e.target.checked;
  saved();
});
$('settings-edit').addEventListener('click', () => {
  addEventListener('hashchange', startEdit, { once: true }); // after the router has shown Home
  location.hash = 'home';
});

let resetArmed = 0;
$('settings-reset').addEventListener('click', () => {
  const b = $('settings-reset');
  // Two clicks: the first arms it for 5 s (as Delete on the Keys page).
  if (!resetArmed) {
    b.textContent = 'Click again to reset';
    resetArmed = setTimeout(() => {
      resetArmed = 0;
      b.textContent = 'Reset layout';
    }, 5000);
    return;
  }
  clearTimeout(resetArmed);
  resetArmed = 0;
  b.textContent = 'Reset layout';
  all((name) => {
    settings[name] = { order: [...known[name]], off: [] };
    arrange(name);
  });
  status(save(true) ? 'Layout reset: the page\'s own order, everything shown.' : "This browser isn't keeping settings (storage is off or full): the layout is reset until you reload.");
});

// Another tab saved: follow it. App frames aren't touched. While this one is editing, its layout waits for Done or
// Cancel: Cancel then goes back to what's saved now, and Done keeps the other tab's clock and reload choice.
addEventListener('storage', (e) => {
  if (e.key !== KEY && e.key !== null) return;
  const latest = parseSettings(read(), known);
  if (snapshot) {
    snapshot = latest;
    Object.assign(settings, { clock: latest.clock, reloadOnTheme: latest.reloadOnTheme });
  } else {
    settings = latest;
    all(arrange);
  }
  tick();
  fill();
});

// As early as the modules run (usually before the first paint; on a slow link Home can show its own order for a
// moment): the clock, and Home's parts and readings in this device's order.
tick();
register('blocks', $('home'));
register('stats', document.querySelector('[data-id="server"] .stats'));
