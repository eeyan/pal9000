// A fake world for the API: storage in memory, a clock we control, and
// "devices" that keep cookies the way a browser does.
import { TERM as THIS } from '../../src/assets/js/term.js';
import { createApi } from '../../server/api.js';
import { memoryStore } from '../../server/store-memory.js';
import { emptyDoc, merge, parseDoc } from '../../src/assets/js/doc.js';

export const TERM = THIS.id;
export const T0 = Date.parse('2027-02-02T18:00:00Z');

export function world({ store = memoryStore(), ...options } = {}) {
  const w = { store, now: T0, logs: [] };
  w.api = createApi({
    store, term: TERM, clock: () => w.now, guessCost: 1, pause: () => new Promise(setImmediate), log: (...a) => w.logs.push(a.join(' ')), ...options,
  });
  w.device = () => device(w);
  return w;
}

function device(w) {
  const d = {
    cookie: null,
    pass: null, // the page's own copy of what is in the cookie
    doc: emptyDoc(TERM),
    async call(path, body = {}, { method = 'POST', headers = {}, ip = '10.0.0.1' } = {}) {
      const res = await w.api.handle(new Request(`https://pal.example/api/${path}`, {
        method,
        headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(d.cookie ? { cookie: d.cookie } : {}), ...headers },
        body: method === 'GET' ? undefined : JSON.stringify({ pass: d.pass, ...body }),
      }), { ip });
      const set = res.headers.get('set-cookie');
      if (set) d.cookie = /Max-Age=0/.test(set) ? null : set.split(';')[0];
      d.setCookie = set;
      const answer = await res.json();
      if (answer.pass) d.pass = answer.pass;
      if (path === 'leave' && res.ok && !body.others) d.pass = null;
      return { status: res.status, headers: res.headers, ...answer };
    },
    // What the browser does with an answer: take back the merge.
    async send(path, body) {
      const r = await d.call(path, body);
      if (r.status === 200 && r.doc) d.doc = merge(d.doc, parseDoc(r.doc, TERM));
      return r;
    },
    sync: () => d.send('sync', { doc: d.doc }),
    // Connect with a code or a recovery key, bringing along what is here.
    join: (code, extra = {}) => d.send('join', { code, doc: d.doc, ...extra }),
    // Let another device in with a short code.
    async invite(other, extra) {
      const { code, ...r } = await d.call('pair');
      return code ? other.join(code, extra) : r;
    },
    // Safari clears script-writable storage; the server-set cookie stays.
    wipeStorage() { d.doc = emptyDoc(TERM); d.pass = null; },
    // The other way around: storage stays, the cookie is gone.
    wipeCookie() { d.cookie = null; },
    // A new phone, or "clear history and website data".
    wipeEverything() { d.wipeStorage(); d.wipeCookie(); },
  };
  return d;
}
