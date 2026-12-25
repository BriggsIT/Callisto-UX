// Run: node --test dashboard/stats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  mainDisk, formatBytes, safeUrl, clampPercent, timeAgo, daysUntil, embedId, shortUptime,
  containerLevel, containerWord, appHealth, backupOverdue, healthProblems, mediaWarn,
  parseSettings, SETTINGS_MAX, edgeDirection,
  formatPence, formatKwh, dayRange, parseRates, rateFor, billPeriod, parseEnergy, dayUse, usage, forecast, energyReport, midnight,
  UPDATE_STEPS, JOB_PLANS, stepWords, jobProgress, updatesState, latestRun, lastRunText, stepHint, packageLine, packageNotes, installSummary,
  tailscaleNote, heldBack, stepWarning,
} from './site/stats.js';

process.env.TZ = 'Europe/London'; // the electricity maths counts in local days, as the server does

test('shortUptime fits a readout', () => {
  assert.equal(shortUptime('6 days, 4:12:00'), '6\u00a0days 4\u00a0h');
  assert.equal(shortUptime('1 day, 0:05:59'), '1\u00a0day 0\u00a0h');
  assert.equal(shortUptime('14:03:10'), '14\u00a0h 3\u00a0min');
  assert.equal(shortUptime('0:05:10'), '5\u00a0min');
  assert.equal(shortUptime('up a while'), 'up a while');
});

test('mainDisk picks the largest filesystem', () => {
  assert.equal(mainDisk([{ size: 10, percent: 1 }, { size: 30, percent: 3 }]).percent, 3);
  assert.equal(mainDisk([{ size: 0 }]), null);
  assert.equal(mainDisk([]), null);
  assert.equal(mainDisk(null), null);
});

test('formatBytes uses binary units, like df -h', () => {
  assert.equal(formatBytes(249_108_103_168), '232\u00a0GB');
  assert.equal(formatBytes(1536), '1.5\u00a0KB');
  assert.equal(formatBytes(512), '512\u00a0B');
  assert.equal(formatBytes(undefined), '—');
});

test('safeUrl only allows http and https links', () => {
  assert.equal(safeUrl('https://test.example.com'), 'https://test.example.com/');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('not a url'), null);
  assert.equal(safeUrl(undefined), null);
});

test('clampPercent keeps values in 0-100', () => {
  assert.equal(clampPercent(150), 100);
  assert.equal(clampPercent(-5), 0);
  assert.equal(clampPercent(42.5), 42.5);
  assert.equal(clampPercent(undefined), null);
});

test('timeAgo', () => {
  const now = Date.parse('2026-12-06T19:30:00Z');
  assert.equal(timeAgo('2026-12-06T19:29:40Z', now), 'just now');
  assert.equal(timeAgo('2026-12-06T19:25:00Z', now), '5 min ago');
  assert.equal(timeAgo('2026-12-06T16:30:00Z', now), '3 h ago');
  assert.equal(timeAgo('2026-12-03T19:30:00Z', now), '3 days ago');
  assert.equal(timeAgo(null, now), '');
});

test('daysUntil', () => {
  const now = Date.parse('2026-12-06T19:30:00Z');
  assert.equal(daysUntil('2026-12-16T19:30:00Z', now), 10);
  assert.equal(daysUntil('2026-12-05T19:30:00Z', now), -1);
  assert.equal(daysUntil(undefined, now), null);
});

test('embedId', () => {
  assert.equal(embedId({ id: 'vault', embed: true }), 'vault');
  assert.equal(embedId({ id: 'vault' }), null);
  assert.equal(embedId({ id: 'Vault', embed: true }), null);
  assert.equal(embedId({ id: 'a"><img', embed: true }), null);
  assert.equal(embedId({ embed: true }), null);
  assert.equal(embedId(null), null);
});

const up = (name, health = '') => ({ name, state: 'running', health, status: 'Up 2 hours' });

test('containerLevel and containerWord', () => {
  assert.equal(containerLevel(up('caddy')), 'ok');
  assert.equal(containerLevel(up('vaultwarden', 'healthy')), 'ok');
  assert.equal(containerLevel(up('keys', 'starting')), 'warn');
  assert.equal(containerLevel({ name: 'authelia', state: 'paused', health: '' }), 'warn');
  assert.equal(containerLevel(up('glances', 'unhealthy')), 'bad');
  assert.equal(containerLevel({ name: 'whoami', state: 'exited', health: '' }), 'bad');
  assert.equal(containerLevel({ name: 'x', state: 'restarting', health: '' }), 'bad');
  assert.equal(containerLevel(undefined), 'bad');
  assert.equal(containerWord(up('caddy')), 'running');
  assert.equal(containerWord(up('vaultwarden', 'healthy')), 'healthy');
  assert.equal(containerWord({ state: 'exited' }), 'stopped');
  assert.equal(containerWord({ state: 'paused' }), 'paused');
  assert.equal(containerWord(undefined), 'not found');
});

