/* MIAPOS service worker — auto-update network-first + cache offline. */


const CACHE = 'miapos-v2.39-r1';

const CORE = [
  './',
  './index.html',
  './miapos.html',
  './manifest.json',
  './favicon.ico',
  './icon-192.png',
  './icon-512.png',
  './lib/react.min.js',
  './lib/react-dom.min.js',
  './lib/babel.min.js',
  './lib/tailwind.js',
  './lib/lucide.min.js',
  './lib/qrcode.min.js',
  './lib/miapos-printer.js',
  './lib/zxing.min.js',
  './lib/miapos-barcode.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// ----- BACKGROUND SYNC -----
self.addEventListener('sync', (e) => {
  if (e.tag === 'miapos-sync' || e.tag === 'miapos-backup') {
    e.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
        list.forEach((c) => { try { c.postMessage({ type: 'MIAPOS_SYNC_NOW', tag: e.tag }); } catch (err) {} });
      })
    );
  }
});

// ----- PERIODIC SYNC -----
self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'miapos-periodic') {
    e.waitUntil(
      (async () => {
        try {
          const cache = await caches.open(CACHE);
          await Promise.allSettled(CORE.map((u) => cache.add(u)));
        } catch (err) {}
        try {
          const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          list.forEach((c) => { try { c.postMessage({ type: 'MIAPOS_PERIODIC', tag: e.tag }); } catch (err) {} });
        } catch (err) {}
      })()
    );
  }
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;
  // API (backup cloud dll) TIDAK di-cache
  if (url.pathname.indexOf('/api/') === 0) return;

  // NETWORK-FIRST
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => {
          if (hit) return hit;
          if (req.mode === 'navigate') return caches.match('./index.html');
          return undefined;
        })
      )
  );
});
