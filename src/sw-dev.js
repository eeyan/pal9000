// What the dev server hands out as /sw.js: it removes any service worker a real
// build left on this address, and its stored files, so that changes show up.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.registration.unregister();
  })());
});