test('appHealth is the worst of its containers', () => {
  const list = [up('stremio-web'), { name: 'stremio-server', state: 'exited', health: '' }, up('terminal')];
  assert.deepEqual(appHealth(['terminal'], list), { level: 'ok', text: '' });
  assert.deepEqual(appHealth(['stremio-web', 'stremio-server'], list), { level: 'bad', text: 'stremio-server stopped' });
  assert.deepEqual(appHealth(['vaultwarden'], list), { level: 'bad', text: 'vaultwarden not found' });
  assert.deepEqual(appHealth(['authelia'], [{ name: 'authelia', state: 'paused', health: '' }]), { level: 'warn', text: 'authelia paused' });
});

test('backupOverdue after 26 hours or with no success', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  assert.equal(backupOverdue({ lastSuccess: '2026-12-07T03:40:00Z' }, now), false);
  assert.equal(backupOverdue({ lastSuccess: '2026-12-06T09:59:00Z' }, now), true);
  assert.equal(backupOverdue({ lastSuccess: null }, now), true);
  assert.equal(backupOverdue(undefined, now), true);
});

test('healthProblems', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  const good = {
    containers: [up('caddy'), up('vaultwarden', 'healthy')],
    backup: { lastRun: '2026-12-07T03:40:00Z', exitCode: 0, lastSuccess: '2026-12-07T03:40:00Z', next: '2026-12-08T03:35:00Z' },
    certs: [{ name: 'example.com', expires: '2027-02-01T00:00:00Z', error: null }],
    system: { disk: { percent: 12.5 }, rebootRequired: false, updates: 4, tempC: 41 },
  };
  assert.deepEqual(healthProblems(good, now), []);

  const bad = {
    containers: [up('caddy'), { name: 'whoami', state: 'exited', health: '' }],
    backup: { lastRun: '2026-12-07T03:40:00Z', exitCode: 1, lastSuccess: '2026-12-05T03:40:00Z', next: null },
    certs: [
      { name: 'example.com', expires: '2026-12-17T12:00:00Z', error: null },
      { name: '*.example.com', expires: null, error: 'certificate has expired' },
    ],
    system: { disk: { percent: 91 }, rebootRequired: true, updates: null, tempC: 90 },
  };
  assert.deepEqual(healthProblems(bad, now), [
    'whoami is stopped.',
    'The last backup failed (exit code 1).',
    'Last successful backup 2 days ago.',
    'The certificate for example.com expires in 10 days.',
    "Can't check the certificate for *.example.com: certificate has expired.",
    'The disk is 91% full.',
    'A reboot is needed to finish installing updates.',
    'The CPU is at 90 °C.',
  ]);

  assert.deepEqual(healthProblems({ backup: {} }, now), ['No successful backup recorded.']);
});

test('the media filesystem: missing, short of room, fine, or not in the file', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  const ok = { backup: { lastSuccess: '2026-12-07T03:40:00Z' } };
  const GB = 1024 ** 3;
  const media = (m) => healthProblems({ ...ok, system: { media: m } }, now);
  assert.deepEqual(media(null), ["The media filesystem (/mnt/media) isn't mounted."]);
  assert.deepEqual(media({ percent: 80, free: 30 * GB }), ["The media filesystem has 30.0\u00a0GB free: keep 40 GB for Jellyfin's transcodes."]);
  assert.deepEqual(media({ percent: 50, free: 70 * GB }), []);
  assert.deepEqual(healthProblems({ ...ok, system: {} }, now), []);
  assert.equal(mediaWarn(undefined), false);
  assert.equal(mediaWarn(null), true);
  assert.equal(mediaWarn({ free: 39 * GB }), true);
});

// Settings (site/settings.js): what's stored in localStorage is untrusted.
const KNOWN = { nav: ['home', 'keys', 'files', 'vault'], stats: ['cpu', 'mem', 'uptime'] };
const DEFAULTS = {
  v: 1, clock: 'full', reloadOnTheme: true,
  nav: { order: ['home', 'keys', 'files', 'vault'], off: [] }, stats: { order: ['cpu', 'mem', 'uptime'], off: [] },
};
const stored = (s) => parseSettings(JSON.stringify(s), KNOWN);

test('parseSettings: nothing stored, or anything unreadable, gives the defaults without throwing', () => {
  for (const json of [null, undefined, '', '{', 'null', '42', '"text"', '[]', '{"v":2,"clock":"off"}', '{"clock":"off"}', '{"v":"1","clock":"off"}']) {
    assert.deepEqual(parseSettings(json, KNOWN), DEFAULTS, String(json));
  }
  assert.deepEqual(parseSettings({ v: 1, clock: 'off' }, KNOWN), DEFAULTS); // not a string
  const big = JSON.stringify({ v: 1, clock: 'off', pad: 'x'.repeat(SETTINGS_MAX) });
  assert.deepEqual(parseSettings(big, KNOWN), DEFAULTS);
  assert.notEqual(parseSettings(null, KNOWN).nav.order, KNOWN.nav); // a copy: Edit layout moves items within it
  assert.equal(parseSettings(JSON.stringify({ v: 1, clock: 'off', pad: 'x'.repeat(SETTINGS_MAX - 40) }), KNOWN).clock, 'off'); // just under the cap
});

