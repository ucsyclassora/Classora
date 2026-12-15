/* Classora brand cache. Caches ONLY the logo files under /brand/ (cache-first); every other request is left to the browser,
 * so no page, API response, cookie or user data is ever stored here.
 * Keep CACHE_NAME and the ?v= token in sync with BRAND_VERSION in src/shared/ui/brand.ts. */
const CACHE_NAME = 'classora-brand-v2';
const PRECACHE = [
  '/brand/icon-192.png?v=2',
  '/brand/icon-512.png?v=2',
  '/brand/logo-384.png?v=2',
  '/brand/logo-768.png?v=2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => undefined))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('classora-brand-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/brand/')) return;
  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
