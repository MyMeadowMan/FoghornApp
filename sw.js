// Foghorn's service worker: opens the app without a connection, keeps the club logos, and shows alerts.
const APP = 'foghorn-app', DATA = 'foghorn-data', LOGOS = 'foghorn-logos', FILES = ['./', 'manifest.json', 'tennis-180.png', 'tennis-192.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => Promise.all(FILES.map(f => fetch(f, {cache: 'no-cache'}).then(r => r.ok && c.put(f, r)).catch(() => {})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('foghorn-') && ![APP, DATA, LOGOS].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// Club logos come from ESPN once and stay on the phone. A copy older than two months is shown, and replaced behind the scenes.
const isLogo = u => u.hostname === 'a.espncdn.com' && /^\/i\/teamlogos\//.test(u.searchParams.get('img') || '');
async function getLogo(c, url) {
  const ask = more => fetch(url, {mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', ...more}), got = await ask({}).catch(() => ask({cache: 'reload'}));
  if (!got.ok) return got;
  const keep = new Response(await got.blob(), {headers: {'content-type': got.headers.get('content-type') || 'image/png', 'x-at': String(Date.now())}});
  c.put(url, keep.clone()).catch(() => {});
  return keep;
}
async function logo(r) {
  const c = await caches.open(LOGOS), had = await c.match(r.url);
  if (!had) return getLogo(c, r.url).catch(() => fetch(r));
  if (Date.now() - had.headers.get('x-at') > 60 * 864e5) getLogo(c, r.url).catch(() => {});
  return had;
}
// The app sends the list of logos it uses; any that are missing are fetched quietly, one at a time.
self.addEventListener('message', e => e.data?.logos && e.waitUntil((async () => {
  const c = await caches.open(LOGOS), had = new Set((await c.keys()).map(k => k.url));
  for (const u of e.data.logos) if (!had.has(u) && isLogo(new URL(u))) try { await getLogo(c, u); } catch (_) { return; }
})()));

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method === 'GET' && isLogo(u)) return e.respondWith(logo(r));
  if (r.method !== 'GET' || u.origin !== location.origin || u.searchParams.has('fresh')) return; // scores, stories and update checks go straight out
  const page = r.mode === 'navigate' && (u.pathname.endsWith('/') || u.pathname.endsWith('/index.html'));
  if (r.mode === 'navigate' && !page) return;
  e.respondWith((async () => {
    const c = await caches.open(APP), key = page ? './' : r, had = await c.match(key, {ignoreSearch: true});
    if (had) return had;
    const got = await fetch(r);
    if (got.ok) c.put(key, got.clone()).catch(() => {});
    return got;
  })());
});

self.addEventListener('push', e => e.waitUntil((async () => {
  let d = {};
  try { d = e.data.json(); } catch (_) {}
  const prefs = await caches.open(DATA).then(c => c.match('/_fh/prefs')).then(r => r ? r.json() : {}).catch(() => ({}));
  const hide = d.kind === 'final' && prefs.hide && prefs.hide[d.team];
  await self.registration.showNotification(hide ? d.hidden : d.title || 'Foghorn', {body: hide ? 'Your score is hidden. Tap when you are ready.' : d.body || '', icon: 'tennis-192.png', badge: 'tennis-192.png', tag: (d.id || 'foghorn') + (d.kind || ''), data: {open: d.open || '#today'}});
})()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const open = e.notification.data?.open || '#today';
  e.waitUntil((async () => {
    for (const w of await self.clients.matchAll({type: 'window', includeUncontrolled: true})) if ('focus' in w) { w.postMessage({open}); return w.focus(); }
    return self.clients.openWindow(new URL('./' + open, self.registration.scope).href);
  })());
});
