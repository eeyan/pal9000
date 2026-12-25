// What this device knows about its student: one localStorage entry with the
// progress document (doc.js), the name for the completion record, and the pass
// that opens the server's copy. It is read back and merged on every write, so
// two open tabs can't overwrite each other.
//
// If the browser won't store anything (cookies blocked, a full disk), everything
// lives in memory and `kept` is false, so the page can say so. Such a browser
// may not find the server's copy again either: only a recovery key does.
//
// createStore takes its storage and clock as arguments; app.js makes the one
// the site uses.

import { TERM } from './term.js';
import { contains, DOC_VERSION, emptyDoc, isEmpty, merge, parseDoc } from './doc.js';

const OURS = 'pal9000'; // what every key of this site starts with
export const DOC_KEY = `${OURS}.doc.${TERM.id}`;
const ASIDE_PREFIX = `${OURS}.aside.${TERM.id}.`;
const NAME_MAX = 60;
// A device clock this far off gets corrected by the server's.
const SKEW_MIN = 2 * 60_000;

// A short fingerprint of a document, to tell whether two copies are the same.
export function fingerprint(doc) {
  const s = JSON.stringify(merge(doc, emptyDoc(doc.term)));
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < s.length; i += 1) {
    a = Math.imul(a ^ s.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ s.charCodeAt(i), 1597334677);
  }
  return `${s.length}.${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const text = (x) => (typeof x === 'string' ? x : null);

// Always the same text for the same state, so that two tabs never take turns
// "correcting" each other's.
const serialize = ({ gen, doc, name, pass, fresh, record, localOnly, synced, syncedAt, skew }) => JSON.stringify({
  gen, doc, name, pass, fresh, record, localOnly, synced, syncedAt, skew,
});

export function createStore({ storage, clock = Date.now }) {
  const listeners = new Set();
  let kept = true;
  let blind = false; // storage couldn't even be read
  let adrift = false; // what is stored is someone else's, and there's no room to set this tab's work aside
  let ahead = false; // what is stored was written by a newer version of the site, in another tab

  // What storage holds, or null. Something unreadable is moved out of the way,
  // never overwritten: it may be the only copy, and support can still open it. What a
  // newer version has written is not for this one to touch.
  function read() {
    let raw = null;
    try {
      raw = storage.getItem(DOC_KEY);
      blind = false;
    } catch {
      [kept, blind] = [false, true];
    }
    if (raw === null) return null;
    try {
      const r = JSON.parse(raw);
      ahead = r.doc?.v > DOC_VERSION;
      if (ahead) return null;
      return {
        gen: Number(r.gen) || 0,
        doc: parseDoc(r.doc, TERM.id),
        name: text(r.name)?.slice(0, NAME_MAX) ?? '',
        pass: text(r.pass),
        fresh: r.fresh === true,
        record: r.record && typeof r.record === 'object' ? r.record : null,
        localOnly: r.localOnly === true,
        synced: text(r.synced),
        syncedAt: Number(r.syncedAt) || 0,
        skew: Number(r.skew) || 0,
      };
    } catch {
      try {
        if (storage.getItem(`${DOC_KEY}.damaged`) === null) storage.setItem(`${DOC_KEY}.damaged`, raw);
      } catch { /* nowhere to put it */ }
      return null;
    }
  }

  // Kept only counts once it has been read back: some browsers accept a write
  // and drop it.
  function write() {
    if (adrift) return;
    try {
      const json = serialize(state);
      storage.setItem(DOC_KEY, json);
      kept = storage.getItem(DOC_KEY) === json;
    } catch {
      kept = false;
    }
  }

  // gen        goes up when this device changes hands, so that nothing of the
  //            last student, in another tab or still on its way from the server,
  //            ends up with the next one
  // pass       `<record id>.<token>`: opens the server's copy; also in a cookie
  // fresh      this device has changed hands and the cookie may still be the last
  //            student's: the server must not go by it
  // record     about the server's copy: { devices, key }, how many use it and what its
  //            recovery key is called, if it has one
  // localOnly  the student has chosen to keep everything on this device
  // synced     fingerprint of what the server last confirmed, and when
  const blank = (gen = 0) => ({
    gen, doc: emptyDoc(TERM.id), name: '', pass: null, fresh: false, record: null, localOnly: false, synced: null, syncedAt: 0, skew: 0,
  });
  let state = read() ?? blank();

  // With nothing here yet, find out whether anything would stay: better to say so
  // before the first answer than after it.
  if (kept && isEmpty(state.doc)) {
    const probe = `${DOC_KEY}.probe`;
    try {
      storage.setItem(probe, '1');
      kept = storage.getItem(probe) === '1';
      storage.removeItem(probe);
    } catch {
      kept = false;
    }
  }

  // Take in what another tab has written. → false if this one can't go on: the device
  // changed hands, or the site has moved on to a newer version.
  let disk = null; // what was there
  function catchUp() {
    const [mine, wasKept, wasBlind, wasAhead] = [state, kept, blind, ahead];
    disk = read();
    if (ahead) {
      if (!wasAhead) tell();
      return false;
    }
    if (!disk || disk.gen < mine.gen) return true; // cleared under us, or from before a hand-over; the next write settles it
    if (disk.gen > mine.gen && (mine.pass === null || recordOf(mine) !== recordOf(disk))) {
      // Nothing is dropped, though: what this tab has and nobody else took is
      // set aside first. If there's no room, the tab holds on to it.
      const elsewhere = isEmpty(mine.doc) || [disk, ...api.asides()].some((x) => contains(x.doc, mine.doc));
      adrift = !elsewhere && !putAside(mine);
      kept = !adrift;
      if (adrift) return true;
      state = disk;
      tell({ switched: true });
      return false;
    }
    // Which knows better how things stand with the server? What is stored, unless
    // this tab has had news that it couldn't store.
    const base = wasKept || wasBlind || disk.syncedAt > mine.syncedAt ? disk : mine;
    state = { ...base, gen: disk.gen, doc: merge(mine.doc, disk.doc) };
    return true;
  }

  const recordOf = (x) => x.pass?.split('.')[0] ?? null;

  // → false if it couldn't be kept.
  function putAside({ doc, name, pass, localOnly, synced, record }) {
    if (isEmpty(doc)) return true;
    try {
      let at = clock();
      while (storage.getItem(`${ASIDE_PREFIX}${at}`) !== null) at += 1;
      const json = JSON.stringify({ doc, name, pass, localOnly, synced, record });
      storage.setItem(`${ASIDE_PREFIX}${at}`, json);
      return storage.getItem(`${ASIDE_PREFIX}${at}`) === json;
    } catch {
      return false;
    }
  }

  function tell(what = {}) {
    for (const fn of listeners) fn({ doc: state.doc, ...what });
  }

  function change(what) {
    if (!catchUp()) return false;
    state = { ...state, ...what };
    write();
    tell();
    return true;
  }

  const api = {
    get doc() { return state.doc; },
    get name() { return state.name; },
    get gen() { return state.gen; },
    get pass() { return state.pass; },
    get fresh() { return state.fresh; },
    get record() { return state.record; },
    get localOnly() { return state.localOnly; },
    // Has the student put the recovery key somewhere? Until then, a lost phone or a
    // cleared browser would still take their progress with it, though it is online.
    get keyKept() { return Boolean(state.doc.keys[state.record?.key]); },
    // False when this browser isn't storing anything.
    get kept() { return kept; },
    // True when only a newer version of this page can go on.
    get outdated() { return ahead; },
    // Does this device hold anything the server hasn't confirmed?
    get dirty() { return !(isEmpty(state.doc) && state.synced === null) && fingerprint(state.doc) !== state.synced; },
    get syncedAt() { return state.syncedAt; },
    // The time, corrected if this device's clock is wrong. (A clock that is behind
    // the moment of the last save has been set right since.)
    now() { return clock() + (Math.abs(state.skew) > SKEW_MIN && clock() >= state.syncedAt ? state.skew : 0); },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    // Change the document: fn(doc, now) → new doc.
    update(fn) {
      if (!catchUp()) return state.doc;
      const next = fn(state.doc, api.now());
      if (next !== state.doc) {
        state = { ...state, doc: next };
        write();
        tell();
      }
      return state.doc;
    },

    setName(name) {
      return change({ name: String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) });
    },

    // The server's copy after a save, with whatever other devices contributed.
    // `gen` is what it was when the request went out: an answer meant for the
    // student before is dropped.
    confirm(serverDoc, { pass, record = null, skew = state.skew, gen = state.gen } = {}) {
      if (!catchUp() || gen !== state.gen) return false;
      return change({
        doc: serverDoc ? merge(state.doc, serverDoc) : state.doc,
        record,
        skew,
        synced: serverDoc && fingerprint(serverDoc),
        syncedAt: clock(),
        ...(pass && { pass, fresh: false, localOnly: false }),
      });
    },

    // The server's copy is gone or no longer this device's. What's here stays.
    disconnect({ localOnly = false } = {}) {
      return change({ pass: null, fresh: true, record: null, synced: null, syncedAt: 0, localOnly });
    },

    // The record's recovery key, by its name.
    hasKey(name) { return change({ record: { ...state.record, key: name } }); },

    // Another tab wrote, or this page came back from the back/forward cache.
    refresh() {
      const before = serialize(state);
      if (!catchUp()) return;
      if (disk ? serialize(state) !== serialize(disk) : !isEmpty(state.doc)) write();
      if (serialize(state) !== before) tell();
    },

    // This device now belongs to someone else, or to no one yet.
    handOver({ doc = emptyDoc(TERM.id), name = '', pass = null, localOnly = false } = {}) {
      ahead = false;
      state = { ...blank(Math.max(clock(), state.gen + 1)), skew: state.skew, fresh: true, doc, name, pass, localOnly };
      write();
      tell({ switched: true });
    },

    // Take everything of this student's off this device, whatever part of the site
    // or earlier semester it is from. What others have set aside stays, but not what is
    // left of them from an earlier semester: no page can show it any more.
    forgetAll() {
      try {
        const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
        for (const key of keys) if (key?.startsWith(OURS) && key !== DOC_KEY && !key.startsWith(ASIDE_PREFIX)) storage.removeItem(key);
      } catch { /* blocked: then there is nothing */ }
      api.handOver();
    },

    // Before a hand-over, on a device that is shared: what is here, with the
    // pass to its record, so that its owner can pick up where they were.
    // → false if it couldn't be kept.
    setAside() { return catchUp() && putAside(state); },
    // → [{ id, at, doc, name, pass, localOnly, saved, onlyHere }], the latest first.
    // (`saved`: the server had all of it. `onlyHere`: its owner had no other device
    // connected and no recovery key put somewhere.)
    asides() {
      const out = [];
      try {
        for (let i = 0; i < storage.length; i += 1) {
          const id = storage.key(i);
          if (!id?.startsWith(ASIDE_PREFIX)) continue;
          try {
            const raw = JSON.parse(storage.getItem(id));
            const doc = parseDoc(raw.doc, TERM.id);
            out.push({
              id, at: Number(id.slice(ASIDE_PREFIX.length)), doc, name: text(raw.name) ?? '', pass: text(raw.pass),
              localOnly: raw.localOnly === true, saved: raw.synced === fingerprint(doc),
              onlyHere: !doc.keys[raw.record?.key] && !(raw.record?.devices > 1),
            });
          } catch { /* not one of ours */ }
        }
      } catch { /* blocked */ }
      return out.sort((a, b) => b.at - a.at);
    },
    dropAside(id) {
      try {
        if (id.startsWith(ASIDE_PREFIX)) storage.removeItem(id);
      } catch { /* blocked */ }
    },
  };
  return api;
}