test('parseSettings: keeps valid choices, drops unknown keys, wrong types give the default', () => {
  assert.deepEqual(stored({ v: 1, clock: 'time', reloadOnTheme: false }), { ...DEFAULTS, clock: 'time', reloadOnTheme: false });
  for (const clock of ['full', 'noseconds', 'time', 'off']) assert.equal(stored({ v: 1, clock }).clock, clock);
  const odd = stored({ v: 1, clock: 'sundial', reloadOnTheme: 'no', theme: 'x', tiles: { order: ['x'] } });
  assert.deepEqual(odd, DEFAULTS);
  assert.deepEqual(Object.keys(odd), ['v', 'clock', 'reloadOnTheme', 'nav', 'stats']);
  assert.deepEqual(parseSettings('{"v":1,"__proto__":{"clock":"off","polluted":true},"constructor":{"prototype":{"polluted":true}}}', KNOWN), DEFAULTS);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(stored({ v: 1, nav: 'files', stats: { order: 'cpu', off: { 0: 'cpu' } } }), DEFAULTS);
  assert.deepEqual(parseSettings('{"v":1,"clock":"time"}'), { v: 1, clock: 'time', reloadOnTheme: true }); // no lists known yet
});

test('parseSettings: lists drop unknown ids and repeats, and add new ids at the end, shown', () => {
  const s = stored({ v: 1, nav: { order: ['vault', 7, 'gone', 'files', 'vault', null, { id: 'home' }], off: ['files', 'files', 'gone', 'keys'] } });
  // keys is hidden but missing from the stored order (new, say): it comes back at the end, shown.
  assert.deepEqual(s.nav, { order: ['vault', 'files', 'home', 'keys'], off: ['files'] });
  assert.deepEqual(s.stats, DEFAULTS.stats);
  assert.deepEqual(stored({ v: 1, stats: { order: ['uptime', 'cpu', 'mem'], off: ['uptime', 'mem'] } }).stats, { order: ['uptime', 'cpu', 'mem'], off: ['uptime', 'mem'] });
  // An app removed from apps.json is forgotten; the list is always every known id once.
  const nav = parseSettings(JSON.stringify({ v: 1, nav: { order: ['files', 'vault', 'home', 'keys'], off: ['vault'] } }), { nav: ['home', 'keys', 'files'] }).nav;
  assert.deepEqual(nav, { order: ['files', 'home', 'keys'], off: [] });
});

// Electricity (site/energy.js, system/energy-status/, site/energy-rates.json).
const RATES = parseRates({ bill_day: 13, rates: [{ from: '2026-11-13', pence: 25, note: 'the first rate' }] });
const energy = (measured = {}, estimated = {}, averageW = null) => parseEnergy({ generated: '2026-12-15T14:00:00Z', since: '2026-12-01T10:00:00Z', measured, estimated, averageW });
const days = (from, n, value) => Object.fromEntries(Array.from({ length: n }, (_, i) => [new Date(midnight(from) + (i + 0.5) * 86400000).toISOString().slice(0, 10), value]));

test('formatPence: whole pence under £1, then pounds', () => {
  assert.equal(formatPence(0), '0p');
  assert.equal(formatPence(7.4), '7p');
  assert.equal(formatPence(99.4), '99p');
  assert.equal(formatPence(99.6), '£1.00'); // rounds to 100p first
  assert.equal(formatPence(307.2), '£3.07');
  assert.equal(formatPence(12345.4), '£123.45');
  assert.equal(formatPence(null), '—');
  assert.equal(formatPence(NaN), '—');
});

test('formatKwh and dayRange', () => {
  assert.equal(formatKwh(0.314), '0.31\u00a0kWh');
  assert.equal(formatKwh(17.64), '17.6\u00a0kWh');
  assert.equal(formatKwh(207.4), '207\u00a0kWh');
  assert.equal(formatKwh(null), '—');
  assert.equal(dayRange('2026-11-13', '2026-12-12'), '13 Nov to 12 Dec 2026');
  assert.equal(dayRange('2026-12-13', '2027-01-12'), '13 Dec 2026 to 12 Jan 2027');
});

