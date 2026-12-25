// The service worker, run as it is in a small imitation of its world: caches in
// memory, a network we control, and a clock that runs a hundred times faster.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const SOURCE = readFileSync(join(import.meta.dirname, '../../src/sw.js'), 'utf8');
const ORIGIN = 'https://pal.example';
const html = (stamp, name) => `<script src="/assets/${stamp}/js/${name}.js"></script>${name}`;
const FONT = '/assets/fonts/plex.woff2';

const typeOf = (path) => (path.endsWith('.js') ? 'text/javascript' : path.endsWith('.woff2') ? 'font/woff2' : 'text/html');

// One browser, with whatever is cached in it, across several builds of the site.
function browser() {
  const caches = new Map();
  const keyOf = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname;
  const open = async (name) => {
    if (!caches.has(name)) caches.set(name, new Map());
    const box = caches.get(name);
    return {
      keys: async () => [...box.keys()].map((path) => ({ url: ORIGIN + path })),
      match: async (r) => box.get(keyOf(r))?.clone(),
      put: async (r, res) => { box.set(keyOf(r), res); },
    };
  };
  const b = {
    caches,
    told: [],
    asked: [], // what the network was asked for
    site: { stamp: null, files: {} },
    network: async (path) => {
      b.asked.push(path);
      const { stamp, files } = b.site;
      const body = path === `/assets/${stamp}/site.json` ? JSON.stringify({ stamp, files: Object.fromEntries(Object.entries(files).map(([f, text]) => [f, [typeOf(f), text]])) })
        : path === FONT ? 'font' : files[path];
      const headers = { 'content-security-policy': "default-src 'self'", 'content-encoding': 'br', 'content-type': path.endsWith('.json') ? 'application/json' : typeOf(path) };
      return body === undefined ? new Response('gone', { status: 404 }) : new Response(body, { headers });
    },
    // The build that is on the server now.
    publish(stamp, names = ['', 'week-1/']) {
      b.site = { stamp, files: { '/offline/': html(stamp, 'offline'), [`/assets/${stamp}/js/app.js`]: `app ${stamp}`, ...Object.fromEntries(names.map((n) => [`/${n}`, html(stamp, n || 'home')])) } };
      return b;
    },
    worker(stamp = b.site.stamp, files = Object.keys(b.site.files)) {
      const on = {};
      const context = vm.createContext({
        URL, Request: class { constructor(path, init) { this.url = new URL(path, ORIGIN).href; Object.assign(this, init); } }, Response, Headers, Set, Promise,
        setTimeout: (fn, ms) => setTimeout(fn, ms / 100), clearTimeout,
        fetch: (r) => b.network(keyOf(r)),
        caches: {
          open, keys: async () => [...caches.keys()], delete: async (n) => caches.delete(n),
          match: async (r) => { for (const n of caches.keys()) { const hit = await (await open(n)).match(r); if (hit) return hit; } return undefined; },
        },
        self: {
          addEventListener: (type, fn) => { on[type] = fn; },
          skipWaiting: async () => {},
          location: { origin: ORIGIN },
          registration: {},
          clients: { claim: async () => {}, matchAll: async () => [{ postMessage: (m) => b.told.push(m) }] },
        },
      });
      const build = { stamp, all: `/assets/${stamp}/site.json`, files, fonts: [FONT] };
      vm.runInContext(SOURCE.replace('const BUILD = null;', `const BUILD = ${JSON.stringify(build)};`), context);
      const wait = async (type) => { let done; on[type]({ waitUntil: (p) => { done = p; } }); await done; };
      return {
        install: () => wait('install'),
        activate: () => wait('activate'),
        // → the answer, or null when the worker leaves the request alone. With
        // `safari`, the browser asks for the page ahead of the worker, and forgets
        // about it once the worker has answered.
        async get(path, { mode = 'navigate', method = 'GET', origin = ORIGIN, safari = false } = {}) {
          let answer = null;
          let answered = false;
          const preloadResponse = safari ? new Promise((resolve) => { b.network(path).then((res) => { if (!answered) resolve(res); }); }) : undefined;
          on.fetch({ request: { url: origin + path, method, mode }, preloadResponse, waitUntil() {}, respondWith: (p) => { answer = p; } });
          const res = answer && (await answer);
          answered = true;
          return res;
        },
      };
    },
    async update() {
      const w = b.worker();
      await w.install();
      await w.activate();
      return w;
    },
  };
  return b;
}

