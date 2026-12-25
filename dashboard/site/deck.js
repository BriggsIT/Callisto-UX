// Starship's command deck (themes/starship.css), on Home while Starship is on: a resource strip, a sector map of
// the tailnet, a ship's log, and a Search button. It only reads what the page already shows (app.js and energy.js
// fill it in) and follows it as it changes. Its parts are built with createElement (the CSP allows no inline HTML)
// and go when another theme is picked. The strip, map and log repeat the page's own readings: aria-hidden.
const $ = (id) => document.getElementById(id);
const text = (node) => node?.textContent.trim() || '';
const NS = 'http://www.w3.org/2000/svg';

function el(tag, cls, content) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (content !== undefined) e.textContent = content;
  return e;
}

function svg(tag, attrs, content) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (content !== undefined) e.textContent = content;
  return e;
}

// A definition list's rows (app.js's facts), by label
const facts = (id) => new Map([...($(id)?.querySelectorAll('dt') || [])].map((dt) => [text(dt), text(dt.nextElementSibling)]));
// app.js's short uptime ("6 days 4 h", "4 h 12 min", "5 min"), shorter: "6d 4h", "4h 12m", "5m"
const shortUp = (s) => s.replace(/\s+days?\s+/, 'd ').replace(/\s+h\b/, 'h').replace(/\s+min$/, 'm') || '—';
// A reading or part of Home hidden on this device (Edit layout): the deck leaves it out too
const off = (id) => !!$(id)?.closest('[data-off]');
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Tailnet devices as #devices shows them: this server first (app.js)
const devices = () => [...document.querySelectorAll('#devices > li')].map((li) => ({ name: text(li.querySelector('.device-name')), on: li.classList.contains('online') }));

// Where peers sit round this server (180, 92) on the 360 x 200 chart (themes/starship/sector.svg), and whether
// the name goes below the dot first (1), so neighbours on a row don't share a line. A bigger tailnet shows its
// first twelve; the plate counts them all, and the Tailnet section lists them.
const SLOTS = [[70, 46, 0], [292, 150, 1], [96, 150, 0], [300, 34, 1], [228, 178, 0], [30, 118, 1], [320, 100, 0], [140, 26, 1], [46, 176, 0], [236, 22, 1], [150, 182, 0], [338, 184, 0]];

let parts = null; // the deck's nodes while it's shown
let watch = null; // its observers

function build() {
  const hero = document.querySelector('#home .hero');
  if (!hero || parts) return;
  const strip = el('div', 'deck-strip');
  for (const [key, label] of [['cpu', 'CPU'], ['mem', 'MEM'], ['pwr', 'PWR'], ['net', 'NET'], ['up', 'UP'], ['bak', 'BAK']]) {
    const r = el('span', `deck-r deck-${key}`);
    r.append(el('i'), el('b', '', label), el('em', '', '—'));
    strip.append(r);
  }
  strip.append(el('span', 'deck-cycle'));

  const map = el('div', 'deck-map');
  const plate = el('div', 'deck-plate');
  plate.append(el('b', '', 'Sector map'), el('span'));
  const cap = el('div', 'deck-cap');
  const side = document.querySelector('.hero-side');
  cap.append(el('span', '', text(side?.firstChild) || 'Home server'), el('b', '', text(side?.querySelector('span'))));
  map.append(plate, svg('svg', { viewBox: '0 0 360 200' }), cap);

  const log = el('p', 'deck-log');
  for (const n of [strip, map, log]) n.setAttribute('aria-hidden', 'true');
  hero.prepend(strip);
  hero.querySelector('.logo')?.after(log);
  hero.append(map);

  const go = el('button', 'deck-go', 'Search');
  go.type = 'submit';
  document.querySelector('#home .search')?.append(go);

  parts = [strip, map, log, go];
  const chart = map.querySelector('svg');
  watch = [new MutationObserver(paint), new ResizeObserver(() => spread(chart))]; // shown (Home hidden at load), or a new font size
  watch[1].observe(chart);
  // stats-status too: Glances' readings or their error come every 5 s, which keeps the strip's cycle time current
  for (const id of ['stats-status', 'cpu-value', 'mem-value', 'power-value', 'uptime', 'devices', 'backup-facts', 'system-facts', 'health-summary', 'health-problems']) {
    const node = $(id);
    if (node) watch[0].observe(node, { childList: true, subtree: true, characterData: true });
  }
  watch[0].observe($('home'), { attributes: true, attributeFilter: ['data-off'], subtree: true }); // hidden or shown again
  paint();
}