test('parseRates keeps good entries in date order and ignores the rest', () => {
  const r = parseRates({
    bill_day: 13,
    rates: [
      { from: '2027-04-01', pence: 27.1 },
      { from: '2026-11-13', pence: 25, note: 'the first rate' },
      { from: '2026-02-30', pence: 20 }, { from: 'tomorrow', pence: 20 }, { from: '2026-12-01', pence: '25' },
      { from: '2026-12-01', pence: 0 }, { from: '2026-12-01', pence: -3 }, { from: '2026-12-01', pence: 5000 },
      { from: '2026-12-01', pence: NaN }, { pence: 20 }, null, 7, { from: '2026-12-02', pence: 26, note: { x: 1 } },
    ],
  });
  assert.deepEqual(r, { billDay: 13, rates: [
    { from: '2026-11-13', pence: 25, note: 'the first rate' },
    { from: '2026-12-02', pence: 26, note: '' },
    { from: '2027-04-01', pence: 27.1, note: '' },
  ] });
  for (const bad of [0, 29, '13', 13.5, null]) assert.equal(parseRates({ bill_day: bad }).billDay, 1, String(bad));
  for (const raw of [null, undefined, [], 'x', 42, { rates: 'x' }]) assert.deepEqual(parseRates(raw), { billDay: 1, rates: [] });
  assert.equal(parseRates({ rates: [{ from: '2026-11-13', pence: 25, note: 'x'.repeat(500) }] }).rates[0].note.length, 200);
});

test('rateFor: the latest rate on or before the day, the first one before any', () => {
  const { rates } = parseRates({ rates: [{ from: '2026-11-13', pence: 25 }, { from: '2027-04-01', pence: 27.1 }] });
  assert.equal(rateFor(rates, '2026-10-01').pence, 25);
  assert.equal(rateFor(rates, '2026-11-13').pence, 25);
  assert.equal(rateFor(rates, '2027-03-31').pence, 25);
  assert.equal(rateFor(rates, '2027-04-01').pence, 27.1); // a future-dated rate, from its own day
  assert.equal(rateFor([], '2026-12-15'), null);
});

test('billPeriod: the 13th to the 12th', () => {
  assert.deepEqual(billPeriod('2026-12-15', 13), { start: '2026-12-13', end: '2027-01-12', next: '2027-01-13' });
  assert.deepEqual(billPeriod('2026-12-13', 13), { start: '2026-12-13', end: '2027-01-12', next: '2027-01-13' });
  assert.deepEqual(billPeriod('2026-12-12', 13), { start: '2026-11-13', end: '2026-12-12', next: '2026-12-13' });
  assert.deepEqual(billPeriod('2027-01-05', 13), { start: '2026-12-13', end: '2027-01-12', next: '2027-01-13' });
  assert.deepEqual(billPeriod('2027-02-28', 1), { start: '2027-02-01', end: '2027-02-28', next: '2027-03-01' });
});

test('parseEnergy: not the file gives null; bad days and fields are dropped', () => {
  for (const raw of [null, 'x', [], {}, { generated: 'soon' }, { generated: 7 }, 42]) assert.equal(parseEnergy(raw), null, JSON.stringify(raw));
  const e = parseEnergy({
    generated: '2026-12-15T14:00:00Z', since: 7, restW: 10, now: { cpu: 12.3, rest: 10, total: 'x' }, averageW: 0,
    measured: { '2026-12-14': { kwh: 0.5, hours: 24 }, '2026-12-15': { kwh: -1, hours: 3 }, '2026-02-30': { kwh: 1, hours: 1 }, junk: {}, '2026-12-13': { kwh: 0.1, hours: 26 } },
    estimated: { '2026-12-01': { hours: 6 }, '2026-12-02': { hours: '6' }, '2026-12-03': null },
    zones: ['package-0', 7], note: '', error: 'No CPU energy counter',
  });
  assert.deepEqual(e, {
    generated: '2026-12-15T14:00:00Z', since: null, restW: 10, now: null, averageW: null,
    measured: { '2026-12-14': { kwh: 0.5, hours: 24 } }, estimated: { '2026-12-01': { hours: 6 } },
    zones: ['package-0'], note: null, journal: null, error: 'No CPU energy counter',
  });
  assert.deepEqual(parseEnergy({ generated: '2026-12-15T14:00:00Z', measured: [1, 2], estimated: 'x' }).measured, {});
  const autumn = { '2026-10-25': { kwh: 0.5, hours: 25 } }; // the day the clocks go back
  assert.deepEqual(parseEnergy({ generated: '2026-12-15T14:00:00Z', measured: autumn }).measured, autumn);
});

