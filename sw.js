// Offline cache. Bump VERSION on every deploy so phones pick up the new files.
const VERSION = '2026.12.06-1';
const FILES = [
  './', 'index.html', 'manifest.webmanifest',
  'src/app.js', 'src/engine.js', 'src/store.js', 'src/migrate.js',
  'src/ui/common.js', 'src/ui/live.js', 'src/ui/sim.js', 'src/ui/timeline.js', 'src/ui/report.js', 'src/ui/team.js', 'src/ui/sheets.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match('index.html'))));
});
