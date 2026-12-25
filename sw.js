// Service worker: keeps a copy of the scanner page and the QR library on the device,
// so the page opens and scans even with no internet. Scans themselves are stored by index.html.
const CACHE = 'qr-attendance-v3-2';
const LOCAL_FILES = ['./', './index.html'];
const LIBRARY = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(LOCAL_FILES);
    try { await cache.add(LIBRARY); } catch (e) { /* retried on the next page load */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;                         // scans (POST) always go to the network
  const url = new URL(req.url);
  if (/(^|\.)google(usercontent)?\.com$/.test(url.hostname)) return; // never cache Apps Script replies

  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) {
    event.respondWith(networkFirst(req));                   // newest page when online, saved copy when not
  } else {
    event.respondWith(cacheFirst(req));                     // the QR library and other files
  }
});

// Try the network for up to 3 seconds (bad venue Wi-Fi), then fall back to the saved copy.
function networkFirst(req) {
  return new Promise(resolve => {
    let settled = false;
    const finish = res => { if (!settled && res) { settled = true; resolve(res); } };
    const fromCache = () => caches.match(req, { ignoreSearch: true })
      .then(r => r || caches.match('./index.html'));
    const timer = setTimeout(() => fromCache().then(finish), 3000);
    fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      clearTimeout(timer); finish(res);
    }).catch(() => { clearTimeout(timer); fromCache().then(r => finish(r || Response.error())); });
  });
}

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
    }
    return res;
  } catch (e) {
    return Response.error();
  }
}