test('dayUse: measured, estimated at the average, or both', () => {
  const e = energy({ '2026-12-01': { kwh: 0.3, hours: 14 }, '2026-12-02': { kwh: 0.6, hours: 24 } }, { '2026-11-30': { hours: 24 }, '2026-12-01': { hours: 10 } }, 25);
  assert.deepEqual(dayUse(e, '2026-12-02'), { hours: 24, kwh: 0.6, kind: 'measured' });
  assert.deepEqual(dayUse(e, '2026-11-30'), { hours: 24, kwh: 0.6, kind: 'estimated' }); // 24 h at 25 W
  assert.deepEqual(dayUse(e, '2026-12-01'), { hours: 24, kwh: 0.55, kind: 'mixed' }); // 0.3 + 10 h at 25 W
  assert.equal(dayUse(e, '2026-11-29'), null);
  assert.equal(dayUse({ ...e, averageW: null }, '2026-11-30').kwh, null); // nothing measured yet to estimate with
});

test('usage: a hand check, 0.4 kWh a day for 30 days at 25p is £3.00', () => {
  const e = energy(days('2026-11-13', 30, { kwh: 0.4, hours: 24 }), {}, 16.7);
  const u = usage(e, RATES.rates, '2026-11-13', '2026-12-12');
  assert.equal(u.hours, 720);
  assert.ok(Math.abs(u.kwh - 12) < 1e-9);
  assert.ok(Math.abs(u.pence - 300) < 1e-9);
  assert.equal(formatPence(u.pence), '£3.00');
  assert.equal(u.kind, 'measured');
});

test('usage: each day at its own rate; kinds; days with no record; no rate', () => {
  const { rates } = parseRates({ rates: [{ from: '2026-11-13', pence: 25 }, { from: '2026-12-01', pence: 30 }] });
  const e = energy({ '2026-11-30': { kwh: 1, hours: 24 }, '2026-12-01': { kwh: 1, hours: 24 } }, { '2026-11-29': { hours: 24 } }, 50);
  const u = usage(e, rates, '2026-11-28', '2026-12-01');
  assert.equal(u.hours, 72);
  assert.ok(Math.abs(u.kwh - 3.2) < 1e-9); // 1.2 (24 h at 50 W) + 1 + 1
  assert.ok(Math.abs(u.pence - (2.2 * 25 + 30)) < 1e-9);
  assert.equal(u.kind, 'mixed');
  assert.equal(usage(e, rates, '2026-11-29', '2026-11-29').kind, 'estimated');
  assert.deepEqual(usage(e, rates, '2026-10-01', '2026-10-31'), { hours: 0, kwh: 0, pence: 0, kind: 'none' });
  assert.equal(usage(e, [], '2026-11-30', '2026-11-30').pence, null);
  assert.equal(usage({ ...e, averageW: null }, rates, '2026-11-29', '2026-11-30').kwh, null);
});

test('forecast: 24 hours a day at a steady wattage, 23 or 25 hours when the clocks change, each day at its rate', () => {
  const { rates } = parseRates({ rates: [{ from: '2026-11-13', pence: 25 }, { from: '2027-04-01', pence: 30 }] });
  const day = (d) => forecast(midnight(d), midnight(d) + 86400000 * 3, 20, rates); // three days from local midnight, in ms
  assert.ok(Math.abs(forecast(midnight('2026-12-20'), midnight('2026-12-21'), 20, rates).kwh - 0.48) < 1e-9);
  assert.ok(Math.abs(forecast(midnight('2026-10-25'), midnight('2026-10-26'), 20, rates).kwh - 0.5) < 1e-9);
  assert.ok(Math.abs(forecast(midnight('2027-03-28'), midnight('2027-03-29'), 20, rates).kwh - 0.46) < 1e-9);
  const spring = forecast(midnight('2027-03-31'), midnight('2027-04-02'), 20, rates);
  assert.ok(Math.abs(spring.pence - 0.48 * 25 - 0.48 * 30) < 1e-9); // the new rate from its day
  assert.ok(Math.abs(day('2026-12-20').kwh - 1.44) < 1e-9);
  assert.deepEqual(forecast(0, 86400000, null, rates), { kwh: null, pence: null });
  assert.equal(forecast(midnight('2026-12-20'), midnight('2026-12-21'), 20, []).pence, null);
});

