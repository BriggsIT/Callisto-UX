// Small helpers with no page code, so they can be tested with node (see ../stats.test.mjs).

// Glances lists every mount it can see. With one disk they all share it, so the largest is the main disk.
export function mainDisk(fs) {
  if (!Array.isArray(fs)) return null;
  let best = null;
  for (const f of fs) {
    if (f && f.size > 0 && (!best || f.size > best.size)) best = f;
  }
  return best;
}

// Binary units, so figures match `df -h` on the server.
export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)}\u00a0${units[i]}`; // the unit never alone on a line
}

// Links in apps.json must be http(s): stops a typo or a javascript: link becoming a tile.
export function safeUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

// Glances' uptime ("6 days, 4:12:00", "1 day, 0:05:00", "4:12:00") short enough for one line of a readout:
// "6 days 4 h", "1 day 0 h", "4 h 12 min", "5 min", each number held to its unit (a no-break space). Anything else as it came.
export function shortUptime(text) {
  const m = /^(?:(\d+) days?, )?(\d+):(\d\d):\d\d$/.exec(text);
  if (!m) return text;
  const [, days, h, min] = m;
  if (days) return `${days}\u00a0${days === '1' ? 'day' : 'days'} ${+h}\u00a0h`;
  return +h ? `${+h}\u00a0h ${+min}\u00a0min` : `${+min}\u00a0min`;
}

export function clampPercent(p) {
  return Number.isFinite(p) ? Math.min(100, Math.max(0, p)) : null;
}

// "just now", "5 min ago", "3 h ago", "2 days ago": for last seen and the status file's age.
export function timeAgo(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.floor(Math.max(0, now - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`;
}

// Whole days until a time (negative once past), or null if there's no time.
export function daysUntil(iso, now = Date.now()) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor((t - now) / 86400000) : null;
}

// An app opens inside the dashboard, at #<id>, when apps.json gives it "embed": true and a
// simple id. Anything else opens in a new tab. The id check keeps the hash route safe.
export function embedId(app) {
  return app?.embed === true && /^[a-z0-9-]{1,32}$/.test(app.id ?? '') ? app.id : null;
}

// Health (system/health-status/). A container is ok, warn or bad. Paused is only a warning:
// the nightly backup pauses the SQLite containers (SQLITE_CONTAINERS in backup.sh) for about a minute.
export function containerLevel(c) {
  if (c?.state === 'paused' || (c?.state === 'running' && c.health === 'starting')) return 'warn';
  return c?.state === 'running' && c.health !== 'unhealthy' ? 'ok' : 'bad';
}

// A word for every state, so a status dot never relies on colour alone.
export function containerWord(c) {
  if (!c) return 'not found';
  if (c.state === 'running') return c.health || 'running';
  return c.state === 'exited' ? 'stopped' : c.state;
}

// An app tile's status: the worst of its containers, naming the ones that aren't ok.
const RANK = { ok: 0, warn: 1, bad: 2 };
export function appHealth(names, containers) {
  let level = 'ok';
  const notes = [];
  for (const name of names) {
    const c = containers?.find((x) => x.name === name);
    const l = containerLevel(c);
    if (RANK[l] > RANK[level]) level = l;
    if (l !== 'ok') notes.push(`${name} ${containerWord(c)}`);
  }
  return { level, text: notes.join(', ') };
}

export const BACKUP_MAX_AGE_H = 26; // nightly, plus the timer's random delay and some slack
export const CERT_WARN_DAYS = 14; // Caddy renews with a third of the lifetime left (30 days of 90): under 14, renewal is failing
export const HOT = 85; // the same line as the meters turning hot
// Jellyfin's media filesystem: a film playing in a browser can need up to a whole rip's size for transcodes.
export const MEDIA_MIN_FREE = 40 * 1024 ** 3;

// The media filesystem needs attention: not mounted (null), or short of room. Absent (an older health file, or no media drive in /etc/fstab): no.
export function mediaWarn(media) {
  return media === null || media?.free < MEDIA_MIN_FREE;
}