const text = async (res) => res && res.text();
const never = () => new Promise(() => {});

describe('without a connection', () => {
  it('every page and script of the build still opens', async () => {
    const b = browser().publish('one');
    const w = await b.update();
    b.network = async () => { throw new TypeError('offline'); };
    expect(await text(await w.get('/'))).toBe(html('one', 'home'));
    expect(await text(await w.get('/week-1'))).toBe(html('one', 'week-1/')); // typed without the last slash
    expect(await text(await w.get('/assets/one/js/app.js', { mode: 'no-cors' }))).toBe('app one');
    expect(await text(await w.get('/week-9/'))).toBe(html('one', 'offline'));
  });

  it.each([
    ['a network that never answers', never],
    ['a page that stops halfway', async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('<h1>Wee')) }))],
    ['a host that is failing', async () => new Response('bad gateway', { status: 502 })],
  ])('and so it does with %s', async (_, network) => {
    const b = browser().publish('one');
    const w = await b.update();
    b.network = network;
    expect(await text(await w.get('/week-1/'))).toBe(html('one', 'week-1/'));
  });

  // In a subway car between two stations. (A hundred times faster here.)
  it.each([['', false], [', in Safari', true]])('only the first page waits for a network that never answers, and pages are fresh again once it does%s', async (_, safari) => {
    const b = browser().publish('one');
    const w = await b.update();
    const { network } = b;
    const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
    const time = async (path) => { const from = performance.now(); await w.get(path, { safari }); return performance.now() - from; };
    b.network = never;
    expect(await time('/')).toBeGreaterThan(30);
    expect(await time('/week-1/')).toBeLessThan(20);
    b.publish('two');
    b.network = async (path) => { await pause(5); return network(path); };
    expect(await text(await w.get('/', { safari }))).toBe(html('one', 'home')); // finds out that the network is back
    await pause(15);
    expect(await text(await w.get('/', { safari }))).toBe(html('two', 'home'));
  });

  it('files without a build in their address are there at once', async () => {
    const b = browser().publish('one');
    b.site.files['/boot.js'] = 'boot';
    const w = await b.update();
    b.network = never;
    const from = performance.now();
    expect(await text(await w.get('/boot.js', { mode: 'no-cors' }))).toBe('boot');
    expect(performance.now() - from).toBeLessThan(20);
  });

  it('a script that never comes fails in the end, so that the page can start over with the stored build', async () => {
    const b = browser().publish('one');
    const w = await b.update();
    b.publish('two');
    const page = await w.get('/');
    expect(await text(page)).toBe(html('two', 'home'));
    b.network = never;
    await expect(w.get('/assets/two/js/app.js', { mode: 'no-cors' })).rejects.toThrow('too slow');
    expect(await text(await w.get('/'))).toBe(html('one', 'home'));
  });
});