test('energyReport: this bill so far and projected, previous periods back to the first day, the future', () => {
  const now = Date.parse('2026-12-15T12:00:00Z'); // midday: 12 hours of today left
  const measured = { '2026-12-13': { kwh: 0.5, hours: 24 }, '2026-12-14': { kwh: 0.5, hours: 24 }, '2026-12-15': { kwh: 0.25, hours: 12 } };
  const estimated = { ...days('2026-10-01', 73, { hours: 20 }) }; // 1 Oct to 12 Dec
  const r = energyReport(energy(measured, estimated, 20), RATES, now);

  assert.equal(r.today.day, '2026-12-15');
  assert.equal(r.today.rate.pence, 25);
  assert.equal(r.today.kwh, 0.25);

  assert.equal(r.current.start, '2026-12-13');
  assert.equal(r.current.end, '2027-01-12');
  assert.equal(r.current.soFar.kind, 'measured');
  assert.ok(Math.abs(r.current.soFar.kwh - 1.25) < 1e-9);
  // the rest of today and 28 more days, 24 h at 20 W: 0.24 + 28 * 0.48
  assert.ok(Math.abs(r.current.projected.kwh - (1.25 + 0.24 + 28 * 0.48)) < 1e-9);
  assert.ok(Math.abs(r.current.projected.pence - r.current.projected.kwh * 25) < 1e-9);

  assert.deepEqual(r.previous.map((p) => [p.start, p.end, p.kind, p.hours]), [
    ['2026-11-13', '2026-12-12', 'estimated', 600],
    ['2026-10-13', '2026-11-12', 'estimated', 620],
    ['2026-10-01', '2026-10-12', 'estimated', 240], // the journal starts on 1 Oct, so that period shows from there
  ]);
  assert.ok(Math.abs(r.previous[0].kwh - 12) < 1e-9); // 600 h at 20 W
  assert.ok(Math.abs(r.previous[0].pence - 12 * 25) < 1e-9);

  assert.deepEqual([r.next.start, r.next.end], ['2027-01-13', '2027-02-12']);
  assert.ok(Math.abs(r.next.kwh - 31 * 0.48) < 1e-9);
  assert.deepEqual([r.year.start, r.year.end], ['2027-01-13', '2028-01-12']);
  assert.ok(Math.abs(r.year.kwh - 365 * 0.48) < 1e-9); // the clock changes cancel out over the year
});

test('energyReport: a mixed period, the first minutes, and no rate', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const mixed = energyReport(energy({ '2026-12-10': { kwh: 0.3, hours: 14 } }, { '2026-12-01': { hours: 24 }, '2026-12-10': { hours: 10 } }, 20), RATES, now);
  assert.equal(mixed.previous[0].kind, 'mixed');
  assert.equal(mixed.previous.length, 1);

  const first = energyReport(energy(), RATES, now);
  assert.deepEqual(first.previous, []);
  assert.deepEqual(first.current.soFar, { hours: 0, kwh: 0, pence: 0, kind: 'none' });
  assert.deepEqual(first.current.projected, { kwh: null, pence: null });
  assert.equal(first.next.kwh, null);

  const noRate = energyReport(energy({ '2026-12-14': { kwh: 0.5, hours: 24 } }, {}, 20), parseRates(null), now);
  assert.equal(noRate.current.soFar.kwh, 0.5);
  assert.equal(noRate.current.soFar.pence, null);
  assert.equal(noRate.today.rate, null);
  assert.equal(noRate.year.pence, null);
});

test('energy-rates.json: the bill day and every rate are accepted', () => {
  const raw = JSON.parse(readFileSync(new URL('./site/energy-rates.json', import.meta.url), 'utf8'));
  const r = parseRates(raw);
  assert.equal(r.billDay, raw.bill_day);
  assert.equal(r.rates.length, raw.rates.length);
});

// Updates page

test("the update script's steps are the ones the page knows, and every job's plan uses only those", () => {
  const script = readFileSync(new URL('../system/updates/homeserver-update.sh', import.meta.url), 'utf8');
  const dirs = script.match(/^APP_DIRS=\(([^)]*)\)/m)[1].split(/\s+/);
  const named = new Set();
  for (const [, name] of script.matchAll(/(?:^\s*|[;{]\s*)step ("[^"]+"|[\w-]+)/gm)) {
    const unquoted = name.replaceAll('"', '');
    for (const dir of unquoted.includes('$dir') ? dirs : [null]) named.add(dir ? unquoted.replace('$dir', dir) : unquoted);
  }
  assert.deepEqual([...named].sort(), Object.keys(UPDATE_STEPS).sort());
  for (const [job, plan] of Object.entries(JOB_PLANS)) for (const step of plan) assert.ok(UPDATE_STEPS[step], `${job}: ${step}`);
  assert.deepEqual(Object.keys(JOB_PLANS).sort(), script.match(/^JOBS=\(([^)]*)\)/m)[1].split(/\s+/).sort());
});

test('stepWords and jobProgress: done, now and next, in words', () => {
  assert.equal(stepWords('space', 0), 'check free space');
  assert.equal(stepWords('space', 1), 'checked free space');
  assert.equal(stepWords('jellyfin-backup'), 'backing up first if Jellyfin has a new build');
  assert.equal(stepWords('something new'), 'something new');
  const p = jobProgress('system', 'apt');
  assert.deepEqual(p.done, ['checked that no backup is running', 'checked free space',
    'checked the Caddy, Authelia and dashboard configs', 'saved the Zomboid world']);
  assert.equal(p.now, 'installing the system updates');
  assert.deepEqual(p.next, ['check every app came back', "list what's pending"]);
  assert.deepEqual(jobProgress('all', null), { done: [], now: null, next: [] });
  assert.deepEqual(jobProgress('all', 'odd'), { done: [], now: 'odd', next: [] });
  assert.equal(jobProgress('reboot', 'restarting').next.length, 0);
});

