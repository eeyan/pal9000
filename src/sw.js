// PAL 9000's service worker: the whole site works without a connection.
//
// Every page, script, style and font of a build is stored when a student first
// visits, and again after each new build. Pages come from the network when it
// answers quickly, so a newly opened week shows up at once, and from the stored
// copy when it doesn't: in a tunnel, behind a Wi-Fi sign-in page, or when the
// host is down. Scripts and styles have the build in their address, so a stored
// one is always the right one.
//
// Nothing under /api/ is ever touched here. A stored answer would look like
// progress that was saved, or like the latest progress when it isn't.

const BUILD = null; // { stamp, files }, filled in by the build

const PREFIX = 'pal9000-';
const CACHE = `${PREFIX}${BUILD.stamp}`;
const PATIENCE_MS = 3500;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // If anything is missing the install fails, and the next visit goes on from
    // what is already here: better the last complete copy than one with holes.
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    const tried = await Promise.allSettled(BUILD.files.filter((f) => !have.has(f)).map((f) => store(cache, f)));
    const failed = tried.find((t) => t.status === 'rejected');
    if (failed) throw failed.reason;
    await self.skipWaiting();
  })());
});

async function store(cache, path) {
  const res = await fetch(new Request(path, { cache: 'reload' })); // past the browser's own cache
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  // The site may have been updated a second ago. A page from the next build asks
  // for scripts that this one doesn't have.
  if (path.endsWith('/') && !(await res.clone().text()).includes(`/assets/${BUILD.stamp}/`)) throw new Error(`${path}: from another build`);
  await cache.put(path, res);
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.registration.navigationPreload?.enable();
    // The build before this one stays: a page from it may still be loading.
    const older = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE);
    await Promise.all(older.slice(0, -1).map((k) => caches.delete(k)));
    await self.clients.claim();
    // Pages that were open before this build can now reload into it (app.js).
    for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ build: BUILD.stamp });
  })());
});

const stored = (url) => caches.open(CACHE).then((c) => c.match(url));

function withinPatience(promise) {
  let timer;
  const tooLate = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('too slow')), PATIENCE_MS); });
  return Promise.race([promise, tooLate]).finally(() => clearTimeout(timer));
}

// The whole page has to arrive in time, not just its first bytes: a connection
// that stalls halfway would otherwise leave half a page.
async function page(event) {
  const { pathname } = new URL(event.request.url);
  const path = pathname.endsWith('/') || pathname.includes('.') ? pathname : `${pathname}/`;
  try {
    return await withinPatience((async () => {
      const res = (await event.preloadResponse) ?? await fetch(event.request);
      if (res.type === 'opaqueredirect') return res;
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      const body = await res.arrayBuffer();
      return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    })());
  } catch (err) {
    const copy = await stored(path) ?? await stored('/offline/');
    if (copy) return copy;
    throw err;
  }
}

async function asset(request) {
  return await caches.match(request, { ignoreVary: true }) ?? fetch(request);
}

async function other(request) {
  try {
    return await withinPatience(fetch(request));
  } catch (err) {
    const copy = await stored(request);
    if (copy) return copy;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(page(event));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
  else event.respondWith(other(request));
});
