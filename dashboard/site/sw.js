// Service worker: when myserver can't be reached, show offline.html instead of the browser's error.
// Everything else goes to the network first, so updates show straight away; static files are also
// cached so the offline page has its styles and fonts. /api/ requests are never cached or faked.
const CACHE = 'bserver-v6'; // bump after editing offline.html or offline.js: browsers only fetch them again when sw.js changes
const OFFLINE = '/offline.html';
// Themes' own fonts aren't precached (they're cached once used): offline without them, a theme shows the next font in its stack.
const PRECACHE = [
  OFFLINE, '/offline.js', '/stats.js', '/theme.js', '/style.css', '/themes/starship.css', '/themes/nordic.css', '/themes/steampunk.css',
  '/themes/creamy.css', '/themes/latte.css', '/themes/periwinkle.css', '/themes/matcha.css',
  '/fonts/orbitron-700.woff2', '/fonts/share-tech-mono-400.woff2',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the HTTP cache, so an update never precaches an old copy.
  const fresh = PRECACHE.map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Set while the last navigation got no answer or a proxy error: offline.html's own files then come
// straight from the cache instead of waiting for the network to fail (or getting the proxy's 502).
let down = false;

// A page load with no answer after this long counts as unreachable. Normally the dashboard loads in well
// under a second; without a limit, a server that's off (over Tailscale) keeps the browser spinning for
// its full connection timeout. If a slow load trips it, offline.js reloads as soon as the server answers.
const NAV_TIMEOUT_MS = 8000;

// The offline page, told why: "unreachable" (no answer at all) or the proxy's error status.
async function offlinePage(reason) {
  const cached = await caches.match(OFFLINE);
  if (!cached) return Response.error();
  const html = (await cached.text()).replace('data-reason="unreachable"', `data-reason="${reason}"`);
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  const csp = cached.headers.get('Content-Security-Policy'); // the dashboard's own (Caddyfile), kept with the precached copy
  if (csp) headers['Content-Security-Policy'] = csp;
  return new Response(html, { status: 503, headers });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    // Redirects (e.g. to the sign-in page) pass straight through; only "no answer" or a proxy error swaps in the offline page.
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NAV_TIMEOUT_MS));
    event.respondWith(
      Promise.race([fetch(req), timeout]).then(
        (res) => {
          down = [502, 503, 504].includes(res.status);
          return down ? offlinePage(String(res.status)) : res;
        },
        () => {
          down = true;
          return offlinePage('unreachable');
        },
      ),
    );
    return;
  }

  if (down) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
    return;
  }

  event.respondWith(
    fetch(req).then(
      (res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy)));
        }
        return res;
      },
      () => caches.match(req).then((hit) => hit || Response.error()),
    ),
  );
});