export function backupOverdue(b, now = Date.now()) {
  const t = Date.parse(b?.lastSuccess);
  return !Number.isFinite(t) || now - t > BACKUP_MAX_AGE_H * 3600000;
}

// Everything in the health file that needs attention, one sentence each. Empty means all OK.
export function healthProblems(h, now = Date.now()) {
  const problems = (h?.containers || []).filter((c) => containerLevel(c) !== 'ok').map((c) => `${c.name} is ${containerWord(c)}.`);
  if (h && h.containers === null) problems.push("Docker isn't answering, so the containers can't be checked.");
  const b = h?.backup || {};
  if (b.exitCode) problems.push(`The last backup failed (exit code ${b.exitCode}).`);
  if (backupOverdue(b, now)) problems.push(b.lastSuccess ? `Last successful backup ${timeAgo(b.lastSuccess, now)}.` : 'No successful backup recorded.');
  for (const c of h?.certs || []) {
    const days = daysUntil(c.expires, now);
    if (days === null) problems.push(`Can't check the certificate for ${c.name}: ${c.error || 'no answer'}.`);
    else if (days < CERT_WARN_DAYS) problems.push(`The certificate for ${c.name} expires in ${days} day${days === 1 ? '' : 's'}.`);
  }
  const s = h?.system || {};
  if (s.disk?.percent >= HOT) problems.push(`The disk is ${Math.round(s.disk.percent)}% full.`);
  if (s.media === null) problems.push("The media filesystem (/mnt/media) isn't mounted.");
  else if (mediaWarn(s.media)) problems.push(`The media filesystem has ${formatBytes(s.media.free)} free: keep ${MEDIA_MIN_FREE / 1024 ** 3} GB for Jellyfin's transcodes.`);
  if (s.rebootRequired) problems.push('A reboot is needed to finish installing updates.');
  if (s.tempC >= HOT) problems.push(`The CPU is at ${s.tempC} °C.`);
  return problems;
}

// Settings (settings.js): this device's choices, stored as JSON in localStorage "bserver:settings". What's stored
// is untrusted: anything but the known shape gives the default. known: each layout list's ids in the page's own
// order. A list is { order, off }: every known id once (stored order first, then any new ones, shown), and the
// hidden ones.
export const SETTINGS_VERSION = 1;
export const SETTINGS_MAX = 20000; // characters: far more than a real layout
const CLOCKS = ['full', 'noseconds', 'time', 'off'];

export function parseSettings(json, known = {}) {
  let raw = null;
  try {
    if (typeof json === 'string' && json.length <= SETTINGS_MAX) raw = JSON.parse(json);
  } catch {
    // Corrupt: the defaults.
  }
  const ok = raw?.v === SETTINGS_VERSION; // another version's shape is unknown: the defaults
  const s = {
    v: SETTINGS_VERSION,
    clock: ok && CLOCKS.includes(raw.clock) ? raw.clock : 'full',
    reloadOnTheme: ok && typeof raw.reloadOnTheme === 'boolean' ? raw.reloadOnTheme : true,
  };
  for (const [name, ids] of Object.entries(known)) {
    const list = ok ? raw[name] : null;
    const pick = (a) => [...new Set(Array.isArray(a) ? a.filter((id) => ids.includes(id)) : [])];
    const order = pick(list?.order);
    const off = pick(list?.off).filter((id) => order.includes(id)); // an id missing from the order comes back shown
    s[name] = { order: [...order, ...ids.filter((id) => !order.includes(id))], off };
  }
  return s;
}

// Electricity (system/energy-status/ writes energy.json; energy-rates.json has the unit rates). Days are the
// server's local dates, 'YYYY-MM-DD', and the page counts them in this browser's time zone, the same at home.
// Money stays in pence until it's shown.
const ymd = (day) => day.split('-').map(Number);
export const toDay = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const midnight = (day) => { // the day's local start
  const [y, m, d] = ymd(day);
  return new Date(y, m - 1, d).getTime();
};
export const addDays = (day, n) => {
  const [y, m, d] = ymd(day);
  return toDay(new Date(y, m - 1, d + n));
};
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDay(midnight(s)) === s; // not 2026-02-30

