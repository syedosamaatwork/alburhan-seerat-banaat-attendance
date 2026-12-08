// Network first so updates show up; cached copy when offline.
const CACHE = 'friday-attendance-v13';
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'xlsx.js', 'sheet.js', 'logo.png', 'manifest.webmanifest',
  'icons/app-192-v3.png', 'icons/app-512-v3.png', 'icons/app-512-v2.png', 'icons/apple-touch-180-v2.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('friday-attendance-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
        }
        return response;
      })
      .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
