// Service worker: lets the app (and its bundled AI models) open with no network.
// - Pages: network first, falling back to the cached copy.
// - Everything else from this origin: cache first, filled on first use (src/offline.ts pre-fills it).
// __BUILD_ID__ is replaced at build time (vite.config.ts), so every release gets its own cache and old files are dropped.
const CACHE = 'retouch-__BUILD_ID__';
// Servers often send `Vary: Origin`; a module script asks with an Origin header and our pre-fill did not,
// so without ignoreVary the cached copy would not be found offline.
const MATCH = { ignoreVary: true };

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('retouch-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch other hosts

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(url.pathname, copy)); }
          return res;
        })
        .catch(() => caches.match(url.pathname, MATCH).then((hit) => hit || caches.match(new URL(self.registration.scope).pathname, MATCH))),
    );
    return;
  }

  event.respondWith(
    caches.match(req, MATCH).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok && res.status === 200) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      });
    }),
  );
});
