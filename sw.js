// Offline cache. Network first so updates arrive; the cache serves when offline.
var CACHE = 'tips-v3';
var FILES = ['./', 'index.html', 'cave.css', 'app.css', 'app.js', 'tax.js', 'manifest.json', 'icon.svg', 'icon-180.png',
  'fonts/space-grotesk.woff2', 'fonts/inter.woff2', 'fonts/jetbrains-mono.woff2'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); })); self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(function (r) {
    var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); return r;
  }).catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
});
