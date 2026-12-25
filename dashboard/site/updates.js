// The Updates page (#updates): system updates, app refreshes and restarts without SSH. What's pending and how the jobs
// went is in health.json (system/health-status/, rewritten every 60 s and after every step of a job). The buttons queue
// one of five fixed jobs at /api/updates/ (dashboard/updates/), which root's homeserver-update runs on the server
// (system/updates/); they work from Tailscale or the trusted desktop only. The wording is in stats.js, tested in
// ../stats.test.mjs. Everything from the server goes in as text (textContent).
import {
  timeAgo, containerLevel, UPDATE_JOBS, updatesState, jobProgress, stepWords, stepWarning, lastRunText, latestRun,
  packageLine, packageNotes, installSummary, tailscaleNote, heldBack,
} from './stats.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
const STALE_MS = 3 * 60 * 1000;
const BUTTONS = { 'up-all': 'all', 'up-check': 'check', 'up-system': 'system', 'up-apps': 'apps', 'up-reboot': 'reboot' };
const QUESTIONS = { all: 'Click again to install', check: 'Click again to check', system: 'Click again to install', apps: 'Click again to refresh', reboot: 'Click again to restart' };
// The moving-tag apps "Refresh apps" pulls (homeserver-update.sh's APP_DIRS): what a refresh does to each.
const APP_NOTES = {
  jellyfin: 'Backs up first (about a minute). A playing film stops, in every Jellyfin app.',
  whoami: 'The test page is down for a few seconds.',
  dashboard: 'This page reloads; its config is checked with the new build first.',
  keys: 'The Keys page is down for a few seconds.',
  updates: "This page's buttons are down for a few seconds.",
  glances: 'New builds of 4.5.10 only: a new version is by hand.',
};
// Everything else: pinned (a version written in the repo) or built here, with why it isn't a button.
const BY_HAND = {
  authelia: ['pinned', 'Sign-in: everyone is signed out when it restarts.'],
  vaultwarden: ['pinned', 'Its database may upgrade: back up first.'],
  filebrowser: ['pinned', 'Renames settings between versions.'],
  caddy: ['built here', 'The front door: update it from SSH, never from this page.'],
  'stremio-server': ['built here', "A patched line, checked at each build. Playback in the web app and in Stremio's own apps."],
  'stremio-web': ['built here', 'Source checks before each build.'],
  terminal: ['built here', 'Rebuilding cuts the browser terminal.'],
  zomboid: ['built here', 'The game updates itself at each start: Restart on the Zomboid page.'],
};

let timer = 0;
let health = null; // the last health.json read
let tailscale = null; // the last tailscale.json read
let queued = null; // asked for, not seen running yet (updatesState)
let lastOk = 0;
let pollSaid = ''; // the poll's own message: it never wipes out a button's answer

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const say = (text) => { $('up-status').textContent = text; };
function sayPoll(text) {
  if (text || $('up-status').textContent === pollSaid) say(text);
  pollSaid = text;
}
const note = ({ text, warn }) => el('li', warn ? 'warn' : '', text);

function facts(id, rows) {
  $(id).replaceChildren(...rows.flatMap(([label, value, warn]) => [el('dt', '', label), el('dd', warn ? 'warn' : '', value)]));
}

// Two clicks: the first arms the button for 5 s, as on the Zomboid page.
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

// A container card, in Home's Health style: name, a tag, the image it runs, its status, a note.
function card(name, c, tag, image, notes) {
  const li = el('li', c?.state === 'running' ? 'device online' : 'device');
  const head = el('div', 'device-head');
  const led = el('span', `led ${c ? containerLevel(c) : ''}`);
  led.setAttribute('aria-hidden', 'true');
  head.append(led, el('span', 'device-name', name));
  if (tag) head.append(el('span', 'tag', tag));
  const meta = el('div', 'device-meta');
  const status = c ? c.status || c.state : health?.containers === null ? "unknown: Docker isn't answering" : 'not running';
  for (const part of [image && `image ${image}`, status]) if (part) meta.append(el('span', '', part));
  li.append(head, meta);
  for (const [text, warn] of notes) li.append(el('div', warn ? 'device-warn' : 'device-meta', text));
  return li;
}