function remove() {
  watch?.forEach((w) => w.disconnect());
  parts?.forEach((n) => n.remove());
  parts = watch = null;
}

// Places each name, this server's first: beside its dot, running away from the nearer edge, on its slot's side
// (above or below), else the other side, else the same beside the dot's other side, else centred; the first place
// that's on the chart and clear of the names placed before it, of other dots and of the lanes (if no place is clear
// of the lanes, the first clear of the rest). Measured, so any name fits; on a chart too crowded for one, its name
// is left off (the Tailnet section lists every device).
function spread(chart) {
  if (!chart.getBoundingClientRect().width) return; // not shown: nothing to measure
  const texts = [...chart.querySelectorAll('text')].sort((a, b) => b.classList.contains('home') - a.classList.contains('home'));
  const dots = texts.map((t) => [+t.dataset.x, +t.dataset.y, +t.dataset.r, +t.dataset.below]);
  const boxes = dots.map(([x, y, r]) => ({ x: x - r - 1, y: y - r - 1, width: 2 * r + 2, height: 2 * r + 2 }));
  const hit = (a, b) => a.x < b.x + b.width + 3 && b.x < a.x + a.width + 3 && a.y < b.y + b.height + 1 && b.y < a.y + a.height + 1;
  // Does a lane (from a dot to this server at 180, 92; points every few units along it) run through box b?
  const onLane = (b) => dots.some(([px, py]) => [...Array(17).keys()].some((k) => {
    const lx = px + ((180 - px) * k) / 16, ly = py + ((92 - py) * k) / 16;
    return lx > b.x && lx < b.x + b.width && ly > b.y && ly < b.y + b.height;
  }));
  texts.forEach((t, i) => {
    const [x, y, r, below] = dots[i];
    const away = x > 220 ? -1 : 1; // -1: the name runs leftwards from the dot, 0: centred on it, 1: rightwards
    t.removeAttribute('visibility');
    for (const lanes of [true, false]) {
      for (const [side, down] of [[away, below], [away, !below], [-away, below], [-away, !below], [0, below], [0, !below]]) {
        t.setAttribute('x', x + side * (r + 6));
        t.setAttribute('y', down ? y + r + 13 : y - r - 4);
        t.setAttribute('text-anchor', ['end', 'middle', 'start'][side + 1]);
        const b = t.getBBox();
        if (b.x >= 0 && b.x + b.width <= 360 && !boxes.some((o, j) => j !== i && hit(b, o)) && !(lanes && onLane(b))) {
          boxes.push(b);
          return;
        }
      }
    }
    t.setAttribute('visibility', 'hidden');
  });
}

const set = (node, value) => { if (node && node.textContent !== value) node.textContent = value; };

