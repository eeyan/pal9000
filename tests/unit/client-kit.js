// Browsers in miniature: localStorage, tabs, a connection that comes and goes,
// and the real store and sync talking to the real API (server-kit.js).
import { createStore } from '../../src/assets/js/store.js';
import { createSync } from '../../src/assets/js/sync.js';

export function fakeStorage() {
  const map = new Map();
  return {
    map,
    blocked: false, // the browser refuses cookies and storage altogether
    full: false, //    it can be read, but takes nothing new
    drops: false, //   it says yes to a write and keeps nothing
    writes: 0, //      how often it has been changed
    look() { if (this.blocked) throw new Error('SecurityError'); },
    get length() { this.look(); return map.size; },
    key(i) { this.look(); return [...map.keys()][i] ?? null; },
    getItem(k) { this.look(); return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      this.look();
      if (this.full) throw new Error('QuotaExceededError');
      if (this.drops) return;
      this.writes += 1;
      map.set(k, String(v));
    },
    removeItem(k) { this.look(); this.writes += 1; map.delete(k); },
    clear() { this.writes += 1; map.clear(); },
    // As it was at another time: `was` is a copy of `map`.
    restore(was) { this.clear(); for (const [k, v] of was) map.set(k, v); },
  };
}

// Until nothing is under way any more, however long this computer takes for it: the
// encryption is real.
async function quiet(underWay) {
  const start = performance.now();
  for (let calm = 0; calm < 4;) {
    await new Promise(setImmediate);
    calm = underWay() ? 0 : calm + 1;
    if (performance.now() - start > 20_000) throw new Error('a request has been under way for 20 seconds');
  }
}

// One browser: shared storage and cookie, any number of tabs.
export function browser(w, { clockOff = 0, ...options } = {}) {
  const b = { storage: fakeStorage(), wire: w.device(), online: true, tabs: [], requests: [], waiting: 0 };
  const clock = () => w.now + clockOff;
  b.open = () => {
    const timers = new Map();
    let n = 0;
    const store = createStore({ storage: b.storage, clock });
    const sync = createSync({
      store,
      clock,
      setTimer: (fn, ms) => { n += 1; timers.set(n, { fn, at: w.now + ms }); return n; },
      clearTimer: (id) => timers.delete(id),
      async send(path, body, { credentials } = {}) {
        b.requests.push(path);
        if (!b.online) throw new TypeError('Failed to fetch');
        b.wire.pass = null; // only what the page itself sends counts
        const jar = b.wire.cookie;
        const noCookies = b.storage.blocked || credentials === 'omit';
        if (noCookies) b.wire.cookie = null;
        b.waiting += 1;
        try {
          const { headers, ...res } = await b.wire.call(path, JSON.parse(JSON.stringify(body)));
          if (noCookies) b.wire.cookie = jar;
          if (b.loseAnswers) throw new TypeError('Failed to fetch');
          return res;
        } finally {
          b.waiting -= 1;
        }
      },
      ...options,
    });
    const tab = {
      store,
      sync,
      // Let `ms` pass, firing this tab's timers on the way. (What is on its way now arrives first.)
      async wait(ms) {
        await tab.settle();
        const end = w.now + ms;
        for (;;) {
          const next = [...timers].filter(([, t]) => t.at <= end).sort(([, x], [, y]) => x.at - y.at)[0];
          if (!next) break;
          w.now = Math.max(w.now, next[1].at);
          timers.delete(next[0]);
          next[1].fn();
          await tab.settle();
        }
        w.now = end;
      },
      settle: () => quiet(() => b.waiting),
    };
    b.tabs.push(tab);
    return tab;
  };
  // The next answer to `path` is kept back until what this returns is called.
  b.hold = (path) => {
    const { call } = b.wire;
    let release;
    const released = new Promise((done) => { release = done; });
    b.wire.call = async (to, ...rest) => {
      if (to !== path) return call(to, ...rest);
      b.wire.call = call;
      const res = await call(to, ...rest);
      b.waiting -= 1;
      await released;
      b.waiting += 1;
      return res;
    };
    return release;
  };
  // Browsers tell the other tabs when storage changes.
  b.ring = (from) => { for (const t of b.tabs) if (t !== from) t.store.refresh(); };
  return b;
}

// ---------- a connection that takes its time ----------

