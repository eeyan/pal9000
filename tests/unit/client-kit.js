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
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { if (this.blocked) throw new Error('SecurityError'); return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { if (this.blocked || this.full) throw new Error('QuotaExceededError'); map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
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
      async send(path, body) {
        b.requests.push(path);
        if (!b.online) throw new TypeError('Failed to fetch');
        b.wire.pass = null; // only what the page itself sends counts
        const jar = b.wire.cookie;
        if (b.storage.blocked) b.wire.cookie = null;
        b.waiting += 1;
        try {
          const { headers, ...res } = await b.wire.call(path, JSON.parse(JSON.stringify(body)));
          if (b.storage.blocked) b.wire.cookie = jar;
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
      // Let `ms` pass, firing this tab's timers on the way.
      async wait(ms) {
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
      // Until nothing is under way any more. (`waiting` is stuck when a test holds an answer back.)
      async settle() { for (let calm = 0, n = 0; calm < 3 && n < 60; n += 1) { await new Promise(setImmediate); calm = b.waiting ? 0 : calm + 1; } },
    };
    b.tabs.push(tab);
    return tab;
  };
  // Browsers tell the other tabs when storage changes.
  b.ring = (from) => { for (const t of b.tabs) if (t !== from) t.store.refresh(); };
  return b;
}