test('updatesState: missing, running, queued, late, interrupted, idle', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const last = { system: { at: '2026-12-19T10:00:00Z', started: '2026-12-19T09:53:00Z', exitCode: 0, step: 'listing' } };
  const h = (u) => ({ updates: { running: false, interrupted: false, last, ...u } });
  assert.deepEqual(updatesState({}, null, now), { state: 'missing', busy: true, queued: null });
  assert.deepEqual(updatesState(null, null, now).state, 'missing');
  assert.deepEqual(updatesState(h({ running: true }), { job: 'system', before: last.system.at, at: now }, now), { state: 'running', busy: true, queued: null });
  const q = { job: 'system', before: last.system.at, at: now - 5000 };
  assert.deepEqual(updatesState(h({}), q, now), { state: 'queued', busy: true, queued: q });
  assert.equal(updatesState(h({}), { ...q, at: now - 61000 }, now).state, 'late');
  // It ran between two polls: a newer result.
  assert.deepEqual(updatesState(h({ last: { system: { ...last.system, at: '2026-12-20T09:59:58Z' } } }), q, now), { state: 'idle', busy: false, queued: null });
  // Never run before: before is null until there's a result.
  const q2 = { job: 'check', before: null, at: now };
  assert.equal(updatesState(h({}), q2, now).state, 'queued');
  assert.equal(updatesState(h({ interrupted: true }), null, now).state, 'interrupted');
  assert.equal(updatesState(h({ interrupted: true }), null, now).busy, false);
  assert.equal(updatesState(h({}), null, now).state, 'idle');
});

test('latestRun and lastRunText: the most recent result, how long it took, and why it failed', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const ok = { at: '2026-12-20T07:00:00Z', started: '2026-12-20T06:53:00Z', exitCode: 0, step: 'listing' };
  const failed = { at: '2026-12-20T09:00:00Z', started: '2026-12-20T08:59:00Z', exitCode: 75, step: 'backup' };
  assert.deepEqual(latestRun({ system: ok, all: failed, apps: null }, ['system', 'all', 'apps']), ['all', failed]);
  assert.equal(latestRun({}, ['all']), null);
  assert.equal(lastRunText(ok, now), 'OK, 3 h ago (took 7 min)');
  assert.equal(lastRunText({ ...ok, started: ok.at }, now), 'OK, 3 h ago (took under a minute)');
  assert.equal(lastRunText(failed, now), `failed while checking that no backup is running (exit 75), 1 h ago. ${stepHint('backup')}`);
  assert.match(lastRunText({ ...failed, step: 'configs', exitCode: 1 }, now), /doesn't validate, so nothing changed/);
  assert.match(lastRunText({ ...failed, step: 'pull jellyfin', exitCode: 18 }, now), /journalctl -u homeserver-update/);
  assert.equal(lastRunText({ ...ok, step: 'restarting' }, now), 'restarted, 3 h ago');
  assert.equal(lastRunText(null, now), 'never');
});

const PKGS = [
  { name: 'containerd.io', from: '2.2.1-1', to: '2.2.2-1' }, { name: 'docker-ce', from: '5:29.4.3-1', to: '5:29.5.1-1' },
  { name: 'linux-image-7.0.0-18-generic', from: null, to: '7.0.0-18.18' }, { name: 'tailscale', from: '1.90.6', to: '1.92.2' },
  { name: 'python3-urllib3', from: '2.5.0-1', to: '2.5.0-1ubuntu0.1' },
];

test('packageNotes: the packages that matter, one line per effect, Docker and Tailscale as warnings', () => {
  assert.deepEqual(packageNotes(PKGS), [
    { text: 'containerd.io 2.2.1-1 → 2.2.2-1, docker-ce 29.4.3-1 → 29.5.1-1: every app restarts for about a minute and everyone is signed out; Zomboid is saved first.', warn: true },
    { text: 'tailscale 1.90.6 → 1.92.2: Tailscale drops for a few seconds; this page reconnects by itself.', warn: true },
    { text: 'linux-image-7.0.0-18-generic (new) 7.0.0-18.18: the new kernel is used after the next restart.', warn: false },
  ]);
  assert.deepEqual(packageNotes([{ name: 'python3-urllib3', from: '1', to: '2' }]), []);
  // Docker's epoch and distro tag go; Ubuntu's own revisions stay, so the two sides never look the same.
  assert.equal(packageLine({ name: 'docker-ce', from: '5:29.4.3-1~ubuntu.26.04~resolute', to: '5:29.5.1-1~ubuntu.26.04~resolute' }), 'docker-ce 29.4.3-1 → 29.5.1-1');
  assert.equal(packageLine({ name: 'openssh-server', from: '1:10.2p1-2ubuntu3', to: '1:10.2p1-2ubuntu3.1' }), 'openssh-server 10.2p1-2ubuntu3 → 10.2p1-2ubuntu3.1');
  assert.deepEqual(packageNotes(undefined), []);
});

