// Service worker — offline app shell. Supabase API calls (cross-origin) are never cached.
const V = 'shinpo-v1-ce425c68';
const SHELL = [
 "./",
 "./css/styles.css",
 "./icons/apple-touch-icon.png",
 "./icons/favicon-32.png",
 "./icons/favicon.svg",
 "./icons/icon-192.png",
 "./icons/icon-512.png",
 "./icons/icon-maskable-512.png",
 "./index.html",
 "./js/actions.js",
 "./js/app.js",
 "./js/charts.js",
 "./js/config.js",
 "./js/engine.js",
 "./js/stats.js",
 "./js/store.js",
 "./js/ui.js",
 "./js/util.js",
 "./js/views/analytics.js",
 "./js/views/auth.js",
 "./js/views/dashboard.js",
 "./js/views/detail.js",
 "./js/views/form.js",
 "./js/views/history.js",
 "./js/views/settings.js",
 "./manifest.webmanifest",
 "./vendor/supabase.js"
];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k.startsWith('shinpo-')).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (r.mode === 'navigate') {   // network first so updates arrive; fall back to the cached shell offline
    e.respondWith(fetch(r).then(x => { const c = x.clone(); caches.open(V).then(h => h.put('./index.html', c)); return x; }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(r).then(hit => {   // stale-while-revalidate for static assets
    const net = fetch(r).then(x => { if (x.ok) { const c = x.clone(); caches.open(V).then(h => h.put(r, c)); } return x; }).catch(() => hit);
    return hit || net;
  }));
});
