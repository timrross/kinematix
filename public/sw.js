/*
 * Offline support. The page itself is fetched fresh when there's a connection,
 * so a new release shows up on the next load; hashed build files never change,
 * so they come from the cache. No build step and nothing to version by hand.
 */
const CACHE = 'kinematix-v1';
const PAGE = './';
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

/** Store the page and every build file it names; drop files it no longer does. */
async function keepPage(res) {
  const cache = await caches.open(CACHE);
  const html = await res.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => new URL(m[1], self.registration.scope).href);
  await Promise.all(files.map(async (f) => { if (!(await cache.match(f))) await cache.add(f); }));
  await cache.put(PAGE, res);
  for (const req of await cache.keys()) {
    if (req.url.startsWith(`${self.registration.scope}assets/`) && !files.includes(req.url)) await cache.delete(req);
  }
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(fetch(PAGE, { cache: 'no-cache' }).then((res) => { if (res.ok) return keepPage(res); }));
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    if (!request.url.startsWith(self.registration.scope)) return;
    e.respondWith((async () => {
      try {
        const res = await fetch(request);
        if (res.ok) e.waitUntil(keepPage(res.clone()).catch(() => {}));
        return res;
      } catch {
        return (await caches.match(PAGE)) ?? Response.error();
      }
    })());
    return;
  }

  const ours = url.href.startsWith(`${self.registration.scope}assets/`);
  if (!ours && !FONTS.includes(url.origin)) return;
  e.respondWith((async () => {
    const hit = await caches.match(request);
    if (hit) return hit;
    const res = await fetch(request);
    if (res.ok || res.type === 'opaque') {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)));
    }
    return res;
  })());
});