function renderNow(h, view, now) {
  const u = h.updates || {};
  const rows = [];
  const progress = [];
  if (view.state === 'missing') {
    rows.push(['Server', 'unknown', true]);
  } else if (view.state === 'running') {
    const label = UPDATE_JOBS[u.job] || u.job || 'a job';
    rows.push(['Server', `Running: ${label}. It carries on if you close this page.`, true]);
    const p = jobProgress(u.job, u.step);
    if (p.done.length) progress.push(el('li', '', `Done: ${p.done.at(-1)}${p.done.length > 1 ? ` (and ${p.done.length - 1} steps before)` : ''}.`));
    if (p.now) {
      const warning = stepWarning(u.step, u.packages);
      progress.push(el('li', warning ? 'warn' : '', `Now: ${p.now} (${u.stepSince ? `started ${timeAgo(u.stepSince, now)}` : 'just started'}).${warning ? ` ${warning}` : ''}`));
    }
    if (p.next.length) progress.push(el('li', '', `Next: ${p.next[0]}${p.next.length > 1 ? ` (then ${p.next.length - 1} more)` : ''}.`));
    if (u.job !== 'check') progress.push(el('li', '', "If this page loses the server for a minute, that's the apps restarting: it keeps trying. Signed out? Sign in again and come back here."));
  } else if (view.state === 'queued' || view.state === 'late') {
    const label = UPDATE_JOBS[view.queued.job];
    rows.push(['Server', view.state === 'late'
      ? `${label} hasn't started after a minute: is homeserver-update.path running on the server? (system/updates/README.md, Reset)`
      : `${label}: queued, starting…`, view.state === 'late']);
  } else if (view.state === 'interrupted') {
    rows.push(['Server', `${UPDATE_JOBS[u.job] || u.job} was stopped while ${stepWords(u.step)}${u.stepSince ? ` (${timeAgo(u.stepSince, now)})` : ''}: `
      + 'its time limit, an abort or a power cut. Details: journalctl -u homeserver-update. The next job, or the morning check, clears this.', true]);
  } else {
    rows.push(['Server', 'Idle']);
  }
  const lastJob = latestRun(u.last, ['all', 'system', 'apps', 'reboot']);
  if (view.state !== 'missing') {
    rows.push(['Last job', lastJob ? `${UPDATE_JOBS[lastJob[0]]}: ${lastRunText(lastJob[1], now)}` : 'none yet', lastJob && lastJob[1].exitCode !== 0]);
    const check = u.last?.check;
    rows.push(['Last check', check && check.exitCode !== 0 ? lastRunText(check, now)
      : `${u.checked ? timeAgo(u.checked, now) : 'not yet'} (every morning, or Check now, which installs nothing)`, check && check.exitCode !== 0]);
  }
  facts('up-now-facts', rows);
  $('up-progress').replaceChildren(...progress);
  $('up-summary').replaceChildren(...(view.busy ? [] : installSummary(u).map(note)));
}

function render(h, ts) {
  const now = Date.now();
  const view = updatesState(h, queued, now);
  queued = view.queued;
  const u = h.updates || {};
  const s = h.system || {};
  const last = u.last || {};
  for (const id of Object.keys(BUTTONS)) $(id).disabled = view.busy;

  sayPoll(view.state === 'missing'
    ? "The server's health status has no updates part: install the new health-status and the update jobs (system/updates/README.md, Install)."
    : now - Date.parse(h.generated) > STALE_MS ? `Status is out of date (updated ${timeAgo(h.generated, now)}). Check health-status.timer on the server.` : '');
  renderNow(h, view, now);

  for (const id of ['up-system-title', 'up-apps-title']) $(id).parentElement.hidden = view.state === 'missing';
  // System: apt's list, the packages that matter first.
  const pkgs = u.packages || [];
  const notes = packageNotes(pkgs).map(note);
  const tsNote = u.checked ? tailscaleNote(ts?.update, u) : null; // before the first check apt's list is unknown
  if (tsNote) notes.push(note(tsNote));
  const held = u.checked ? heldBack(s.updates, pkgs.length) : 0;
  if (held) notes.push(el('li', '', `${held} more can't be installed from here yet (usually Ubuntu's phased roll-out): they arrive over a few days, or from SSH.`));
  $('up-packages').replaceChildren(...notes);
  $('up-all-summary').textContent = pkgs.length > 1 ? `All ${pkgs.length} packages` : pkgs.length ? 'The package' : 'Nothing to install';
  $('up-all-list').replaceChildren(...pkgs.map((p) => el('li', '', packageLine(p))));
  const sys = latestRun(last, ['system', 'all']);
  facts('up-system-facts', [
    ['Ready', !u.checked ? 'not checked yet' : `${pkgs.length}${held ? `, and ${held} held back` : ' (none held back)'}`],
    ['Last run', sys ? `${UPDATE_JOBS[sys[0]]}: ${lastRunText(sys[1], now)}` : 'never', sys && sys[1].exitCode !== 0],
  ]);

  // Apps on moving tags: refreshed in place.
  const byName = new Map((h.containers || []).map((c) => [c.name, c]));
  const apps = u.apps || [];
  $('up-apps-list').replaceChildren(...apps.map((a) => card(a.name, byName.get(a.name),
    a.newer ? 'new build' : a.newer === null ? "couldn't check" : a.name === 'glances' ? 'pinned' : '', a.image,
    // What goes down only where something will: an app that's up to date isn't restarted (Glances' note is about versions).
    [[a.newer === false ? `Up to date.${a.name === 'glances' ? ` ${APP_NOTES.glances}` : ''}`
      : `${a.newer ? 'New build ready.' : "Docker Hub didn't answer at the last check."} ${APP_NOTES[a.name] || ''}`.trim(), a.newer && a.name === 'jellyfin']])));
  if (!apps.length) $('up-apps-list').replaceChildren(el('li', 'device', 'Not checked yet: Check now lists them.'));
  const app = latestRun(last, ['apps', 'all']);
  facts('up-apps-facts', [['Last run', app ? `${UPDATE_JOBS[app[0]]}: ${lastRunText(app[1], now)}` : 'never', app && app[1].exitCode !== 0]]);

  // Restart: only when Ubuntu asks for one. The job refuses otherwise too.
  $('up-reboot-part').hidden = !s.rebootRequired || view.state === 'missing';
  const why = s.rebootFor?.length ? `for ${s.rebootFor.join(', ')}` : 'to finish installing updates';
  $('up-reboot-why').textContent = `Needed ${why}${s.rebootSince ? ` (Ubuntu asked ${timeAgo(s.rebootSince, now)})` : ''}.`;
  facts('up-reboot-facts', [['Last restart from here', lastRunText(last.reboot, now), last.reboot && last.reboot.exitCode !== 0]]);

  // Everything else, by hand.
  const auto = new Set([...Object.keys(APP_NOTES), ...apps.map((a) => a.name)]); // the 6 even before the first check
  $('up-hand').replaceChildren(...(h.containers === null ? [el('li', 'device', "Docker isn't answering, so there's no container list.")]
    : (h.containers || []).filter((c) => !auto.has(c.name)).map((c) => {
      const [tag, reason] = BY_HAND[c.name] || ['', 'Updated by hand: see its README.'];
      return card(c.name, c, tag, c.image, [[reason, false]]);
    })));
}

