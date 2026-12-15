// Garde l'app (pas les cours) en cache pour qu'elle s'ouvre vite. Changer la version à chaque mise en ligne.
const CACHE = 'confluence-v1';
const FILES = ['./', 'index.html', 'app.js', 'engine.js', 'config.js', 'lightweight-charts.standalone.production.js', 'manifest.json', 'icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return; // les cours passent toujours par le réseau
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
