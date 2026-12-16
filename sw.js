/* PDX Bike Planner service worker.
   - App files: network first, cached copy when offline.
   - Map tiles: network first (respects the tile servers' caching), cached copy when offline.
   - Routing, search, stops, facts and weather requests go straight to the network and are never cached.
   Change SHELL's version number whenever you edit the app files, so installed copies update. */
const SHELL = 'pdx-shell-v4', TILES = 'pdx-tiles-v1', MAX_TILES = 2500;
const FILES = ['index.html', 'ride.js', 'ride.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/icon.svg'];
const TILE_HOST = /^(?:[abc]\.tile-cyclosm\.openstreetmap\.fr|tile\.openstreetmap\.org)$/;
const noCors = new Set();
let puts = 0;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== TILES) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (TILE_HOST.test(url.hostname)) return void e.respondWith(tile(req));
  if (url.origin !== location.origin) return;
  e.respondWith(req.mode === 'navigate' ? page(req) : asset(req));
});

async function page(req) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(req, { signal: ctl.signal });
    if (r.ok) (await caches.open(SHELL)).put('index.html', r.clone());
    return r;
  } catch {
    return (await caches.match('index.html')) || Response.error();
  } finally { clearTimeout(timer) }
}
async function asset(req) {
  try {
    const r = await fetch(req);
    if (r.ok && FILES.some(f => req.url.endsWith('/' + f))) (await caches.open(SHELL)).put(req, r.clone());
    return r;
  } catch {
    return (await caches.match(req)) || Response.error();
  }
}
async function tile(req) {
  const cache = await caches.open(TILES), host = new URL(req.url).hostname;
  if (!noCors.has(host)) {
    try {
      const r = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
      if (r.ok) {
        cache.put(req.url, r.clone()).then(() => { if (++puts % 40 === 0) return trim(cache) }).catch(() => {});
        return r;
      }
      return (await cache.match(req.url)) || r;
    } catch { /* offline, or this server does not allow cross-origin reads */ }
  }
  try {
    const r = await fetch(req);
    noCors.add(host);
    return r;
  } catch {
    return (await cache.match(req.url)) || Response.error();
  }
}
async function trim(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(k);
}
