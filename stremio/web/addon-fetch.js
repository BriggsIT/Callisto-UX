// Callisto (../README.md, "No audio in the browser"): some stream add-ons tie each stream link to the
// connection that asked for the stream list, and myserver's streaming server is what opens the link.
// So Stremio's core (this worker) asks the add-on below for streams through Caddy (/bserver-addon/,
// proxy/Caddyfile), from myserver's own connection. Every other request goes out as before.
// Runs before @stremio/stremio-core-web/worker.js (Dockerfile), whose glue calls self.fetch for every
// add-on request. Tests: node --test stremio/web/addon-fetch.test.mjs
const realFetch = self.fetch.bind(self);
// async: like the real fetch, never throws synchronously (the core's glue doesn't catch).
self.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (request.method === 'GET' && url.host === 'stream-addon.example.net' && url.pathname.includes('/stream/')) {
    // Same origin, so the sign-in cookie goes along. Path and query are passed on exactly as they are.
    return realFetch('/bserver-addon' + url.pathname + url.search);
  }
  return realFetch(request);
};
