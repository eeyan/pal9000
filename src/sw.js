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
const PATIENCE_MS = 3500; //        for a page, before the stored copy is shown
const FILE_PATIENCE_MS = 10_000; // for a script or style that isn't stored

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
  if (path.endsWith('/')) {
    // The site may have been updated a second ago. A page from the next build asks
    // for scripts that this one doesn't have.
    if (!(await res.clone().text()).includes(`/assets/${BUILD.stamp}/`)) throw new Error(`${path}: from another build`);
  } else if (/text\/html/.test(res.headers.get('content-type'))) {
    // A Wi-Fi sign-in page answers to any name. Stored as a script, it would leave
    // the site broken until the next build.
    throw new Error(`${path}: not the file`);
  }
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

const stored = (request) => caches.open(CACHE).then((c) => c.match(request, { ignoreVary: true }));

// Between two stations a phone counts as connected, but nothing comes through. Once
// something has been waited for in vain, stored pages open at once, until an answer
// arrives again.
let stalled = false;

// The whole answer has to be here in time, not just its first bytes: a connection
// that stalls halfway would otherwise leave half a page.
async function fromNetwork(answer, patience) {
  const arrival = (async () => {
    const res = await answer;
    if (res.type === 'opaqueredirect') return res;
    const body = await res.arrayBuffer();
    stalled = false;
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  })();
  let timer;
  const tooLate = new Promise((_, reject) => {
    timer = setTimeout(() => { stalled = true; reject(new Error('too slow')); }, patience);
  });
  return Promise.race([arrival, tooLate]).finally(() => clearTimeout(timer));
}

async function page(event) {
  const answer = Promise.resolve(event.preloadResponse).then((res) => res ?? fetch(event.request));
  const { pathname } = new URL(event.request.url);
  const copy = await stored(pathname.endsWith('/') || pathname.includes('.') ? pathname : `${pathname}/`);
  try {
    const res = await fromNetwork(answer, copy && stalled ? 0 : PATIENCE_MS);
    if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
    return res;
  } catch (err) {
    // Is the connection back for the next page? The worker has to ask by itself:
    // Safari drops its own request for a page that has been answered from here.
    if (stalled) event.waitUntil(fetch(event.request.url, { cache: 'no-store' }).then((res) => res.arrayBuffer()).then(() => { stalled = false; }, () => {}));
    const instead = copy ?? await stored('/offline/');
    if (instead) return instead;
    throw err;
  }
}

// Scripts, styles and fonts, and the few files that have no build in their address.
// If one doesn't come, the page starts over (boot.js), with a stored copy.
async function file(request) {
  return await stored(request) ?? await caches.match(request, { ignoreVary: true }) ?? fromNetwork(fetch(request), FILE_PATIENCE_MS);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(request.mode === 'navigate' ? page(event) : file(request));
});
