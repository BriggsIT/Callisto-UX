import {
  mainDisk, formatBytes, safeUrl, clampPercent, timeAgo, daysUntil, embedId, shortUptime,
  containerLevel, appHealth, backupOverdue, healthProblems, mediaWarn, CERT_WARN_DAYS, HOT, edgeDirection,
} from './stats.js';
// First: settings.js runs the clock and puts Home's parts in this device's order, as early as a module can (see index.html).
import { settings, register, cancelEdit, showSettings } from './settings.js';
import { showKeys } from './keys.js';
import { showZomboid } from './zomboid.js';
import { showEnergy } from './energy.js';
import { showUpdates } from './updates.js';

const $ = (id) => document.getElementById(id);

// Server stats: Glances, reached through this site's /api/ (see ../Caddyfile)
// The last good readings, for the offline page (offline.js) to show when the server is unreachable.
function remember(part) {
  try {
    const last = JSON.parse(localStorage.getItem('bserver:last') || '{}');
    localStorage.setItem('bserver:last', JSON.stringify({ ...last, ...part, at: new Date().toISOString() }));
  } catch {
    // Private browsing or storage full: the offline page just shows less.
  }
}

// After an update restarts sign-in, every /api/ answer is a redirect to the sign-in page: say so, not "unavailable".
const SIGNED_OUT = 'You were signed out (an update restarts sign-in): reload the page and sign in again.';
async function api(path) {
  const res = await fetch(`/api/${path}`, { cache: 'no-store', redirect: 'manual' });
  if (res.type === 'opaqueredirect' || res.status === 401) throw new Error(SIGNED_OUT);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

function setStat(name, percent, detail = '') {
  const p = clampPercent(percent);
  const meter = $(`${name}-meter`);
  meter.firstElementChild.style.clipPath = p === null ? '' : `inset(0 ${100 - p}% 0 0)`;
  meter.classList.toggle('hot', p !== null && p >= 85);
  if (p === null) meter.removeAttribute('aria-valuenow');
  else meter.setAttribute('aria-valuenow', Math.round(p));
  $(`${name}-value`).textContent = p === null ? '—' : `${Math.round(p)}%`;
  const d = $(`${name}-detail`);
  if (d) d.textContent = detail;
}

async function refreshStats() {
  try {
    const [cpu, mem, fs, uptime] = await Promise.all([api('cpu'), api('mem'), api('fs'), api('uptime')]);
    setStat('cpu', cpu.total);
    setStat('mem', mem.percent, `${formatBytes(mem.used)} of ${formatBytes(mem.total)}`);
    const disk = mainDisk(fs);
    setStat('disk', disk?.percent, disk ? `${formatBytes(disk.used)} of ${formatBytes(disk.size)}` : '');
    $('uptime').textContent = typeof uptime === 'string' ? shortUptime(uptime) : '—';
    $('stats-status').textContent = '';
    remember({ cpu: $('cpu-value').textContent, mem: $('mem-value').textContent, disk: $('disk-value').textContent, uptime: $('uptime').textContent });
  } catch (err) {
    $('stats-status').textContent = err.message === SIGNED_OUT ? SIGNED_OUT : 'Server stats are unavailable right now.';
  }
}
refreshStats();
setInterval(refreshStats, 5000);

// Apps: one tile per entry in apps.json. Apps with "embed": true open inside the dashboard at #<id>;
// the rest open in a new tab.
let apps = [];
const frames = new Map(); // id -> iframe; kept after first open so switching back is instant
// clipboard-read for the terminal only: Chrome hands the dashboard's clipboard grant to every frame that's allowed it.
const FRAME_ALLOW = 'clipboard-read https://term.example.com; clipboard-write; publickey-credentials-get *; publickey-credentials-create *; fullscreen';

const layoutId = (app) => (typeof app.id === 'string' && app.id) || safeUrl(app.url); // a tile's id in the layout settings

function appTile(app) {
  const href = safeUrl(app?.url);
  if (!href || !app.name) return null;

  const icon = document.createElement('span');
  icon.className = 'icon';
  icon.setAttribute('aria-hidden', 'true');
  if (app.icon && /[./]/.test(app.icon)) {
    const img = new Image();
    img.src = app.icon;
    img.alt = '';
    icon.append(img);
  } else {
    icon.textContent = app.icon || app.name[0].toUpperCase();
  }

  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = app.name;

  const a = document.createElement('a');
  a.className = 'tile';
  const id = embedId(app);
  if (id) {
    a.href = `#${id}`;
  } else {
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
  }
  a.append(icon, name);
  if (app.description) {
    const desc = document.createElement('span');
    desc.className = 'desc';
    desc.textContent = app.description;
    a.append(desc);
  }

  const li = document.createElement('li');
  li.dataset.id = layoutId(app);
  li.append(a);

  // Status dot for the app's containers (filled in by paintTiles from the health file).
  const names = Array.isArray(app.containers) ? app.containers.filter((n) => typeof n === 'string' && n) : [];
  if (names.length) {
    li.dataset.containers = names.join(' ');
    const led = el('span', 'led');
    led.setAttribute('aria-hidden', 'true');
    name.append(led);
    a.append(el('span', 'tile-health'));
  }
  return li;
}

function navLink(id, label) {
  const a = document.createElement('a');
  a.className = 'chip';
  a.href = `#${id}`;
  a.dataset.id = id;
  a.textContent = label;
  return a;
}

// The dashboard's own pages, by id: title and what to run when shown. An apps.json entry with the same
// id and "embed": true gives one a tile and a nav link, and it opens here instead of in a frame.
const PAGES = new Map([['keys', ['Keys', showKeys]], ['zomboid', ['Zomboid', showZomboid]], ['energy', ['Energy', showEnergy]], ['updates', ['Updates', showUpdates]], ['settings', ['Settings', showSettings]]]);
const siteName = () => 'Callisto';

const viewOf = (id) => (PAGES.has(id) ? id : apps.some((x) => embedId(x) === id) ? 'app' : 'home');
let current = 'home'; // the view showing now

// Links that don't fit their row scroll sideways: bring the current one into view (an app opened from its tile, or a
// theme change, which gives the links new widths)
function revealCurrent() {
  const nav = $('nav'), cur = nav.querySelector('[aria-current]');
  if (cur && nav.scrollWidth > nav.clientWidth) {
    const n = nav.getBoundingClientRect(), c = cur.getBoundingClientRect();
    const pad = Math.min(32, Math.max(0, (n.width - c.width) / 2)); // past the fade some themes give the edge, never past the link itself
    if (c.left < n.left) nav.scrollLeft -= n.left - c.left + pad;
    else if (c.right > n.right) nav.scrollLeft += Math.min(c.right - n.right + pad, c.left - n.left); // a link wider than the row: its start
  }
}

// With a mouse (a finger swipes), resting it just past either end of a row that scrolls (on a desktop, the space between
// the last link and the clock; edgeDirection) scrolls it that way, with a faint arrow (style.css), to the end or until
// the mouse moves off. Reduced motion: a step at a time.
let going = 0, frame = 0, wait = 0;
function scrollToward(dir) {
  const nav = $('nav'), row = nav.parentElement;
  if (dir === going) return;
  going = dir;
  cancelAnimationFrame(frame);
  clearTimeout(wait);
  if (!dir) return delete row.dataset.go;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = 0, next = 0;
  const step = (t) => {
    const max = nav.scrollWidth - nav.clientWidth;
    if (dir > 0 ? nav.scrollLeft >= max - 1 : nav.scrollLeft <= 1) return scrollToward(0);
    if (!reduced) nav.scrollLeft += dir * Math.max(1, 0.4 * Math.min(t - last, 50)); // 400 px a second
    else if (t >= next) { nav.scrollLeft += dir * nav.clientWidth * 0.6; next = t + 700; }
    last = t;
    frame = requestAnimationFrame(step);
  };
  wait = setTimeout(() => { // a mouse only passing through (to the theme picker) doesn't move the row
    row.dataset.go = dir;
    row.style.setProperty('--nav-row', `${nav.clientHeight}px`); // the arrow centres on the links, not on their scrollbar
    last = performance.now();
    frame = requestAnimationFrame(step);
  }, 150);
}
const bar = document.querySelector('.bar');
bar.addEventListener('pointermove', (e) => {
  const nav = $('nav'), n = nav.getBoundingClientRect();
  const onRow = e.pointerType !== 'touch' && e.clientY >= n.top && e.clientY <= n.bottom && !e.target.closest('.bar-tools');
  scrollToward(onRow ? edgeDirection(e.clientX, n.left, n.right, nav.scrollLeft, nav.scrollWidth - nav.clientWidth) : 0);
});
bar.addEventListener('pointerleave', () => scrollToward(0));
// A link reached with the keyboard comes fully into view, clear of the arrows' fade (#nav's scroll-padding); the browser's own
// scrolling leaves a link that's mostly in view as it is.
$('nav').addEventListener('focusin', (e) => e.target.matches(':focus-visible') && e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }));