describe('with a connection', () => {
  it('the whole site comes in one piece, and an update brings no font a second time', async () => {
    const b = browser().publish('one');
    await b.update();
    expect(b.asked.sort()).toEqual(['/assets/fonts/plex.woff2', '/assets/one/site.json']);
    b.asked.length = 0;
    b.publish('two');
    const w = await b.update();
    expect(b.asked).toEqual(['/assets/two/site.json']);
    b.network = never;
    expect(await text(await w.get(FONT, { mode: 'cors' }))).toBe('font');
    expect([...b.caches.get('pal9000-two').keys()].sort()).toEqual([FONT, ...Object.keys(b.site.files)].sort());
  });

  it('a stored file is what the host would have sent: of its own kind, and with the security policy', async () => {
    const b = browser().publish('one');
    const w = await b.update();
    b.network = never;
    const about = (res) => ['content-type', 'content-security-policy', 'content-encoding'].map((name) => res.headers.get(name));
    expect(about(await w.get('/week-1/'))).toEqual(['text/html', "default-src 'self'", null]);
    expect(about(await w.get('/assets/one/js/app.js', { mode: 'no-cors' }))).toEqual(['text/javascript', "default-src 'self'", null]);
  });

  it('pages come from the network, so that a week that just opened shows up', async () => {
    const b = browser().publish('one');
    const w = await b.update();
    b.publish('two', ['', 'week-1/', 'week-2/']);
    expect(await text(await w.get('/'))).toBe(html('two', 'home'));
    expect(await text(await w.get('/week-2/'))).toBe(html('two', 'week-2/'));
    expect((await w.get('/no-such-page/')).status).toBe(404);
  });

  it('never touches progress on its way to and from the server, or anything that isn\'t this site\'s', async () => {
    const w = await browser().publish('one').update();
    expect(await w.get('/api/sync', { mode: 'cors' })).toBeNull();
    expect(await w.get('/.netlify/scripts/cdp', { mode: 'no-cors' })).toBeNull();
    expect(await w.get('/week-1/', { method: 'POST' })).toBeNull();
    expect(await w.get('/script.js', { origin: 'https://stats.example', mode: 'no-cors' })).toBeNull();
  });
});

describe('when the site is updated', () => {
  it('a page of the build before still gets its own scripts, and older builds are cleared away', async () => {
    const b = browser().publish('one');
    b.caches.set('someone-elses', new Map());
    await b.update();
    b.publish('two');
    const w = await b.update();
    expect(await text(await w.get('/assets/one/js/app.js', { mode: 'no-cors' }))).toBe('app one');
    b.publish('three');
    await b.update();
    expect([...b.caches.keys()]).toEqual(['someone-elses', 'pal9000-two', 'pal9000-three']);
  });

  it('open pages are told, so that they can reload', async () => {
    const b = browser().publish('one');
    await b.update();
    expect(b.told).toEqual([{ build: 'one' }]);
  });

  it('halfway through an update, the next build is not taken for this one', async () => {
    const b = browser().publish('one');
    const w = b.worker();
    b.publish('two');
    await expect(w.install()).rejects.toThrow(/site\.json: HTTP 404/);
    const { network } = b;
    b.network = (path) => network(path.replace('one', 'two'));
    await expect(w.install()).rejects.toThrow(/another build/);
    expect([...b.caches.get('pal9000-one').keys()]).toEqual([FONT]);
  });

  it('a sign-in page that answers for every file is not stored as one of them', async () => {
    const b = browser().publish('one');
    const { network } = b;
    const portal = async () => new Response('<h1>Sign in to the Wi-Fi</h1>', { headers: { 'Content-Type': 'text/html' } });
    b.network = portal;
    await expect(b.worker().install()).rejects.toThrow();
    expect([...b.caches.get('pal9000-one').keys()]).toEqual([]);
    b.network = network;
    const w = await b.update();
    b.network = portal;
    expect(await text(await w.get('/assets/one/js/app.js', { mode: 'no-cors' }))).toBe('app one');
  });

  it.each([['the site', '/assets/one/site.json'], ['a font', FONT]])('an install that was cut off asks only for what is missing: %s', async (_, missing) => {
    const b = browser().publish('one');
    const { network } = b;
    b.network = async (path) => { if (path === missing) throw new TypeError('offline'); return network(path); };
    await expect(b.worker().install()).rejects.toThrow('offline');
    b.asked.length = 0;
    b.network = network;
    await b.worker().install();
    expect(b.asked).toEqual([missing]);
  });

  it('should storing it stop in the middle, the next visit makes it complete', async () => {
    const b = browser().publish('one');
    await b.update();
    b.caches.get('pal9000-one').delete('/week-1/');
    const w = await b.update();
    b.network = never;
    expect(await text(await w.get('/week-1/'))).toBe(html('one', 'week-1/'));
  });
});
