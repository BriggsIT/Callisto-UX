// Renders the README's pictures at 2x: docs/banner.html to docs/banner.jpg, docs/architecture.html to
// docs/architecture.jpg, and the dashboard's Home to docs/dashboard.jpg, with made-up readings, in the banner's look:
// Callisto Dark if banner.html draws dark (class="dark" on its <body>), else Callisto. Run from the repo root:
// node docs/make-images.js
// Needs Playwright with Chromium (npm i --no-save playwright && npx playwright install chromium).
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const PICTURES = [['banner.html', '#banner', 'banner.jpg'], ['architecture.html', '#map', 'architecture.jpg']];
const SITE = path.join(__dirname, '..', 'dashboard', 'site');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

// The dashboard's API, made up: a quiet, healthy server (nothing here is a real reading)
function api(name) {
  const now = Date.now();
  const iso = (ms) => new Date(now + ms).toISOString();
  const day = (ms) => { const d = new Date(now + ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const up = (n, health = '') => ({ name: n, state: 'running', health, status: 'Up 6 days' });
  const dev = (name, online, ip, os) => ({ name, online, os, ips: [ip], connection: online ? 'direct' : '', lastSeen: online ? null : iso(-3 * 3600e3) });
  const GB = 1024 ** 3;
  const measured = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [day(-(i + 1) * 864e5), { hours: 24, kwh: 0.43 }]));
  measured[day(0)] = { hours: new Date(now).getHours() + 1, kwh: 0.018 * (new Date(now).getHours() + 1) };
  return {
    cpu: { total: 7.6 },
    mem: { percent: 38.5, used: 5.9 * GB, total: 15.3 * GB },
    fs: [{ mnt_point: '/', size: 228 * GB, used: 51 * GB, percent: 22.4 }],
    uptime: '12 days, 6:41:09',
    client: { ip: '100.64.0.2' },
    health: {
      generated: iso(-15e3),
      containers: [up('caddy'), up('authelia', 'healthy'), up('dashboard'), up('glances'), up('vaultwarden', 'healthy'), up('filebrowser', 'healthy'),
        up('jellyfin', 'healthy'), up('terminal'), up('stremio-web'), up('stremio-server'), up('zomboid', 'healthy'), up('whoami'), up('keys'), up('updates')],
      backup: { lastRun: iso(-9 * 3600e3), exitCode: 0, lastSuccess: iso(-9 * 3600e3), next: iso(15 * 3600e3) },
      certs: [{ name: 'example.com', expires: iso(62 * 864e5), error: null }, { name: '*.example.com', expires: iso(62 * 864e5), error: null }],
      system: { disk: { percent: 22.4, used: 51 * GB, total: 228 * GB }, media: { percent: 41, used: 375 * GB, total: 916 * GB, free: 541 * GB, mounted: true },
        rebootRequired: false, updates: 0, tempC: 39 },
    },
    tailscale: { tailnet: 'tail1234.example.net', version: '1.80', state: 'Running', generated: iso(-10e3),
      self: { ...dev('myserver', true, '100.64.0.1', 'linux'), routes: ['192.168.0.10/32'] },
      peers: [dev('phone', true, '100.64.0.2', 'android'), dev('laptop', true, '100.64.0.3', 'windows'), dev('tablet', false, '100.64.0.4', 'iOS')] },
    energy: { generated: iso(-20e3), since: iso(-12 * 864e5), restW: 10, now: { cpu: 7.9, rest: 10, total: 17.9 }, averageW: 17.9,
      measured, estimated: {}, zones: ['package'] },
  }[name];
}

function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x').pathname;
    if (url.startsWith('/api/')) {
      const body = api(url.slice(5));
      res.writeHead(body ? 200 : 503, { 'Content-Type': 'application/json' });
      return res.end(body ? JSON.stringify(body) : '');
    }
    const file = path.join(SITE, path.normalize(url === '/' ? '/index.html' : url));
    if (!file.startsWith(SITE) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

(async () => {
  const browser = await chromium.launch();
  let dark = false;
  for (const [page_, box, out] of PICTURES) {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.goto('file://' + path.join(__dirname, page_));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0)); // the logos
    const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length);
    if (fonts < 2) throw new Error(`${page_}: fonts did not load: check dashboard/site/fonts/`);
    await page.waitForFunction(() => !document.querySelector('[data-lines]') || document.body.dataset.ready); // the map's lines
    if (page_ === 'banner.html') dark = await page.evaluate(() => document.body.classList.contains('dark'));
    // JPEG: the gradients and the logo make a big PNG; this is about a quarter.
    await page.locator(box).screenshot({ path: path.join(__dirname, out), type: 'jpeg', quality: 92 });
    await page.close();
  }

  // The dashboard: Home at a desktop's size, once every reading is in
  const server = await serve();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, serviceWorkers: 'block' });
  await context.addInitScript((theme) => localStorage.setItem('bserver:theme', theme), dark ? 'callisto-dark' : 'callisto');
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => document.getElementById('cpu-value').textContent !== '—' && document.querySelector('#devices > li')
    && document.getElementById('power-value').textContent !== '—' && [...document.images].every((i) => i.complete));
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => document.activeElement?.blur()); // the search box has focus on load: show it at rest
  await page.waitForTimeout(500); // the logo's background picture
  const bottom = await page.evaluate(() => document.querySelector('.apps > li:nth-child(8)').getBoundingClientRect().bottom + 32); // two rows of apps
  await page.screenshot({ path: path.join(__dirname, 'dashboard.jpg'), type: 'jpeg', quality: 90, clip: { x: 0, y: 0, width: 1440, height: Math.min(bottom, 900) } });
  await browser.close();
  server.close();
})();
