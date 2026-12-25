// What goes to the server without saying who sent it: messages to the instructor
// (report.js) and answers for the class totals (stats.js).
//
// Each is put in the box first and taken out only when the server has confirmed
// it, so that a tunnel, a closed page or a dead battery doesn't lose it. It has a
// random number of its own, by which the server knows one that arrives twice.
//
// createOutbox takes its storage and clock as arguments; app.js makes the one the
// site uses, and says when to send what is waiting.

import { post } from './sync.js';
import { SERVER_COPY, TERM } from './term.js';

const PREFIX = 'pal9000.outbox.';
const KEEP_MS = 30 * 86_400_000; // by then a message is no longer news

const randomNumber = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export function createOutbox({ storage, store, clock = Date.now, serverCopy = SERVER_COPY }) {
  const underWay = new Set();

  // Nobody asked the student for the totals. So they don't go from a device that
  // keeps everything to itself, not even if they were put here before that.
  const wanted = (x) => x?.term === TERM.id && clock() - x.at < KEEP_MS && (x.path !== 'stats' || (serverCopy && !store.localOnly));

  // In a browser that stores nothing there is never anything in the box.
  function keys() {
    try {
      return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key) => key?.startsWith(PREFIX));
    } catch { return []; }
  }
  function read(key) {
    try { return JSON.parse(storage.getItem(key)); } catch { return null; }
  }
  function drop(key) {
    try { storage.removeItem(key); } catch { /* it isn't there either */ }
  }

  // Leave something to be sent by the next sendAll().
  function put(path, body) {
    const nonce = randomNumber();
    const entry = { path, body: { ...body, nonce }, term: TERM.id, at: clock() };
    const key = PREFIX + nonce;
    try { if (wanted(entry)) storage.setItem(key, JSON.stringify(entry)); } catch { /* it isn't kept */ }
    return { key, ...entry };
  }

  // Throw away what is not to be sent any more. → [{ key, path, body }]
  function waiting() {
    const box = keys().map((key) => ({ key, ...read(key) }));
    for (const x of box) if (!wanted(x)) drop(x.key);
    return box.filter(wanted);
  }

  // → whether the server has it now
  async function deliver({ key, path, body }) {
    if (underWay.has(key)) return false;
    underWay.add(key);
    // Without the cookie, which says whose progress is on this device. The
    // request goes on when the page is closed.
    const res = await post(path, body, { credentials: 'omit', keepalive: true, timeout: 10_000 }).catch(() => ({}));
    underWay.delete(key);
    if (res.ok || res.status === 400) drop(key); // 400: it will never take it
    return res.ok === true;
  }

  store.subscribe(() => { if (store.localOnly) waiting(); });

  return {
    put,
    // → 'sent', 'kept' (on this device, to be sent later) or 'failed' (neither)
    async sendNow(path, body) {
      const entry = put(path, body);
      if (await deliver(entry)) return 'sent';
      return read(entry.key) ? 'kept' : 'failed';
    },
    sendAll: () => Promise.all(waiting().map(deliver)),
  };
}
