// Electricity: Home's card (data-id "power") and the Energy page (#energy). The figures are energy.json, which the
// host rewrites every 60 s (system/energy-status/): kWh and hours per day, measured or from the journal. The rates
// are energy-rates.json, beside this file. The maths is in stats.js (energyReport), tested in ../stats.test.mjs.
import { parseEnergy, parseRates, energyReport, formatPence, formatKwh, dayRange, midnight, timeAgo } from './stats.js';

const $ = (id) => document.getElementById(id);
const STALE_MS = 3 * 60 * 1000;
const KIND = { measured: 'measured', estimated: 'estimated', mixed: 'mixed', none: 'no record' };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const watts = (w) => `${Math.round(w)}\u00a0W`; // no-break spaces: a unit never wraps away from its number
const hours = (h) => `${h < 10 ? h.toFixed(1) : Math.round(h)}\u00a0h`;
const num = (s) => s.split(/\s/)[0]; // the number alone, in the table: the column heading has the unit
const day = (d) => new Date(midnight(d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const date = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// kWh and cost together. No kWh: nothing measured yet to estimate with. No cost: no rate in energy-rates.json.
const spend = ({ kwh, pence }) => (kwh === null ? 'not known yet' : `${formatKwh(kwh)}, ${pence === null ? 'no rate' : formatPence(pence)}`);

function facts(id, rows) {
  $(id).replaceChildren(...rows.flatMap(([label, value]) => [el('dt', '', label), el('dd', '', value)]));
}

const SIGNED_OUT = 'You were signed out (an update restarts sign-in): reload the page and sign in again.';
async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store', redirect: 'manual' });
  if (res.type === 'opaqueredirect' || res.status === 401) throw new Error(SIGNED_OUT);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function unavailable(why) {
  $('power-value').textContent = '—';
  $('power-today').textContent = 'Unavailable right now';
  $('power-bill').textContent = '';
  $('energy-status').textContent = why === SIGNED_OUT ? SIGNED_OUT : 'Electricity figures are unavailable right now.';
}

function paint(e, rates) {
  const now = Date.now();
  const r = energyReport(e, rates, now);
  const stale = now - Date.parse(e.generated) > STALE_MS;
  const live = e.now && !stale ? e.now : null;
  const rate = r.today.rate;

  // The card: power now, today, this bill so far
  const early = !live && !Object.keys(e.measured).length; // the first minute: nothing counted yet
  $('power-value').textContent = live ? watts(live.total) : '—';
  $('power-today').textContent = e.error ? 'Not measuring right now'
    : stale ? 'Figures out of date'
      : early ? 'Measuring: figures in a minute'
        : `Today ${formatKwh(r.today.kwh)}${r.today.pence === null ? '' : `, ${formatPence(r.today.pence)}`}`;
  const bill = r.current.soFar.pence;
  $('power-bill').textContent = !rate ? 'No unit rate set' : early || bill === null ? '' : `This bill ${formatPence(bill)} so far`;

  facts('energy-now', [
    ['Power', live ? `${watts(live.total)}: CPU ${watts(live.cpu)} + the rest ${watts(live.rest)}` : e.error ? 'not measuring' : 'not measured yet'],
    ['Today so far', `${spend(r.today)} (${hours(r.today.hours)} on)`],
    ['Rate', rate ? `${rate.pence.toFixed(2)}p per kWh from ${day(rate.from)}${rate.note ? ` (${rate.note})` : ''}, in energy-rates.json` : 'none: add one to dashboard/site/energy-rates.json'],
    ['Average', e.averageW === null ? 'not measured yet' : `${watts(e.averageW)} since counting started${e.since ? ` (${date(e.since)})` : ''}`],
  ]);

  const { soFar, projected } = r.current;
  facts('energy-current', [
    ['Bill period', dayRange(r.current.start, r.current.end)],
    ['So far', `${spend(soFar)} (${hours(soFar.hours)} on, ${KIND[soFar.kind]})`],
    ['Projected', `${spend(projected)}, at the average from now on`],
  ]);

  const rows = r.previous.map((p) => {
    const tr = el('tr');
    const th = el('th', '', dayRange(p.start, p.end));
    th.scope = 'row';
    th.append(el('span', 'energy-kind', KIND[p.kind]));
    tr.append(th, el('td', '', num(hours(p.hours))), el('td', '', num(formatKwh(p.kwh))), el('td', '', formatPence(p.pence)));
    return tr;
  });
  if (!rows.length) {
    const td = el('td', '', 'Nothing from before this bill period yet.');
    td.colSpan = 4;
    rows.push(el('tr'));
    rows[0].append(td);
  }
  $('energy-previous').replaceChildren(...rows);

  facts('energy-future', [
    ['Next bill period', `${dayRange(r.next.start, r.next.end)}: ${spend(r.next)}`],
    ['Next 12 months', `${dayRange(r.year.start, r.year.end)}: ${spend(r.year)}`],
    ['Based on', e.averageW === null ? 'the average, once there is one' : `${watts(e.averageW)} all day, every day, at each day's rate`],
  ]);

  const rest = e.restW === null ? 'an allowance' : watts(e.restW);
  $('energy-how').replaceChildren(...[
    'W (watts) is the power it draws at a moment. kWh (kilowatt-hours) is the energy used over time, which is what the bill charges for: 1 kWh is 1,000 W for an hour, or 25 W for 40 hours.',
    `Every minute the server reads the CPU's own energy counter (Intel RAPL: ${e.zones.join(' and ') || 'the package'}), and adds ${rest} for the rest of the machine: board, memory, SSDs, fan and the power supply's losses.`,
    `Roughly right to 20 or 30 percent, until the ${e.restW === null ? 'allowance' : rest} is checked with a plug-in power meter (system/energy-status/README.md).`,
    'Before counting started, the hours the server was on come from the systemd journal, priced at the average measured since.',
    'The standing charge isn\'t included: it\'s paid with the server off too.',
    e.note,
    e.journal && `The journal couldn't be read: ${e.journal}`,
  ].filter(Boolean).map((text) => el('li', '', text)));

  $('energy-status').textContent = e.error ? `Not measuring: ${e.error}`
    : stale ? `Electricity figures are out of date (updated ${timeAgo(e.generated, now)}). Check energy-status.timer on the server.`
      : !rate ? 'No unit rate: add one to dashboard/site/energy-rates.json.' : '';
}

async function refreshEnergy() {
  let rates = parseRates(null); // missing or broken: no rate, the rest still shows
  try {
    rates = parseRates(await getJson('energy-rates.json'));
  } catch {
    // Said under the figures (no rate).
  }
  let e = null;
  let why = '';
  try {
    e = parseEnergy(await getJson('/api/energy'));
  } catch (err) {
    why = err.message; // unavailable, below
  }
  if (e) paint(e, rates);
  else unavailable(why);
}

// Called by the router whenever #energy is shown: fresh figures straight away.
export function showEnergy() {
  refreshEnergy();
}

// energy.json changes once a minute, and grows to tens of KB: no fetching it more often, or in a hidden tab.
refreshEnergy();
setInterval(() => { if (!document.hidden) refreshEnergy(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshEnergy(); });