test('installSummary: what Install everything would do today', () => {
  const apps = [{ name: 'whoami', newer: true }, { name: 'jellyfin', newer: true }, { name: 'keys', newer: null }, { name: 'dashboard', newer: false }];
  const checked = '2026-12-20T07:50:00Z';
  assert.deepEqual(installSummary({ checked, packages: PKGS, apps }), [
    { text: 'Install everything: 5 system updates, including Docker, Tailscale and a new kernel. Every app restarts for about a minute, everyone is signed out, a playing film stops and Tailscale drops for a few seconds.', warn: true },
    { text: 'Then it refreshes the 2 apps with new builds (whoami, jellyfin): Jellyfin backs up first, and a playing film stops. It never restarts the server: that has its own button.', warn: true },
  ]);
  assert.deepEqual(installSummary({ checked, packages: [PKGS[4]], apps: [] }), [
    { text: 'Install everything: 1 system update.', warn: false },
    { text: 'No app has a new build. It never restarts the server: that has its own button.', warn: false },
  ]);
  assert.equal(installSummary({ checked }).length, 2);
  // Before the first check (or while every check fails), "no system updates" would be a guess.
  assert.deepEqual(installSummary({ checked: null, packages: [], apps: [] }), [{ text: 'Not checked yet: Check now lists what Install everything would do.', warn: false }]);
  assert.equal(installSummary(undefined).length, 1);
});

test("tailscaleNote: Home's \"Tailscale x is available\", answered", () => {
  const update = { latest: '1.92.2' };
  assert.equal(tailscaleNote(null, {}), null);
  assert.equal(tailscaleNote(update, { packages: PKGS }).warn, false);
  assert.match(tailscaleNote(update, { packages: [], tailscaleApt: true }).text, /apt doesn't offer it yet/);
  assert.match(tailscaleNote(update, { packages: [] }).text, /apt doesn't offer it yet/); // a health file without the field
  const notApt = tailscaleNote(update, { packages: [], tailscaleApt: false });
  assert.equal(notApt.warn, true);
  assert.match(notApt.text, /isn't installed from apt, so this page can't update it/);
});

test('heldBack and stepWarning', () => {
  assert.equal(heldBack(20, 17), 3);
  assert.equal(heldBack(17, 17), 0);
  assert.equal(heldBack(null, 3), 0);
  assert.match(stepWarning('apt', PKGS), /^Docker is in the list.*Tailscale is in the list/);
  assert.equal(stepWarning('apt', [PKGS[4]]), '');
  assert.equal(stepWarning('restart dashboard'), 'This page reloads in a moment.');
  assert.equal(stepWarning('space'), '');
});

test("healthProblems: Docker not answering (containers null) is a problem, not All OK", () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const h = { containers: null, backup: { lastSuccess: '2026-12-20T03:35:00Z', exitCode: 0 }, certs: [], system: {} };
  assert.deepEqual(healthProblems(h, now), ["Docker isn't answering, so the containers can't be checked."]);
  assert.deepEqual(healthProblems({ ...h, containers: [] }, now), []);
});

test('edgeDirection: just outside either end of a row that scrolls, only while there is more that way', () => {
  // A row from x 100 to 600 with 300 px more to scroll; each zone is the 24 px past an end, not the links
  assert.equal(edgeDirection(590, 100, 600, 0, 300), 0); // inside the right end: over a link, it holds still
  assert.equal(edgeDirection(598, 100, 600, 0, 300), 1); // its last 2 px (rounding)
  assert.equal(edgeDirection(620, 100, 600, 0, 300), 1); // past it, in the gap before the clock
  assert.equal(edgeDirection(625, 100, 600, 0, 300), 0); // further: the clock's side
  assert.equal(edgeDirection(610, 100, 600, 300, 300), 0); // already at the end
  assert.equal(edgeDirection(610, 100, 600, 299.5, 300), 0); // within a pixel of it (fractional scrolling)
  assert.equal(edgeDirection(90, 100, 600, 0, 300), 0); // at the start: nothing back there
  assert.equal(edgeDirection(90, 100, 600, 40, 300), -1); // the bar's padding before the row
  assert.equal(edgeDirection(110, 100, 600, 40, 300), 0); // inside the left end: over a link
  assert.equal(edgeDirection(75, 100, 600, 40, 300), 0); // further out
  assert.equal(edgeDirection(350, 100, 600, 40, 300), 0); // the middle
  assert.equal(edgeDirection(610, 100, 600, 0, 0), 0); // everything fits
  assert.equal(edgeDirection(610, 100, 600, 0, 1), 0); // a pixel of rounding isn't overflow
});
