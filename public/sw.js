const POSTER_CACHE = 'popcorn-posters-v1';
const SHELL_CACHE = 'popcorn-shell-v1';
const MAX_POSTERS = 600;
const PRECACHE = ['/', '/index.html', '/manifest.json', '/icon.svg', '/icon-192.png'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(PRECACHE.map((url) => cache.add(url))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== POSTER_CACHE && k !== SHELL_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxItems) return;
  const excess = keys.length - maxItems;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept Vite dev endpoints or external JSON APIs
  if (
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.searchParams.has('t') ||
    url.hostname === 'api.themoviedb.org' ||
    url.hostname === 'api.watchmode.com' ||
    url.hostname === 'generativelanguage.googleapis.com' ||
    url.hostname.endsWith('.supabase.co')
  ) {
    return;
  }

  // Cache-first for TMDB poster images (w780, w342, w185, w92) for instant offline scrolling
  if (url.hostname === 'image.tmdb.org') {
    event.respondWith(
      caches.open(POSTER_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') {
          cache.put(req, res.clone()).then(() => trimCache(POSTER_CACHE, MAX_POSTERS));
        }
        return res;
      }),
    );
    return;
  }

  // Cache-first for same-origin static shell assets
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/assets/') ||
      url.pathname === '/manifest.json' ||
      url.pathname.startsWith('/icon'))
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // Network-first for navigations so offline launches fall back to cached shell
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', res.clone()));
          }
          return res;
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/'))),
    );
  }
});