// The same browsers, on a network where every request travels in two legs, there and
// back. On a slow connection (`b.slow`) each leg waits in `net.held` until the test lets
// it through with net.step(): so answers arrive in any order, late, or after the page
// has given up on them, and a request that the page gave up on may reach the server all
// the same. The cookie is set when the answer arrives, also for a page that is gone by
// then. Such a page (b.shut) runs no more code, whatever arrives for it. `net.sent` counts
// the requests, and `b.cookieBy` is the number of the one that brought the cookie.
//
// `chance` is the test's source of randomness: () → [0, 1).
export function network(w, chance = Math.random) {
  const net = { held: [], flying: 0, browsers: [], sent: 0 };
  const drop = (e) => { const i = net.held.indexOf(e); if (i >= 0) net.held.splice(i, 1); };

  // Let one leg of a request through.
  net.step = async (e) => {
    if (e.leg === 'there') {
      e.leg = 'at the server';
      const res = await w.api.handle(new Request(`https://pal.example/api/${e.path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(e.cookie ? { cookie: e.cookie } : {}) },
        body: JSON.stringify(e.body),
      }), { ip: '10.0.0.1' });
      e.set = res.headers.get('set-cookie');
      e.answer = { status: res.status, ...(await res.json()) };
      e.leg = 'back';
      if (e.givenUp) drop(e); // nobody is waiting for it any more
      return;
    }
    if (e.leg !== 'back') return;
    drop(e);
    const { b, tab } = e;
    if (b.loseAnswers) {
      if (!tab.gone) e.reject(new TypeError('Failed to fetch'));
      return;
    }
    if (e.set && !e.noCookies && !b.storage.blocked) Object.assign(b, { cookie: /Max-Age=0/.test(e.set) ? null : e.set.split(';')[0], cookieBy: e.n });
    if (!tab.gone) e.resolve(e.answer);
  };

  // (What is held stays held.)
  net.settle = () => quiet(() => net.flying);

  // Let `ms` pass: timers fire in order on every page that is still there, and a page
  // gives up on a request after fifteen seconds.
  net.pass = async (ms) => {
    const end = w.now + ms;
    for (;;) {
      const next = net.browsers.flatMap((b) => b.tabs.flatMap((tab) => [...tab.timers].map(([id, t]) => ({ tab, id, ...t }))))
        .filter((t) => t.at <= end).sort((x, y) => x.at - y.at)[0];
      if (!next) break;
      w.now = Math.max(w.now, next.at);
      next.tab.timers.delete(next.id);
      next.fn();
      await net.settle();
    }
    w.now = end;
    for (const e of [...net.held]) {
      if (e.givenUp || w.now - e.sentAt < 15_000) continue;
      if (!e.tab.gone) e.reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
      if (e.leg === 'back' || chance() < 0.5) drop(e);
      else e.givenUp = true; // it still gets there
    }
    await net.settle();
  };

  // The browser is gone, with all its pages. What was on its way to the server may still
  // get there.
  net.crash = (b) => {
    for (const e of net.held.filter((x) => x.b === b)) {
      if (e.leg === 'back' || chance() < 0.5) drop(e);
      else e.givenUp = true;
    }
    for (const tab of [...b.tabs]) b.shut(tab);
  };

  net.browser = (name) => {
    const b = { name, storage: fakeStorage(), cookie: null, online: true, slow: false, loseAnswers: false, clockOff: 0, tabs: [] };
    const clock = () => w.now + b.clockOff;
    b.open = () => {
      const tab = { gone: false, timers: new Map() };
      let n = 0;
      tab.store = createStore({ storage: b.storage, clock });
      tab.sync = createSync({
        store: tab.store,
        clock,
        // (app.js: no copy on the server from a browser that keeps neither storage nor cookies.)
        serverCopy: tab.store.kept || !b.storage.blocked,
        setTimer: (fn, ms) => { n += 1; tab.timers.set(n, { fn, at: w.now + ms }); return n; },
        clearTimer: (id) => tab.timers.delete(id),
        send(path, body, { credentials } = {}) {
          if (tab.gone) return new Promise(() => {});
          if (!b.online) return Promise.reject(new TypeError('Failed to fetch'));
          const noCookies = b.storage.blocked || credentials === 'omit';
          net.sent += 1;
          const e = { n: net.sent, b, tab, path, body: JSON.parse(JSON.stringify(body)), cookie: noCookies ? null : b.cookie, noCookies, sentAt: w.now, leg: 'there' };
          const answer = new Promise((resolve, reject) => { Object.assign(e, { resolve, reject }); });
          if (b.slow) {
            net.held.push(e);
          } else {
            net.flying += 1;
            net.step(e).then(() => net.step(e)).finally(() => { net.flying -= 1; });
          }
          return answer;
        },
      });
      b.tabs.push(tab);
      return tab;
    };
    // The page is closed, or loaded again.
    b.shut = (tab) => {
      tab.gone = true;
      tab.sync.close();
      b.tabs.splice(b.tabs.indexOf(tab), 1);
    };
    net.browsers.push(b);
    return b;
  };
  return net;
}