async function refresh() {
  let res;
  try {
    res = await fetch('/api/health', { cache: 'no-store', redirect: 'manual' });
  } catch {
    res = null;
  }
  if (res && (res.type === 'opaqueredirect' || res.status === 401)) {
    sayPoll('You were signed out (an update restarts sign-in). Whatever was running carries on: reload the page and sign in again.');
    return;
  }
  const h = res?.ok ? await res.json().catch(() => null) : null;
  if (!h) {
    // A 502 while Caddy or the dashboard is recreated; no answer at all while Docker, Tailscale or the server restarts.
    const s = Math.round((Date.now() - lastOk) / 1000);
    const ago = !lastOk ? '' : s < 60 ? ` (last answer ${s} s ago)` : ` (last answer ${timeAgo(new Date(lastOk).toISOString())})`;
    sayPoll(`Can't reach the server${ago}: expected while apps restart during an update. Trying again…`);
    return;
  }
  tailscale = await fetch('/api/tailscale', { cache: 'no-store', redirect: 'manual' }).then((r) => (r.ok ? r.json() : null)).catch(() => tailscale);
  lastOk = Date.now();
  health = h;
  render(h, tailscale);
}

function tick() {
  clearTimeout(timer);
  if (location.hash !== '#updates' || document.hidden) return;
  refresh();
  timer = setTimeout(tick, POLL_MS);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

async function start(job) {
  say(`Asking the server: ${UPDATE_JOBS[job]}…`);
  let res;
  try {
    res = await fetch(`/api/updates/${job}`, {
      method: 'POST', cache: 'no-store', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
  } catch {
    return say("Couldn't reach the server.");
  }
  if (res.type === 'opaqueredirect' || res.status === 401) return say('Your sign-in has expired: reload the page.');
  const json = (res.headers.get('Content-Type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
  // Authelia's and Caddy's refusals are plain text; the updates container's own answers are JSON.
  $('up-refused').hidden = !(res.status === 403 && !json);
  if (res.status === 403 && !json) return say('Refused: use Tailscale or the trusted desktop.');
  if (!json) return say(res.status === 502 ? "Can't reach the updates container. Is it running?" : `Error ${res.status}.`);
  if (!res.ok && res.status !== 409) return say(json.error || `Error ${res.status}.`); // 409: already queued, which is fine
  queued = { job, before: health?.updates?.last?.[job]?.at ?? null, at: Date.now() };
  say('');
  if (health) render(health, tailscale);
  return tick();
}

for (const [id, job] of Object.entries(BUTTONS)) {
  $(id).addEventListener('click', (e) => { if (confirmed(e.currentTarget, QUESTIONS[job])) start(job); });
}

// Called by the router whenever #updates is shown.
export function showUpdates() {
  window.scrollTo(0, 0);
  say('');
  pollSaid = '';
  tick();
}
