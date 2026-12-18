// The build inserts paths and a revision for the exact release being cached.
const prefix = 'quicklook-app-';
const cacheName = `${prefix}__QUICKLOOK_REVISION__`;
const files = new Set(__QUICKLOOK_FILES__);
const homepage = '/index.html';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll([...files].map(path => new Request(path, { cache: 'reload' })));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('Range')) return;

  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === homepage)) {
    // Let online visitors see the latest release. Offline, the cached page
    // refers only to the assets from the same completed installation.
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match(homepage, { cacheName })) ?? Response.error()));
  } else if (!url.search && files.has(url.pathname) && url.pathname.startsWith('/assets/')) {
    event.respondWith((async () =>
      (await caches.match(request, { cacheName })) ?? fetch(request))());
  } else if (!url.search && files.has(url.pathname)) {
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match(request, { cacheName })) ?? Response.error()));
  }
});
