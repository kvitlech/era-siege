// Era Siege service worker: network-first with a cached fallback, so the
// game (and vs AI mode) still loads when you're offline.
const CACHE = 'era-siege-v4';
const SHELL = ['./', 'index.html', 'css/style.css', 'shared/sim.js', 'shared/ai.js', 'js/audio.js', 'js/art.js', 'js/game.js', 'js/main.js', 'manifest.webmanifest', 'icons/icon-192.png', '/socket.io/socket.io.js'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/socket.io/') && !url.pathname.endsWith('.js')) return;
  if (url.pathname.startsWith('/audio/') || url.pathname === '/healthz' || url.pathname === '/ping') return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