function paint() {
  if (!parts) return;
  const [strip, map, log] = parts;
  const now = new Date();
  const devs = devices();
  const backup = facts('backup-facts');
  const value = (key) => strip.querySelector(`.deck-${key} em`);
  const from = { cpu: 'cpu-value', mem: 'mem-value', pwr: 'power-value', net: 'devices', up: 'uptime', bak: 'backup-facts' };
  for (const [key, id] of Object.entries(from)) value(key).parentNode.hidden = off(id);
  map.hidden = off('devices');
  set(value('cpu'), text($('cpu-value')) || '—');
  set(value('mem'), text($('mem-value')) || '—');
  set(value('pwr'), text($('power-value')) || '—');
  set(value('net'), devs.length ? `${devs.filter((d) => d.on).length} / ${devs.length}` : '—');
  set(value('up'), shortUp(text($('uptime'))));
  const last = backup.get('Last success') || ''; // "11 h ago (Thu 24 Dec, 13:01)", "just now (…)" or "none yet"
  set(value('bak'), last.startsWith('just now') ? 'now' : last.match(/^(.+?) ago/)?.[1] || '—');
  const day = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(now.getFullYear(), 0, 0)) / 864e5); // round: a clock change makes a day 23 or 25 h
  set(strip.querySelector('.deck-cycle'), `Cycle ${now.getFullYear()}.${String(day).padStart(3, '0')}${$('clock').hidden ? '' : ` · ${hhmm(now)}`}`); // no time with the clock off

  // The map: this server in the middle, ringed; a lane to each peer, bright when it's online
  const home = devs[0] || { name: text($('server-heading')), on: true };
  set(map.querySelector('.deck-plate span'), devs.length ? `Tailnet · ${devs.length} system${devs.length === 1 ? '' : 's'}` : 'Tailnet · no signal');
  const chart = map.querySelector('svg');
  const key = JSON.stringify([home, devs]);
  if (chart.dataset.key !== key) {
    chart.dataset.key = key;
    const peers = devs.slice(1, SLOTS.length + 1).map((d, i) => ({ ...d, x: SLOTS[i][0], y: SLOTS[i][1], below: SLOTS[i][2] }));
    // spread() places the names
    const label = (d, x, y, r, cls) => {
      const name = d.name.length > 12 ? `${d.name.slice(0, 11)}…` : d.name;
      return svg('text', { 'data-x': x, 'data-y': y, 'data-r': r, 'data-below': d.below || 0, class: cls }, name.toUpperCase());
    };
    chart.replaceChildren(
      ...peers.map((p) => svg('path', { d: `M180 92L${p.x} ${p.y}`, class: p.on ? 'lane' : 'lane off' })),
      ...peers.flatMap((p) => [svg('circle', { cx: p.x, cy: p.y, r: 10, class: p.on ? 'halo' : 'halo off' }),
        svg('circle', { cx: p.x, cy: p.y, r: p.on ? 4.5 : 4, class: p.on ? 'sys' : 'sys off' }), label(p, p.x, p.y, 4.5, p.on ? 'name' : 'name off')]),
      svg('circle', { cx: 180, cy: 92, r: 17, class: 'halo home' }),
      svg('circle', { cx: 180, cy: 92, r: 7, class: 'sys home' }),
      svg('circle', { cx: 180, cy: 92, r: 15, class: 'ring' }),
      svg('path', { d: 'M158 92h6M196 92h6M180 70v6M180 108v6', class: 'ring' }),
      label(home, 180, 92, 9, 'name home'),
    );
  }
  spread(chart); // every time: the font may have come in since


  // The log: the last good backup at its own time; anything else (Health's problems, a failed backup among them,
  // and updates waiting) has no time on the page, so it gets a word in the time's place rather than a made-up time
  const lines = [];
  const at = last.match(/(\d\d:\d\d)\)$/)?.[1];
  if (at && !off('backup-facts') && (backup.get('Last run') || '').startsWith('OK')) lines.push([at, 'Backup complete']);
  for (const li of off('health-problems') ? [] : [...($('health-problems')?.children || [])].slice(0, 2)) {
    const line = text(li).replace(/\.$/, '');
    if (line) lines.push(['Alert', line[0].toUpperCase() + line.slice(1), true]);
  }
  const updates = off('system-facts') ? null : facts('system-facts').get('Updates')?.match(/^(\d+) pending/)?.[1];
  if (updates) lines.push(['Queue', `${updates} system update${updates === '1' ? '' : 's'} waiting`]);
  if (!off('health-summary') && text($('health-summary')) === 'All OK') lines.push(['OK', 'All systems nominal']);
  const key2 = JSON.stringify(lines);
  if (log.dataset.key !== key2) {
    log.dataset.key = key2;
    log.replaceChildren(...(lines.length ? [el('b', '', 'Log')] : []), ...lines.slice(0, 4).map(([t, line, warn]) => {
      const s = el('span', warn ? 'warn' : '');
      s.append(el('em', /\d/.test(t) ? '' : 'word', t), line);
      return s;
    }));
  }
}

const follow = () => (document.documentElement.dataset.theme === 'starship' ? build() : remove());
addEventListener('bserver-theme', follow);
follow();