function showRoute() {
  const id = location.hash.slice(1);
  const app = apps.find((x) => embedId(x) === id);
  const view = viewOf(id);
  current = view;
  document.body.classList.toggle('app-mode', view === 'app');
  $('home').hidden = view !== 'home';
  for (const page of PAGES.keys()) $(`${page}-view`).hidden = view !== page;
  $('app-view').hidden = view !== 'app';
  if (view !== 'home') cancelEdit();
  for (const link of [...$('nav').children, $('gear')]) {
    if (link.dataset.id === (view === 'home' ? 'home' : id)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  revealCurrent();
  // Inactive frames stay full size, just invisible: a terminal hidden with display:none could see a
  // zero-sized window and shrink tmux and Claude to a sliver.
  for (const [fid, frame] of frames) frame.classList.toggle('inactive', fid !== id);
  if (PAGES.has(view)) {
    const [title, show] = PAGES.get(view);
    document.title = `${title} · ${siteName()}`;
    show();
    return;
  }
  if (view === 'home') {
    document.title = siteName();
    return;
  }

  document.title = `${app.name} · ${siteName()}`;
  $('app-title').textContent = app.name;
  $('app-open').href = safeUrl(app.url);
  let frame = frames.get(id);
  if (!frame) {
    frame = document.createElement('iframe');
    frame.title = app.name;
    frame.allow = FRAME_ALLOW;
    frame.addEventListener('load', () => {
      frame.dataset.loaded = 'yes';
      if (location.hash.slice(1) === id) {
        $('app-loading').hidden = true;
        frame.focus(); // so you can type straight away (an app can't always take focus itself from inside a frame)
      }
    });
    frame.src = safeUrl(app.url);
    frames.set(id, frame);
    $('frames').append(frame);
  }
  $('app-loading').hidden = frame.dataset.loaded === 'yes';
  if (frame.dataset.loaded === 'yes') frame.focus();
}

$('app-reload').addEventListener('click', () => {
  const frame = frames.get(location.hash.slice(1));
  if (!frame) return;
  frame.dataset.loaded = '';
  $('app-loading').hidden = false;
  frame.src = frame.src; // cross-origin frames can't be told to reload; setting src again does it
});

// A new theme (theme.js): every app open in the dashboard loads again with it, from its start page, unless this
// device's settings say not to (then each keeps the old look until its Reload button).
// No "Connecting": an app that asks before leaving (Files uploading, an unsaved Vault edit) may be kept, and then never fires load.
addEventListener('bserver-theme', () => settings.reloadOnTheme && frames.forEach((frame) => { frame.src = frame.src; }));
// Once the theme's font and the links' widths are in: after a theme change, and after the first load
const revealOnceFontsAreIn = () => document.fonts.ready.then(() => requestAnimationFrame(revealCurrent));
addEventListener('bserver-theme', revealOnceFontsAreIn);

async function loadApps() {
  let loaded = false;
  try {
    const res = await fetch('apps.json', { cache: 'no-store' });
    const list = await res.json();
    // "home", "keys", "energy", "updates" and "settings" are the dashboard's own views, so no app may use them as its id.
    // ("zomboid" may: its entry is the tile for the Zomboid page, see PAGES.)
    apps = (Array.isArray(list) ? list : []).filter((x) => safeUrl(x?.url) && x.name && !['home', 'keys', 'energy', 'updates', 'settings'].includes(x.id))
      .filter((x, i, all) => all.findIndex((y) => layoutId(y) === layoutId(x)) === i); // one app per id: the first, as routing
    loaded = true;
  } catch {
    // Shown as "no apps yet" below.
  }
  const tiles = apps.map(appTile).filter(Boolean);
  $('apps').replaceChildren(...tiles);
  $('apps-empty').hidden = tiles.length > 0;
  paintTiles();
  if (loaded) register('tiles', $('apps')); // not when apps.json failed: a save would forget every tile's place
  $('nav').replaceChildren(navLink('home', 'Home'), navLink('keys', 'Keys'), ...apps.filter(embedId).map((x) => navLink(embedId(x), x.name)));
  if (loaded) register('nav', $('nav'));
  // Settings lists every page and app, so one hidden from the bar or Home is still a click away.
  $('settings-links').replaceChildren(
    navLink('home', 'Home'),
    ...[...PAGES].map(([id, [title]]) => navLink(id, title)),
    ...apps.filter((x) => !PAGES.has(embedId(x))).map((x) => (embedId(x) ? navLink(embedId(x), x.name)
      : Object.assign(document.createElement('a'), { className: 'chip', href: safeUrl(x.url), target: '_blank', rel: 'noopener', textContent: x.name }))),
  );
  showRoute();
  revealOnceFontsAreIn();
}
// Home's Electricity card grows into the Energy page, and the page shrinks back into it (style.css names the two
// while it runs). Without the View Transitions API, or with reduced motion, the page just switches. The page opens
// at its top, and Home comes back where it was.
let homeY = 0;
// Each Energy page entry in the history remembers whether Home came just before it, so its Back link can go back.
if (location.hash === '#energy' && !history.state) history.replaceState({ fromHome: false }, ''); // opened directly
window.addEventListener('hashchange', () => {
  const to = viewOf(location.hash.slice(1));
  if (to === 'energy' && !history.state) history.replaceState({ fromHome: current === 'home' }, ''); // a new entry
  const pair = [current, to].sort().join();
  if (pair !== 'energy,home') return showRoute();
  if (to === 'energy') homeY = scrollY;
  const go = () => {
    showRoute();
    scrollTo(0, to === 'energy' ? 0 : homeY);
  };
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return go();
  document.documentElement.classList.add('energy-transition');
  document.startViewTransition(go).finished.finally(() => document.documentElement.classList.remove('energy-transition'));
});
$('energy-back').addEventListener('click', (e) => {
  if (!history.state?.fromHome) return; // opened some other way: an ordinary link to #home
  e.preventDefault();
  history.back();
});
loadApps();

// Tailscale: a trimmed `tailscale status`, rewritten by the host every 30 s (system/tailscale-status/)
const STALE_MS = 2 * 60 * 1000;
const ROUTE = '192.168.0.10/32'; // the route that makes example.com work away from home

// The visitor's own address (main Caddy's X-Forwarded-For), to spot "you" among the devices.
const clientIp = fetch('/api/client', { cache: 'no-store' })
  .then((r) => (r.ok ? r.text() : ''))
  .then((t) => t.trim())
  .catch(() => '');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function deviceItem(d, tag) {
  const li = el('li', d.online ? 'device online' : 'device');
  const head = el('div', 'device-head');
  const dot = el('span', 'dot');
  dot.setAttribute('aria-hidden', 'true');
  head.append(dot, el('span', 'device-name', d.name));
  if (tag) head.append(el('span', 'tag', tag));
  li.append(head);

  let state = 'online';
  if (!d.online) state = d.lastSeen ? `offline, seen ${timeAgo(d.lastSeen)}` : 'offline';
  else if (d.connection) state = `online, ${d.connection}`;
  const meta = el('div', 'device-meta');
  for (const part of [state, d.os, d.ips?.[0]].filter(Boolean)) meta.append(el('span', '', part));
  li.append(meta);

  // Traffic as seen by the server, since tailscaled last started.
  if (d.online && d.connection && d.connection !== 'idle' && (d.rx || d.tx)) {
    li.append(el('div', 'device-meta', `${formatBytes(d.rx)} in, ${formatBytes(d.tx)} out`));
  }

  const days = daysUntil(d.keyExpiry);
  if (d.expired || (days !== null && days < 0)) li.append(el('div', 'device-warn', 'Key expired: log in to Tailscale again on this device'));
  else if (days !== null && days <= 14) li.append(el('div', 'device-warn', `Key expires in ${days} day${days === 1 ? '' : 's'}`));
  return li;
}

async function refreshTailnet() {
  try {
    const ts = await api('tailscale');
    const ip = await clientIp;
    const devices = [ts.self, ...ts.peers];
    const online = devices.filter((d) => d.online).length;
    $('tailnet-summary').textContent = [ts.tailnet, `${online} of ${devices.length} devices online`, ts.version && `Tailscale ${ts.version}`]
      .filter(Boolean)
      .join('  ·  ');

    remember({ tailnet: `${online} of ${devices.length} online` });

    const you = ip ? ts.peers.find((d) => d.ips.includes(ip)) : undefined;
    const notes = [];
    const note = (text, warn = false) => notes.push(el('li', warn ? 'warn' : '', text));
    if (you) note(`You're connected over Tailscale from ${you.name}.`);
    else if (ip.startsWith('192.168.')) note("You're on the home network.");
    if (ts.state && ts.state !== 'Running') note(`Tailscale on the server is ${ts.state}.`, true);
    if (!(ts.self.routes || []).includes(ROUTE)) note(`The route ${ROUTE} isn't approved, so example.com won't load away from home.`, true);
    if (ts.update) note(`Tailscale ${ts.update.latest} is available${ts.update.urgent ? ': security update' : ''}.`, ts.update.urgent);
    for (const h of ts.health || []) note(h, true);
    $('tailnet-notes').replaceChildren(...notes);

    $('devices').replaceChildren(deviceItem(ts.self, 'this server'), ...ts.peers.map((d) => deviceItem(d, d === you ? 'you' : '')));

    const stale = Date.now() - Date.parse(ts.generated) > STALE_MS;
    $('tailnet-status').textContent = stale
      ? `Tailscale status is out of date (updated ${timeAgo(ts.generated)}). Check tailscale-status.timer on the server.`
      : '';
  } catch (err) {
    $('tailnet-status').textContent = err.message === SIGNED_OUT ? SIGNED_OUT : 'Tailscale status is unavailable right now.';
  }
}
refreshTailnet();
setInterval(refreshTailnet, 15000);

// Health: containers, backups, certificates and the system, rewritten by the host every 60 s (system/health-status/)
const HEALTH_STALE_MS = 3 * 60 * 1000;
let health = null;

// Green, amber or red on each app tile. A word goes with anything but green, so colour is never the only sign.
// Grey while the file is missing or out of date: the Health section, further down, says why.
function paintTiles() {
  const fresh = health && Date.now() - Date.parse(health.generated) <= HEALTH_STALE_MS;
  for (const li of $('apps').querySelectorAll('li[data-containers]')) {
    const { level, text } = fresh ? appHealth(li.dataset.containers.split(' '), health.containers) : { level: '', text: 'status unknown' };
    li.querySelector('.led').className = `led ${level}`;
    const note = li.querySelector('.tile-health');
    note.textContent = text || 'running';
    note.classList.toggle('visually-hidden', !fresh || level === 'ok');
  }
}

const when = (iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// A card's rows: [label, value, warn].
function facts(id, rows) {
  $(id).replaceChildren(...rows.flatMap(([label, value, warn]) => [el('dt', '', label), el('dd', warn ? 'warn' : '', value)]));
}

function containerItem(c) {
  const li = el('li', c.state === 'running' ? 'device online' : 'device');
  const head = el('div', 'device-head');
  const led = el('span', `led ${containerLevel(c)}`);
  led.setAttribute('aria-hidden', 'true');
  head.append(led, el('span', 'device-name', c.name));
  li.append(head, el('div', 'device-meta', c.status || c.state));
  return li;
}

async function refreshHealth() {
  try {
    health = await api('health');
    const now = Date.now();

    const problems = healthProblems(health, now);
    $('health-summary').textContent = problems.length ? `${problems.length} problem${problems.length === 1 ? '' : 's'}` : 'All OK';
    $('health-summary').classList.toggle('warn', problems.length > 0);
    $('health-problems').replaceChildren(...problems.map((p) => el('li', 'warn', p)));
    $('containers').replaceChildren(...(health.containers || []).map(containerItem));
    paintTiles();

    const b = health.backup || {};
    facts('backup-facts', [
      ['Last success', b.lastSuccess ? `${timeAgo(b.lastSuccess, now)} (${when(b.lastSuccess)})` : 'none yet', backupOverdue(b, now)],
      ['Last run', b.lastRun ? `${b.exitCode === 0 ? 'OK' : `failed, exit code ${b.exitCode ?? '?'}`}, ${timeAgo(b.lastRun, now)}` : 'none yet', b.lastRun && b.exitCode !== 0],
      ['Next run', b.next ? when(b.next) : 'not scheduled'],
    ]);

    facts('cert-facts', (health.certs || []).map((c) => {
      const days = daysUntil(c.expires, now);
      return [c.name, days === null ? `can't check: ${c.error || 'no answer'}` : `${days} day${days === 1 ? '' : 's'} left (${when(c.expires)})`, days === null || days < CERT_WARN_DAYS];
    }));

    const s = health.system || {};
    const rows = [
      ['Disk', s.disk ? `${Math.round(s.disk.percent)}% (${formatBytes(s.disk.used)} of ${formatBytes(s.disk.total)})` : '—', s.disk?.percent >= HOT],
      // Jellyfin's films (/mnt/media). Not in a health file from before it existed.
      ...('media' in s ? [['Media', s.media ? `${Math.round(s.media.percent)}% (${formatBytes(s.media.free)} free)` : 'not mounted', mediaWarn(s.media)]] : []),
      ['Reboot', s.rebootRequired ? 'needed' : 'not needed', s.rebootRequired],
      ['Updates', s.updates == null ? 'unknown' : s.updates ? `${s.updates} pending` : 'none pending'],
    ];
    if (Number.isFinite(s.tempC)) rows.push(['CPU', `${s.tempC} °C`, s.tempC >= HOT]);
    facts('system-facts', rows);

    // The media disk's meter under myserver. From the health file, not Glances: Glances runs in a
    // container and sees only the system disk.
    setStat('media', s.media?.percent, s.media ? `${formatBytes(s.media.used)} of ${formatBytes(s.media.total)}` : s.media === null ? 'not mounted' : '');
    remember({ media: $('media-value').textContent });

    const stale = now - Date.parse(health.generated) > HEALTH_STALE_MS;
    $('health-status').textContent = stale
      ? `Health status is out of date (updated ${timeAgo(health.generated, now)}). Check health-status.timer on the server.`
      : '';
  } catch (err) {
    health = null;
    paintTiles();
    $('health-status').textContent = err.message === SIGNED_OUT ? SIGNED_OUT : 'Health status is unavailable right now.';
  }
}
refreshHealth();
setInterval(refreshHealth, 15000);

// Offline page: the service worker shows offline.html when myserver can't be reached (see sw.js).
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
