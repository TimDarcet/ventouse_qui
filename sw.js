const CACHE = 'ventouse-qui-v5';
const DATA_CACHE = 'ventouse-qui-data-v1';
const MAX_DATA_ENTRIES = 60;
const SHELL = [
  './', './index.html', './app.js', './manifest.webmanifest',
  './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function putCapped(cacheName, req, res, cap) {
  const cache = await caches.open(cacheName);
  await cache.put(req, res);
  if (!cap) return;
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - cap; i++) await cache.delete(keys[i]);
}

const networkFirst = (e, cacheName, fallback, cap = 0) =>
  fetch(e.request)
    .then((res) => {
      if (res.ok) e.waitUntil(putCapped(cacheName, e.request, res.clone(), cap));
      return res;
    })
    .catch(() => caches.match(e.request).then((hit) => hit || (fallback ? caches.match(fallback) : Response.error())));

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  if (url.origin === self.location.origin) {
    e.respondWith(networkFirst(e, CACHE, e.request.mode === 'navigate' ? './index.html' : null));
    return;
  }

  if (url.hostname === 'unpkg.com') {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        if (res.ok) e.waitUntil(putCapped(CACHE, e.request, res.clone(), 0));
        return res;
      }).catch(() => Response.error()))
    );
    return;
  }

  const isMetadataOrPoint =
    (url.hostname === 'openmeteo.s3.amazonaws.com' && url.pathname.endsWith('/latest.json')) ||
    url.hostname.endsWith('open-meteo.com');
  if (isMetadataOrPoint) {
    e.respondWith(networkFirst(e, DATA_CACHE, null, MAX_DATA_ENTRIES));
  }
});
