// Keeps the server's copy of the student's progress up to date.
//
// There is no save button and nothing to turn on. Every change goes to the
// server within a few seconds, at once when a week is finished or the page is
// put away, and again until the server has confirmed it. A device whose storage
// was cleared asks for its copy back when the site opens.
//
// "Saved" is a claim about the data, not about a status code: it is shown only
// after checking that the document the server sent back contains everything
// this device sent.

import { SERVER_COPY, TERM } from './term.js';
import { contains, isEmpty, merge, parseDoc, since } from './doc.js';

const QUIET_MS = 4_000; //      wait this long after a change for the next one
const LONGEST_WAIT_MS = 15_000; // but no longer than this
const FRESH_MS = 60_000; //     how long a look at the server stays good
const SECOND_LOOK_MS = 1_000;
const QUICK_MS = 10_000; //     an answer that took longer doesn't tell what time it is
const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000, 300_000];
const KEEPALIVE_MAX = 60_000; // bytes; browsers cap what may be sent from a closing page

export class NotTheApi extends Error {}

export async function post(path, body, { keepalive = false, timeout = 15_000, credentials = 'same-origin' } = {}) {
  const payload = JSON.stringify(body);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    const res = await fetch(`/api/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials,
      body: payload,
      keepalive: keepalive && new Blob([payload]).size < KEEPALIVE_MAX,
      signal: abort.signal,
    });
    // A Wi-Fi sign-in page, or a host without the API, answers in HTML.
    if (!/json/.test(res.headers.get('content-type') ?? '')) throw new NotTheApi(`HTTP ${res.status}`);
    return { status: res.status, ...(await res.json()) };
  } finally {
    clearTimeout(timer);
  }
}

// status:
//   'checking'      first look at the server
//   'none'          nothing to save yet
//   'saving'        something hasn't been confirmed yet
//   'saved'         the server has everything this device has
//   'offline'       no connection; kept on this device and sent later
//   'unreachable'   connected, but the server isn't answering properly; likewise
//   'device'        kept on this device only: the student's choice, or the site's
//   'over'          the semester's records have been deleted, as announced
// and three that wait for the student, with everything kept on this device:
//   'disconnected'  another of their devices disconnected this one
//   'erased'        the record was deleted, from another device
//   'outdated'      this page belongs to an earlier semester or version; reload
const WAITING = { 'other-term': 'outdated', 'term-over': 'over', disconnected: 'disconnected', erased: 'erased' };

export function createSync({ store, send = post, clock = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, serverCopy = SERVER_COPY }) {
  const listeners = new Set();
  const state = { status: 'checking', lastError: null };
  let halted = null; //    { status, pass }: no more saving until something changes
  let queued = null;
  let timer = null;
  let firstChange = 0;
  let failures = 0;
  let closed = false;
  let last = null; //      { doc, gen, pass }: what the server was last seen to have

  function set(next) {
    if (Object.keys(next).every((k) => state[k] === next[k])) return;
    Object.assign(state, next);
    for (const fn of listeners) fn({ ...state });
  }

  function halt(status, lastError = null) {
    halted = { status, pass: store.pass };
    cancelTimer();
    set({ status, lastError });
  }

  function cancelTimer() {
    if (timer) clearTimer(timer);
    timer = null;
  }
  function later(ms) {
    if (closed || halted) return;
    cancelTimer();
    timer = setTimer(() => { timer = null; run(); }, ms);
  }

  // Requests take turns, so that the answer to one is never mistaken for the
  // state of things after another.
  let turn = Promise.resolve();
  function inTurn(fn) {
    const mine = turn.then(fn);
    turn = mine.catch(() => {});
    return mine;
  }

  // Asked a moment ago? A look "in the future" was at a clock set wrong, and says nothing.
  const justLooked = () => { const ago = clock() - store.syncedAt; return ago >= 0 && ago < FRESH_MS; };

  const outgoing = () => (isEmpty(store.doc) ? null : store.doc);

  // What tells the server which record this is.
  const whose = () => ({ pass: store.pass, ...(store.fresh && { fresh: true }) });

  // Every request goes through here. The answer also tells how far off this device's
  // clock is.
  async function call(path, body, options) {
    const asked = clock();
    const res = await send(path, { ...whose(), ...body }, options);
    const took = clock() - asked;
    return { ...res, ...(Number.isFinite(res.now) && took >= 0 && took < QUICK_MS && { skew: res.now - clock() }) };
  }

  // Take the server's answer to anything that returns a document.
  function absorb(res, sent, gen) {
    const doc = res.doc ? parseDoc(res.doc, TERM.id) : null;
    if (sent && !(doc && contains(doc, sent))) throw Object.assign(new Error('the server\'s copy is missing something'), { answered: true });
    if (!store.confirm(doc, { pass: res.pass, record: res.record, skew: res.skew, gen })) return;
    last = doc && { doc, gen: store.gen, pass: store.pass };
    failures = 0;
    halted = null;
    settled();
  }

  function settled() {
    set({ status: store.dirty ? 'saving' : (isEmpty(store.doc) ? 'none' : 'saved'), lastError: null });
  }

  // Only what is new since the server's last answer has to go: a semester grows large,
  // and a browser lets only a small request outlive its page. The answer always has the
  // whole document. Should the server have less than it seemed to, that shows, and what
  // is missing goes with the next save.
  const news = () => {
    if (!store.dirty) return null;
    return last?.gen === store.gen && last.pass === store.pass ? since(store.doc, last.doc) : outgoing();
  };

  // `closing`: the page is being put away.
  async function once(closing) {
    store.refresh(); // another tab may have connected this device to something else
    if (halted || closed) return;
    const [sent, gen] = [news(), store.gen];
    if (sent) set({ status: 'saving' });
    try {
      const res = await call('sync', { doc: sent }, { keepalive: closing });
      if (res.ok) {
        absorb(res, sent, gen);
      } else if (WAITING[res.error] && gen === store.gen) {
        halt(WAITING[res.error], res.error);
      } else {
        throw Object.assign(new Error(res.error ?? `HTTP ${res.status}`), { answered: true });
      }
    } catch (err) {
      failures += 1;
      set({ status: err.answered || err instanceof NotTheApi ? 'unreachable' : 'offline', lastError: err.message });
      later(RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]);
    }
  }

  function run() {
    if (halted || closed) return Promise.resolve();
    cancelTimer();
    firstChange = 0;
    queued ??= inTurn(() => { queued = null; return once(false); });
    return queued;
  }

  // Everything but saving. → the answer, with `error` instead of an exception.
  async function ask(path, body = {}, options = {}) {
    try {
      const res = await call(path, body, options);
      return res.ok ? res : { ...res, error: res.error ?? 'failed' };
    } catch (err) {
      return { error: err instanceof NotTheApi ? 'unreachable' : 'offline' };
    }
  }

  // Make sure the server has everything before something is taken off this device.
  async function allSaved() {
    if (store.dirty && !halted) await once(false);
    return !store.dirty;
  }

  store.subscribe(({ switched }) => {
    if (closed) return;
    if (store.outdated) { if (halted?.status !== 'outdated') halt('outdated'); return; }
    // Something was decided, perhaps in another tab.
    if (halted && serverCopy && !store.localOnly && halted.status !== 'outdated' && (switched || store.pass !== halted.pass)) {
      halted = null;
      run();
      return;
    }
    if (store.localOnly && !halted) { halt('device'); return; }
    if (switched && !halted) settled();
    if (halted || !store.dirty) return;
    if (state.status !== 'offline' && state.status !== 'unreachable') set({ status: 'saving' });
    const now = clock();
    firstChange ||= now;
    later(Math.max(0, Math.min(QUIET_MS, firstChange + LONGEST_WAIT_MS - now)));
  });

  if (store.outdated) halt('outdated');
  else if (!serverCopy || store.localOnly) halt('device');

  // ---------- what the student can ask for ----------
  // Each resolves to the server's answer, or { error }.

  // A code to type on another device, good for 15 minutes.
  const pair = () => inTurn(async () => {
    if (!halted) await once(false); // so that the other device gets everything
    return ask('pair');
  });

  // The recovery key: the same one every time, unless replaced.
  const recoveryKey = ({ replace = false } = {}) => inTurn(async () => {
    if (!store.pass && !halted) await once(false);
    const gen = store.gen;
    const res = await ask('key', { replace });
    // No answer doesn't mean that there is no new key. The next look at the server tells.
    if (res.error) run();
    else if (gen === store.gen) store.hasKey(res.name);
    return res;
  });

  // Connect this device with a code from another one, or a recovery key. What is
  // on it goes along: the page has asked whether it is the same student's.
  const connect = (code) => inTurn(async () => {
    const [sent, gen] = [outgoing(), store.gen];
    const res = await ask('join', { code, doc: sent });
    if (!res.error) {
      try {
        absorb(res, sent, gen);
      } catch {
        return { error: 'failed' };
      }
    }
    return res;
  });

  // Someone else's turn on a shared device. What is here is set aside with its
  // pass, and the device starts over with nothing on it, or with what `aside`
  // holds. All of it happens on the device, so it works offline too. (What was set
  // aside is dropped once it is stored in its new place, and not before.)
  async function switchTo(aside = null) {
    const done = await inTurn(async () => {
      if (!halted) await allSaved(); // if it can't be now, it will be when they are back
      if (!store.setAside()) return { error: 'not-kept' };
      store.handOver(aside ?? {});
      if (aside && store.kept) store.dropAside(aside.id);
      return { ok: true };
    });
    if (!done.error) await run();
    return done;
  }

  // What was set aside turns out to be the same student's: add it in. (Likewise.)
  async function takeIn(aside) {
    store.update((d) => merge(d, aside.doc));
    if (!store.name) store.setName(aside.name);
    await run();
    const isIn = contains(store.doc, aside.doc);
    if (!isIn || (!store.kept && store.dirty)) return { error: 'not-kept' };
    store.dropAside(aside.id);
    return { ok: true };
  }

  // Take what was set aside off this device. It may be someone else's, who isn't here to be
  // asked. So it goes only when their own record has all of it, by what the server says now.
  // (It is asked without cookies: the one in its answer would take the place of this
  // student's.)
  const tokenOf = (pass) => pass?.split('.')[1];
  const dropAside = (aside) => inTurn(async () => {
    if (aside.pass) {
      const res = await ask('sync', { pass: aside.pass, fresh: true, doc: aside.doc }, { credentials: 'omit' });
      // Its owner has deleted it, or the semester is over. Or they have disconnected this
      // device, which had nothing that wasn't online.
      const settledBefore = ['erased', 'term-over'].includes(res.error) || (res.error === 'disconnected' && aside.saved);
      if (res.error && !settledBefore) return res;
      // (Had the server lost their record, it would have made a new one just now, which
      // nobody could open.)
      if (!res.error && (tokenOf(res.pass) !== tokenOf(aside.pass) || !contains(parseDoc(res.doc, TERM.id), aside.doc))) return { error: 'failed' };
    }
    store.dropAside(aside.id);
    return { ok: true };
  });

  // Take the student's progress off this device; it stays online.
  const leave = () => inTurn(async () => {
    if (!await allSaved()) return { error: 'not-saved' };
    const res = await ask('leave');
    if (!res.error) store.forgetAll();
    return res;
  });

  // Disconnect every other device.
  const leaveOthers = () => inTurn(async () => {
    const gen = store.gen;
    const res = await ask('leave', { others: true });
    if (!res.error) absorb(res, null, gen);
    return res;
  });

  // After 'disconnected' or 'erased': go on with what is here as a new record,
  // or take it off this device too.
  function startOver() {
    halted = null;
    store.disconnect();
    return run();
  }
  const forget = () => inTurn(async () => {
    const before = whose();
    store.forgetAll();
    await ask('leave', before);
    return { ok: true };
  });

  // Delete the record. What is on this device goes too, unless `keepHere`.
  const erase = ({ keepHere = false } = {}) => inTurn(async () => {
    // (Kept on this device only? Then there is nothing online.)
    const res = halted?.status === 'device' ? {} : await ask('erase', { confirm: true });
    // Nothing there to delete is as good as deleted.
    if (res.error && !['no-record', 'erased', 'term-over'].includes(res.error)) return res;
    if (!keepHere) store.forgetAll();
    return { ok: true };
  });

  // Keep everything on this device only, and delete the server's copy; or the
  // other way around.
  async function setLocalOnly(only) {
    if (!only) {
      halted = null;
      store.disconnect({ localOnly: false });
      await run();
      return { ok: true };
    }
    const res = await erase({ keepHere: true });
    if (!res.error) store.disconnect({ localOnly: true });
    return res;
  }

  // Earlier versions of the record: their names, or one of them.
  const copies = () => inTurn(() => ask('copies'));
  const copy = (name) => inTurn(async () => {
    const res = await ask('copies', { copy: name });
    return res.error ? res : { ...res, doc: parseDoc(res.doc, TERM.id) };
  });

  return {
    get state() { return { ...state }; },
    subscribe(fn) {
      listeners.add(fn);
      fn({ ...state });
      return () => listeners.delete(fn);
    },
    run,

    // Look at the server when a page opens. Resolves once there is an answer,
    // or after `patience` ms so that a bad connection never holds up a quiz. With
    // nothing on this device it asks twice: someone who finds the page empty may
    // believe that their work is gone.
    start({ patience = 3_000 } = {}) {
      if (halted) return Promise.resolve();
      if (!store.dirty && !isEmpty(store.doc) && store.pass && justLooked()) {
        set({ status: 'saved' });
        return Promise.resolve();
      }
      const pause = (ms) => new Promise((r) => { setTimer(r, ms); });
      const looked = run().then(async () => {
        if (!failures || !isEmpty(store.doc)) return;
        await pause(SECOND_LOOK_MS);
        await run();
      });
      return Promise.race([looked, pause(patience)]);
    },

    // The page is being put away: send what's left with a request that outlives
    // it. No time to take turns.
    flush() {
      store.refresh();
      if (!halted && !closed && store.dirty) once(true);
    },

    // The page is back, or the connection is.
    wake() {
      store.refresh();
      failures = 0;
      if (store.dirty || !justLooked()) run();
    },

    close() {
      closed = true;
      cancelTimer();
    },

    pair, recoveryKey, connect, switchTo, takeIn, dropAside, leave, leaveOthers, startOver, forget, erase, setLocalOnly, copies, copy,
  };
}
