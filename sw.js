// Offline shell for the installed app. Same-origin files: network first (updates show at once), cache as the
// fallback when offline. Supabase and the CDN module are never cached here (the browser HTTP cache handles the CDN).
const CACHE = 'roots-web-v3';
const SHELL = ['./', 'index.html', 'manifest.json', 'css/app.css', 'js/app.js', 'js/ui.js', 'js/i18n.js', 'js/backend.js',
  'js/data-supabase.js', 'js/referee-ui.js', 'js/logic/referee.js', 'js/logic/code.js', 'js/logic/time.js', 'js/logic/replies.js', 'js/logic/money.js', 'js/logic/mapping.js', 'js/logic/android.js',
  'i18n/es.json', 'i18n/en.json', 'fonts/BarlowCondensed-ExtraBold.ttf', 'icons/pwa-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // The OAuth return (?code=…) must always reach the page untouched.
  if (url.searchParams.has('code')) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') (await caches.open(CACHE)).put(req, res.clone());
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      return hit ?? (req.mode === 'navigate' ? caches.match('index.html') : Response.error());
    }
  })());
});
