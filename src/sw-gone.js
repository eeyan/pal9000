// Takes away the service worker that an earlier build left on an address, with the files
// it stored there, and nothing of what a student did. It is handed out as /sw.js by the
// dev server, so that changes show up, and at the site's old address (netlify.toml).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.registration.unregister();
  })());
});