// Whole pence under £1, then pounds and pence.
export function formatPence(p) {
  if (!Number.isFinite(p)) return '—';
  const r = Math.round(p);
  return r < 100 ? `${r}p` : `£${(r / 100).toFixed(2)}`;
}

export function formatKwh(k) {
  if (!Number.isFinite(k)) return '—';
  return `${k < 10 ? k.toFixed(2) : k < 100 ? k.toFixed(1) : Math.round(k)}\u00a0kWh`; // never split from its number
}

// "13 Nov to 12 Dec 2026", or with both years when they differ.
export function dayRange(start, end) {
  const f = (day, year) => new Date(midnight(day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
  return `${f(start, start.slice(0, 4) !== end.slice(0, 4))} to ${f(end, true)}`;
}

// energy-rates.json is edited by hand, so it's untrusted: entries that aren't a real date and a sensible price are
// ignored. A rate applies from its date until the next one's, so a future-dated rate waits for its day.
export function parseRates(raw) {
  const rates = (Array.isArray(raw?.rates) ? raw.rates : [])
    .filter((r) => isDay(r?.from) && Number.isFinite(r.pence) && r.pence > 0 && r.pence < 1000)
    .map((r) => ({ from: r.from, pence: r.pence, note: typeof r.note === 'string' ? r.note.slice(0, 200) : '' }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const billDay = Number.isInteger(raw?.bill_day) && raw.bill_day >= 1 && raw.bill_day <= 28 ? raw.bill_day : 1;
  return { rates, billDay };
}

// The rate for a day: the latest that starts on or before it. Before the first, the first: the best guess there is.
export function rateFor(rates, day) {
  let rate = rates[0] ?? null;
  for (const r of rates) if (r.from <= day) rate = r;
  return rate;
}

// The bill period a day is in: from the bill day on or before it to the day before the next (13th to 12th).
export function billPeriod(day, billDay) {
  const [y, m, d] = ymd(day);
  const back = d < billDay ? 1 : 0;
  const next = toDay(new Date(y, m - back, billDay));
  return { start: toDay(new Date(y, m - 1 - back, billDay)), end: addDays(next, -1), next };
}

// energy.json, checked like the rates: anything not in the expected shape is dropped; null if it isn't the file at all.
export function parseEnergy(raw) {
  const time = (x) => typeof x === 'string' && Number.isFinite(Date.parse(x)); // Date.parse(7) is a date too
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !time(raw.generated)) return null;
  const n = (x) => (Number.isFinite(x) ? x : null);
  const text = (x) => (typeof x === 'string' && x ? x.slice(0, 500) : null);
  const hours = (h) => Number.isFinite(h) && h >= 0 && h <= 25;
  const days = (obj, keep) => Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {}).filter(([day, v]) => isDay(day) && keep(v)));
  const now = raw.now;
  return {
    generated: raw.generated,
    since: time(raw.since) ? raw.since : null,
    restW: n(raw.restW),
    now: [now?.cpu, now?.rest, now?.total].every(Number.isFinite) ? { cpu: now.cpu, rest: now.rest, total: now.total } : null,
    averageW: n(raw.averageW) > 0 ? raw.averageW : null,
    measured: days(raw.measured, (v) => hours(v?.hours) && Number.isFinite(v.kwh) && v.kwh >= 0),
    estimated: days(raw.estimated, (v) => hours(v?.hours)),
    zones: Array.isArray(raw.zones) ? raw.zones.filter((z) => typeof z === 'string').slice(0, 4) : [],
    note: text(raw.note),
    journal: text(raw.journal),
    error: text(raw.error),
  };
}

// One day: hours on and kWh, measured by the counter, estimated (the journal's hours at the measured average) or
// both (the day counting started). kWh is null when there's no average yet to estimate with.
export function dayUse(energy, day) {
  const m = energy.measured[day];
  const e = energy.estimated[day];
  if (!m && !e) return null;
  const guess = !e ? 0 : energy.averageW === null ? null : (e.hours * energy.averageW) / 1000;
  return {
    hours: (m?.hours ?? 0) + (e?.hours ?? 0),
    kwh: guess === null ? null : (m?.kwh ?? 0) + guess,
    kind: m && e ? 'mixed' : m ? 'measured' : 'estimated',
  };
}

// The days from start to end (both included) added up, each at its own day's rate. kind: measured, estimated,
// mixed, or none (no record: the server was off, or it's before the journal starts).
export function usage(energy, rates, start, end) {
  let hours = 0;
  let kwh = 0;
  let pence = 0;
  const kinds = new Set();
  for (let day = start; day <= end; day = addDays(day, 1)) {
    const u = dayUse(energy, day);
    if (!u) continue;
    kinds.add(u.kind);
    hours += u.hours;
    const rate = rateFor(rates, day);
    pence = pence === null || u.kwh === null || !rate ? null : pence + u.kwh * rate.pence;
    kwh = kwh === null || u.kwh === null ? null : kwh + u.kwh;
  }
  return { hours, kwh, pence, kind: kinds.size > 1 ? 'mixed' : kinds.size ? [...kinds][0] : 'none' };
}

// A steady `watts`, 24 hours a day, between two times: each local day at its own rate (23 or 25 hours when the clocks change).
export function forecast(from, to, watts, rates) {
  if (watts === null) return { kwh: null, pence: null };
  let kwh = 0;
  let pence = 0;
  for (let t = from; t < to;) {
    const day = toDay(t);
    const end = Math.min(to, midnight(addDays(day, 1)));
    const k = ((end - t) / 3600000) * (watts / 1000);
    const rate = rateFor(rates, day);
    kwh += k;
    pence = pence === null || !rate ? null : pence + k * rate.pence;
    t = end;
  }
  return { kwh, pence };
}

const plus = (a, b) => (a === null || b === null ? null : a + b);

// Everything the Energy page shows, for the moment `now`. Previous periods go back to the earliest known day, newest first.
export function energyReport(energy, { rates, billDay }, now = Date.now()) {
  const today = toDay(now);
  const w = energy.averageW;
  const current = billPeriod(today, billDay);
  const soFar = usage(energy, rates, current.start, today);
  const rest = forecast(now, midnight(current.next), w, rates);
  const next = billPeriod(current.next, billDay);
  let yearEnd = current.next;
  for (let i = 0; i < 12; i++) yearEnd = billPeriod(yearEnd, billDay).next;
  const first = [...Object.keys(energy.measured), ...Object.keys(energy.estimated)].sort()[0];
  const previous = [];
  for (let p = billPeriod(addDays(current.start, -1), billDay); first && p.end >= first; p = billPeriod(addDays(p.start, -1), billDay)) {
    previous.push({ start: p.start < first ? first : p.start, end: p.end, ...usage(energy, rates, p.start, p.end) }); // the oldest shows from its first record
  }
  return {
    today: { day: today, rate: rateFor(rates, today), ...usage(energy, rates, today, today) },
    current: { start: current.start, end: current.end, soFar, projected: { kwh: plus(soFar.kwh, rest.kwh), pence: plus(soFar.pence, rest.pence) } },
    previous,
    next: { start: next.start, end: next.end, ...forecast(midnight(next.start), midnight(next.next), w, rates) },
    year: { start: current.next, end: addDays(yearEnd, -1), ...forecast(midnight(current.next), midnight(yearEnd), w, rates) },
  };
}

// Updates page (updates.js). health.json's "updates" (system/health-status/) comes from the files homeserver-update.sh
// leaves (system/updates/): the step it's on, each job's last result and what's pending.
export const UPDATE_JOBS = { all: 'Install everything', system: 'System updates', apps: 'Refresh apps', check: 'Check', reboot: 'Restart' };
export const QUEUE_LATE_MS = 60 * 1000; // the path unit starts a job within a second: a minute means it isn't running
const VERBS = {
  check: ['checked', 'checking'], save: ['saved', 'saving'], install: ['installed', 'installing'], refresh: ['refreshed', 'refreshing'],
  list: ['listed', 'listing'], download: ['downloaded', 'downloading'], 'back up': ['backed up', 'backing up'], restart: ['restarted', 'restarting'],
};
// homeserver-update.sh's step names, as [verb, the rest]. stats.test.mjs checks the script uses no others.
export const UPDATE_STEPS = {
  backup: ['check', 'that no backup is running'],
  space: ['check', 'free space'],
  configs: ['check', 'the Caddy, Authelia and dashboard configs'],
  zomboid: ['save', 'the Zomboid world'],
  apt: ['install', 'the system updates'],
  'apps-back': ['check', 'every app came back'],
  'apt-update': ['refresh', "apt's package list"],
  listing: ['list', "what's pending"],
  'pull whoami': ['download', 'new builds of whoami'],
  'restart whoami': ['restart', 'whoami if it changed'],
  'pull jellyfin': ['download', 'new builds of Jellyfin'],
  'jellyfin-backup': ['back up', 'first if Jellyfin has a new build'],
  'restart jellyfin': ['restart', 'Jellyfin if it changed'],
  'pull dashboard': ['download', 'new builds of the dashboard, Keys, Glances and updates'],
  'dashboard-config': ['check', "the dashboard's config with its new build"],
  'restart dashboard': ['restart', 'the dashboard, Keys, Glances and updates if they changed'],
  'reboot-needed': ['check', 'that a restart is needed'],
  restarting: ['restart', 'the server'],
};
const SYSTEM_STEPS = ['configs', 'zomboid', 'apt', 'apps-back'];
const APP_STEPS = ['pull whoami', 'restart whoami', 'pull jellyfin', 'jellyfin-backup', 'restart jellyfin', 'pull dashboard', 'dashboard-config', 'restart dashboard'];
export const JOB_PLANS = {
  check: ['backup', 'space', 'apt-update', 'listing'],
  system: ['backup', 'space', ...SYSTEM_STEPS, 'listing'],
  apps: ['backup', 'space', ...APP_STEPS, 'listing'],
  all: ['backup', 'space', ...SYSTEM_STEPS, ...APP_STEPS, 'listing'],
  reboot: ['reboot-needed', 'backup', 'space', 'configs', 'zomboid', 'restarting'],
};

// A step in words: form 0 "check free space" (to come), 1 "checked free space", 2 "checking free space". A step this
// page doesn't know (a newer script) as it is.
export function stepWords(step, form = 2) {
  const s = UPDATE_STEPS[step];
  if (!s) return String(step ?? '');
  return `${form ? VERBS[s[0]][form - 1] : s[0]} ${s[1]}`;
}

// A running job: the steps done, the one now (null between steps, at the start and the end) and those to come.
export function jobProgress(job, step) {
  const plan = JOB_PLANS[job] || [];
  const i = plan.indexOf(step);
  if (!step) return { done: [], now: null, next: [] };
  if (i < 0) return { done: [], now: stepWords(step), next: [] };
  return { done: plan.slice(0, i).map((s) => stepWords(s, 1)), now: stepWords(step), next: plan.slice(i + 1).map((s) => stepWords(s, 0)) };
}

// What the Now part shows. missing: a health file from before the Updates page; queued: asked for, not started yet (late
// after a minute); then running, interrupted (a run was killed: a step file left over) or idle. busy: the buttons wait.
// queued is { job, before, at }, before being that job's last result's time when it was asked for: it's dropped once
// the job runs or has a newer result.
export function updatesState(h, queued, now = Date.now()) {
  const u = h?.updates;
  if (!u || typeof u !== 'object') return { state: 'missing', busy: true, queued: null };
  if (u.running) return { state: 'running', busy: true, queued: null };
  if (queued && (u.last?.[queued.job]?.at ?? null) === queued.before) {
    return { state: now - queued.at > QUEUE_LATE_MS ? 'late' : 'queued', busy: true, queued };
  }
  return { state: u.interrupted ? 'interrupted' : 'idle', busy: false, queued: null };
}

// The most recent result among some jobs, as [job, result], or null.
export function latestRun(last, jobs) {
  let best = null;
  for (const job of jobs) {
    const r = last?.[job];
    if (r && (!best || Date.parse(r.at) > Date.parse(best[1].at))) best = [job, r];
  }
  return best;
}

// After a failure: what stopping at that step means.
const HINTS = {
  backup: 'A backup was running, so nothing changed. Try again when it has finished (Backups, on Home).',
  space: 'There was too little free space (2 GB on / and 300 MB on /boot are needed), so nothing changed. Make room over SSH.',
  configs: "Caddy's, Authelia's or the dashboard's config doesn't validate, so nothing changed: a restart would have put it live. Fix it over SSH.",
  apt: "apt failed (the journal says why). If automatic updates were running, try again in 10 minutes. If it would have removed a package, that's for SSH.",
  'apps-back': "Some apps didn't start again. system/updates/README.md, Rolling back, says how to go back to the previous Docker.",
  'jellyfin-backup': "The backup failed, so Jellyfin wasn't updated: see Backups on Home.",
  'dashboard-config': "The dashboard's config doesn't validate with its new build, so the dashboard wasn't restarted.",
  'reboot-needed': 'No restart was needed.',
};
export const stepHint = (step) => HINTS[step] || 'Details on the server: journalctl -u homeserver-update -n 200';

export function lastRunText(r, now = Date.now()) {
  if (!r) return 'never';
  const when = timeAgo(r.at, now);
  if (r.exitCode !== 0) return `failed while ${stepWords(r.step)} (exit ${r.exitCode}), ${when}. ${stepHint(r.step)}`;
  if (r.step === 'restarting') return `restarted, ${when}`;
  const min = Math.round((Date.parse(r.at) - Date.parse(r.started)) / 60000);
  return `OK, ${when}${Number.isFinite(min) ? ` (took ${min < 1 ? 'under a minute' : `${min} min`})` : ''}`;
}

// What installing a package does here (system/updates/README.md). Anything else: nothing you'd notice.
const PACKAGE_EFFECTS = [
  { re: /^(docker-ce|containerd\.io)$/, name: 'Docker', warn: true, text: 'every app restarts for about a minute and everyone is signed out; Zomboid is saved first' },
  { re: /^tailscale$/, name: 'Tailscale', warn: true, text: 'Tailscale drops for a few seconds; this page reconnects by itself' },
  { re: /^openssh-server$/, name: 'SSH', text: 'SSH restarts; open sessions stay' },
  { re: /^samba$/, name: 'Samba', text: 'the Windows share restarts; a copy in progress stops' },
  { re: /^linux-image-/, name: 'a new kernel', text: 'the new kernel is used after the next restart' },
];
const andList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// Docker's repository adds an epoch and "~ubuntu.26.04~resolute" to every version: shown without them.
const shortVersion = (v) => String(v).replace(/^\d+:/, '').replace(/~ubuntu\.[\d.]+~[a-z]+$/, '');
export const packageLine = (p) => `${p.name} ${p.from ? `${shortVersion(p.from)} → ` : '(new) '}${shortVersion(p.to)}`;

// The packages that matter, one line per effect: [{ text, warn }].
export function packageNotes(packages) {
  return PACKAGE_EFFECTS.map((e) => [e, (packages || []).filter((p) => e.re.test(p.name))]).filter(([, ps]) => ps.length)
    .map(([e, ps]) => ({ text: `${ps.map(packageLine).join(', ')}: ${e.text}.`, warn: Boolean(e.warn) }));
}

// What Install everything would do today, under its button: [{ text, warn }].
export function installSummary(u) {
  if (!u?.checked) return [{ text: 'Not checked yet: Check now lists what Install everything would do.', warn: false }];
  const pkgs = u.packages || [];
  const hit = PACKAGE_EFFECTS.filter((e) => pkgs.some((p) => e.re.test(p.name))).map((e) => e.name);
  const fresh = (u.apps || []).filter((a) => a.newer).map((a) => a.name);
  const effects = [];
  if (hit.includes('Docker')) effects.push('every app restarts for about a minute', 'everyone is signed out', 'a playing film stops');
  if (hit.includes('Tailscale')) effects.push('Tailscale drops for a few seconds');
  const lines = [pkgs.length
    ? { text: `Install everything: ${plural(pkgs.length, 'system update')}${hit.length ? `, including ${andList(hit)}` : ''}.${effects.length ? ` ${capital(andList(effects))}.` : ''}`, warn: effects.length > 0 }
    : { text: 'Install everything: no system updates.', warn: false }];
  const jellyfin = fresh.includes('jellyfin');
  lines.push({
    text: `${fresh.length ? `Then it refreshes the ${plural(fresh.length, 'app')} with new builds (${fresh.join(', ')})${jellyfin ? ': Jellyfin backs up first, and a playing film stops' : ''}.` : 'No app has a new build.'} It never restarts the server: that has its own button.`,
    warn: jellyfin,
  });
  return lines;
}

// Home's "Tailscale x is available" (tailscale.json's update), answered: { text, warn }, or null.
export function tailscaleNote(update, u) {
  if (!update?.latest) return null;
  if ((u?.packages || []).some((p) => p.name === 'tailscale')) return { text: `Tailscale ${update.latest}, as Home says, is in this list.`, warn: false };
  if (u?.tailscaleApt === false) {
    return { text: `Tailscale ${update.latest} is out, but Tailscale on the server isn't installed from apt, so this page can't update it. Update it over SSH: system/updates/README.md, Tailscale.`, warn: true };
  }
  return { text: `Tailscale ${update.latest} is out, but apt doesn't offer it yet. Check now, or wait for the morning check.`, warn: false };
}

// Updates apt has that it won't install yet (usually Ubuntu's phased roll-out): update-notifier's count less apt's list.
export const heldBack = (count, pending) => (Number.isFinite(count) && count > pending ? count - pending : 0);

// A warning for the step running now: what's going down.
const STEP_WARNINGS = {
  'jellyfin-backup': 'The backup pauses sign-in, the Vault, Files, Zomboid and Jellyfin for about a minute.',
  'restart jellyfin': 'A playing film stops, in every Jellyfin app.',
  'restart dashboard': 'This page reloads in a moment.',
  restarting: "Everything is down for about two minutes. If it doesn't come back, someone has to be at the server.",
};
export function stepWarning(step, packages) {
  if (step !== 'apt') return STEP_WARNINGS[step] || '';
  const names = (packages || []).map((p) => p.name);
  return [
    names.some((n) => PACKAGE_EFFECTS[0].re.test(n)) && "Docker is in the list: every app restarts for about a minute and you'll be signed out. Sign in again and come back here.",
    names.includes('tailscale') && 'Tailscale is in the list: it drops for a few seconds.',
  ].filter(Boolean).join(' ');
}

// The top bar's links, when they scroll sideways: which way resting the mouse at x scrolls them (-1 back, 1 on, 0 not).
// Only outside the row, up to zone px past either end (2 px in, for rounding): over a link the row holds still, so it can be
// clicked. Only while there's more that way.
export function edgeDirection(x, left, right, scrollLeft, max, zone = 24) {
  if (max <= 1) return 0;
  if (x >= right - 2 && x <= right + zone && scrollLeft < max - 1) return 1;
  if (x <= left + 2 && x >= left - zone && scrollLeft > 1) return -1;
  return 0;
}
