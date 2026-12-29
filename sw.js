/* Always tries for the newest version, and falls back to the saved one with no internet. */
const NAME = 'piano-capture', FILES = ['./', 'app.css', 'chords.js', 'midifile.js', 'tape.js', 'store.js', 'piano.js', 'ticker.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(NAME).then(c => c.put(e.request.url, copy))); } return r; }).catch(() => caches.match(e.request.url).then(r => r || Response.error())));
});
