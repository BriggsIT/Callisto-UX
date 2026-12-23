import { timeAgo } from '/stats.js';

const $ = (id) => document.getElementById(id);
const RETRY_S = 15;

const reason = document.documentElement.dataset.reason;
$('reason').textContent = reason === 'unreachable'
  ? "This device can't reach it at all: the server is off or asleep, or this device isn't on the home network or Tailscale."
  : `The proxy is up but answered with an error (${reason}): the dashboard may be restarting.`;

// What the dashboard last saw (app.js saves it after every successful refresh).
let last = null;
try {
  last = JSON.parse(localStorage.getItem('bserver:last'));
} catch {
  // Private browsing or storage turned off: show less.
}
if (last?.at) {
  $('last-seen').textContent = `Last seen online ${timeAgo(last.at)}, ${new Date(last.at).toLocaleString('en-GB')}.`;
  const cards = [
    ['CPU', last.cpu],
    ['Memory', last.mem],
    ['System disk', last.disk],
    ['Media disk', last.media],
    ['Uptime', last.uptime],
    ['Tailnet', last.tailnet],
  ].filter(([, value]) => value);
  for (const [label, value] of cards) {
    const card = document.createElement('div');
    card.className = 'stat';
    const l = document.createElement('div');
    l.className = 'label';
    l.textContent = label;
    const v = document.createElement('div');
    v.className = 'big';
    v.textContent = value;
    card.append(l, v);
    $('last-stats').append(card);
  }
  $('last-stats').hidden = cards.length === 0;
}

// Back as soon as the server answers. /api/client is never cached by sw.js; a redirect to the
// sign-in page counts as an answer too (the session may have expired while it was down).
async function reachable() {
  try {
    // Time-limited, so a check stuck on a dead connection never delays noticing the server is back.
    const res = await fetch('/api/client', { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(8000) });
    return res.ok || res.type === 'opaqueredirect';
  } catch {
    return false;
  }
}

let left = RETRY_S;
async function check() {
  left = -1; // pause the countdown until this check answers, so a slow answer can't start a second one
  $('countdown').textContent = 'Checking…';
  if (await reachable()) location.reload();
  else left = RETRY_S;
}
setInterval(() => {
  left -= 1;
  if (left === 0) check();
  else if (left > 0) $('countdown').textContent = `Checking again in ${left} s`;
}, 1000);
$('retry').addEventListener('click', check);
