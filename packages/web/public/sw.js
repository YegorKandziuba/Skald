// Skald service worker: lets the console be installed as an app and open fast.
// The page shell and built assets are cached; the API, media and the live socket always go to the server.
// v2: drops copies that v1 may have kept of a page served in place of a script.
const CACHE = 'skald-shell-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/') || url.pathname === '/ws') return;

  // Built assets have content hashes in their names: once cached they never change.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit ?? fetch(req).then((res) => {
        // Only a real asset is kept for good: never an HTML page that came back in its place.
        const html = (res.headers.get('content-type') ?? '').includes('text/html');
        if (res.ok && !html) { const copy = res.clone(); void caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // Pages: the server first (fresh build after an update), the cached shell when it cannot be reached.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); void caches.open(CACHE).then((c) => c.put('/', copy)); }
        return res;
      }).catch(() => caches.match('/').then((hit) => hit ?? Response.error())),
    );
  }
});
