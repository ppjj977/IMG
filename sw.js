/* Service worker: offline app shell + share target for photos. */
const CACHE = 'wardrobe-v2';
const SHELL = ['./', './index.html', './styles.css', './app.js', './db.js', './cutout.js', './ai.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Receive photos shared from the OS share sheet, then hand them to the open page.
async function handleShare(e) {
  const form = await e.request.formData();
  const files = form.getAll('photos').filter((f) => f && f.size);
  const client = await self.clients.get(e.resultingClientId || e.clientId);
  const target = client || (await self.clients.matchAll({ type: 'window' }))[0];
  if (target && files.length) target.postMessage({ type: 'shared-files', files });
  return Response.redirect('./', 303);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith(handleShare(e));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Stale-while-revalidate for same-origin GETs.
  e.respondWith(
    caches.match(e.request).then((cached) => {
      const network = fetch(e.request).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
