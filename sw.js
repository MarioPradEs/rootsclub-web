// Offline shell for the installed app. A new version installs and WAITS: the page shows «Hay una versión nueva» and
// sends SKIP_WAITING when the person taps «Actualizar» (js/logic/version.js; the cache name carries WEB_VERSION). Same-origin files: network first (updates show at once), cache as the
// fallback when offline. Supabase and the CDN module are never cached here (the browser HTTP cache handles the CDN).
const CACHE = 'roots-web-v16';
const SHELL = ['./', 'index.html', 'manifest.json', 'css/app.css', 'js/app.js', 'js/ui.js', 'js/i18n.js', 'js/backend.js',
  'js/data-supabase.js', 'js/crests.js', 'js/referee-ui.js', 'js/votes-ui.js', 'js/cards-ui.js', 'js/join-ui.js', 'js/pachanga-ui.js', 'js/logic/pachanga.js', 'js/logic/referee.js', 'js/logic/code.js', 'js/logic/time.js', 'js/logic/replies.js', 'js/logic/money.js', 'js/logic/mapping.js', 'js/logic/android.js', 'js/logic/votes.js', 'js/logic/cards.js', 'js/logic/join.js', 'js/logic/version.js', 'js/acta-dialogs.js', 'js/guest-referee-ui.js', 'js/logic/guest-referee.js', 'js/logic/crests.js', 'js/manage-menu.js', 'js/manage-days-ui.js', 'js/logic/manage-days.js', 'js/logic/perms.js', 'js/manage-members-ui.js', 'js/logic/manage.js', 'js/data-supabase-manage.js', 'js/manage-money-ui.js', 'js/logic/treasury.js', 'js/data-supabase-money.js',
  'i18n/es.json', 'i18n/en.json', 'fonts/BarlowCondensed-ExtraBold.ttf', 'icons/pwa-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

// «Actualizar» in the page's banner.
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

// Old shells go; the crests the page keeps (js/crests.js, 'roots-crests-…') stay.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !k.startsWith('roots-crests-')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // The OAuth return (?code=…) must always reach the page untouched.
  if (url.searchParams.has('code')) return;
  e.respondWith((async () => {
    try {
      // 'no-cache': revalidate with the server (ETag) so a new publish shows at once, not after GitHub Pages' 10 min.
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') (await caches.open(CACHE)).put(req, res.clone());
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      return hit ?? (req.mode === 'navigate' ? caches.match('index.html') : Response.error());
    }
  })());
});
