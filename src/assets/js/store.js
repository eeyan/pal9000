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
const LEFT_MAX = 20;

function hash(s) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < s.length; i += 1) {
    a = Math.imul(a ^ s.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ s.charCodeAt(i), 1597334677);
  }
  return `${s.length}.${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

// A short fingerprint of a document, to tell whether two copies are the same.
export const fingerprint = (doc) => hash(JSON.stringify(merge(doc, emptyDoc(doc.term))));

const text = (x) => (typeof x === 'string' ? x : null);
const newGen = () => 1 + Math.floor(Math.random() * (Number.MAX_SAFE_INTEGER - 1));

// Always the same text for the same state, so that two tabs never take turns
// "correcting" each other's.
const serialize = ({ gen, left, doc, name, pass, fresh, record, localOnly, synced, syncedAt, skew }) => JSON.stringify({
  gen, left, doc, name, pass, fresh, record, localOnly, synced, syncedAt, skew,
});

export function createStore({ storage, clock = Date.now }) {
  const listeners = new Set();
  let kept = true;
  let blind = false; // storage couldn't even be read
  let stored = false; // there has been something in it
  let adrift = false; // what is stored is someone else's, and there's no room to set anything aside
  let ahead = false; // what is stored was written by a newer version of the site, in another tab
  let turn = 0; // goes up when this page learns that the device has changed hands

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
      const doc = parseDoc(r.doc, TERM.id);
      stored ||= !isEmpty(doc);
      return {
        gen: Number(r.gen) || 0,
        left: Array.isArray(r.left) ? r.left.filter(text) : [],
        doc,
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
      stored ||= kept;
    } catch {
      kept = false;
    }
  }

  // gen        whose this is: a random number for each student who starts here, and theirs
  //            again when they are back after someone else's turn. Tabs that have it in common
  //            share what is stored. (When a tab finds that cleared, it writes with a new one)
  // left       the marks of those who took their progress off this device, so that no page
  //            that is still open brings it back
  // pass       `<record id>.<token>`: opens the server's copy; also in a cookie
  // fresh      this device has changed hands and the cookie may still be the last
  //            student's: the server must not go by it
  // record     about the server's copy: { devices, key }, how many use it and what its
  //            recovery key is called, if it has one
  // localOnly  the student has chosen to keep everything on this device
  // synced     fingerprint of what the server last confirmed, and when
  const blank = (gen = newGen()) => ({
    gen, left: [], doc: emptyDoc(TERM.id), name: '', pass: null, fresh: false, record: null, localOnly: false, synced: null, syncedAt: 0, skew: 0,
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

  function takeOver(theirs) {
    [state, kept, adrift] = [theirs, true, false];
    turn += 1;
    tell({ switched: true });
  }

  // Nobody has begun yet.
  const isBlank = (x) => isEmpty(x.doc) && !x.pass && !x.name && !x.fresh && !x.localOnly;
  // Two tabs have the same student's progress if both have one of these in common. They say
  // nothing about who that is.
  const markOf = (pass) => (pass ? [hash(pass.split('.')[0])] : []);
  const marks = ({ gen, pass }) => [`${gen}`, ...markOf(pass)];
  const sameStudents = (x, y) => marks(x).some((m) => marks(y).includes(m));

  // Did the students who left this device take this along? What had been stored under the same
  // number, yes. If only the record is the same, what the server had confirmed.
  const wentAlong = ({ gen, pass, doc, synced }, left, wasStored) => (left.includes(`${gen}`) && wasStored)
    || (markOf(pass).some((m) => left.includes(m)) && synced === fingerprint(doc));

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
    adrift = false;
    if (isBlank(mine)) {
      if (disk && disk.gen !== mine.gen) turn += 1;
      // (Cleared since this page has looked at the server? Then that says nothing any more.)
      state = disk ?? { ...mine, syncedAt: 0 };
      return true;
    }
    if (!disk || isBlank(disk)) {
      // Nobody has begun, or it was cleared under us (and somebody has looked in since). The
      // next write settles that, with a new number: another tab may have had something that
      // this one hasn't.
      if (disk?.gen !== mine.gen && !blind && stored) [state, stored] = [{ ...mine, gen: newGen() }, false];
      return true;
    }
    if (!sameStudents(mine, disk)) {
      // Whoever is stored has the device. This tab's work is not dropped, though: what nobody
      // else took is set aside first, unless its student has taken it off this device
      // themselves. If there's no room, this tab holds on to it.
      const known = isEmpty(mine.doc) || wentAlong(mine, disk.left, wasKept) || [disk, ...api.asides()].some((x) => contains(x.doc, mine.doc));
      adrift = !known && !putAside(mine, { unasked: true });
      if (adrift) {
        kept = false;
        return true;
      }
      takeOver(disk);
      return false;
    }
    // Which knows better how things stand with the server? What is stored, unless
    // this tab has had news that it couldn't store.
    const base = wasKept || wasBlind || disk.syncedAt > mine.syncedAt ? disk : mine;
    state = { ...base, gen: disk.gen, left: disk.left, doc: merge(mine.doc, disk.doc) };
    return true;
  }

  // The same, before a change. An empty page may find only now that there is something here,
  // from another page, and perhaps somebody else's. That has to be on screen before anything
  // is added to it.
  function isUpToDate() {
    const before = turn;
    if (!catchUp()) return false;
    if (turn === before || isBlank(state)) return true;
    tell({ switched: true });
    return false;
  }

  // → false if it couldn't be kept.
  function putAside({ gen, doc, name, pass, localOnly, synced, record }, { unasked } = {}) {
    if (isEmpty(doc)) return true;
    try {
      let at = clock();
      while (storage.getItem(`${ASIDE_PREFIX}${at}`) !== null) at += 1;
      const json = JSON.stringify({ gen, doc, name, pass, localOnly, synced, record, unasked });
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
    if (!isUpToDate()) return false;
    state = { ...state, ...what };
    write();
    tell();
    return true;
  }

  function begin({ gen = newGen(), doc = emptyDoc(TERM.id), name = '', pass = null, localOnly = false } = {}, left = []) {
    ahead = false;
    turn += 1;
    state = { ...blank(gen), left, skew: state.skew, fresh: true, doc, name, pass, localOnly };
    write();
  }

  const api = {
    get doc() { return state.doc; },
    get name() { return state.name; },
    get gen() { return state.gen; },
    get turn() { return turn; },
    get pass() { return state.pass; },
    get fresh() { return state.fresh; },
    get record() { return state.record; },
    get localOnly() { return state.localOnly; },
    // Has the server been asked, and had nothing for this browser? (That is over once the
    // student connects it: the cookie that comes then is theirs.)
    get looked() { return !state.pass && state.syncedAt > 0; },
    forgetLook() { if (api.looked) change({ syncedAt: 0 }); },
    // Has the student put the recovery key somewhere? Until then, a lost phone or a
    // cleared browser would still take their progress with it, though it is online.
    get keyKept() { return Boolean(state.doc.keys[state.record?.key]); },
    // False when this browser isn't storing anything.
    get kept() { return kept; },
    // True when this browser has stopped letting the site at what it stored here.
    get shutOut() { return blind && stored; },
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
      if (!isUpToDate()) return state.doc;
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
    // `turn` is what it was when the request went out: an answer meant for the
    // student before is dropped.
    confirm(serverDoc, { pass, record = null, skew = state.skew, turn: asked = turn } = {}) {
      if (!catchUp() || asked !== turn) return false;
      return change({
        doc: serverDoc ? merge(state.doc, serverDoc) : state.doc,
        record,
        skew,
        synced: serverDoc && fingerprint(serverDoc),
        syncedAt: clock(),
        ...(pass && { pass, fresh: false, localOnly: false }),
      });
    },

    // What the cookie opens, though the server had said that there is nothing (`looked`). If
    // the one has all that the other has, it came with the answer to this page's own first
    // save. If not, or if there is nothing here, it may be somebody else's. (Or the browser has
    // crashed, and forgotten what this student did in the last minute.) Then it is set aside.
    meet({ doc, pass, record }) {
      if (!catchUp()) return;
      const isOurs = !isEmpty(state.doc) && (contains(state.doc, doc) || contains(doc, state.doc));
      const isKnown = isOurs || api.asides().some((a) => contains(a.doc, doc));
      if (!isKnown) putAside({ doc, pass, record, name: '', synced: fingerprint(doc) }, { unasked: true });
      change(isOurs ? { pass } : { fresh: true });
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
    handOver(next) {
      begin(next, state.left);
      tell({ switched: true });
    },

    // Take everything of this student's off this device, whatever part of the site
    // or earlier semester it is from. What others have set aside stays, but not what is
    // left of them from an earlier semester: no page can show it any more. (Is the device
    // someone else's by now, and this page only holds on to its own? Then that is all.)
    forgetAll() {
      if (!catchUp() && !ahead) return;
      if (adrift) { takeOver(disk); return; }
      // The entry is written over, not removed and then written: another tab that looked in
      // between would take it for cleared, and bring everything back.
      begin({}, [...state.left, ...marks(state)].slice(-LEFT_MAX));
      const isFull = !kept;
      try {
        const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
        for (const key of keys) if (key?.startsWith(OURS) && !key.startsWith(ASIDE_PREFIX) && (isFull || key !== DOC_KEY)) storage.removeItem(key);
      } catch { /* blocked: then there is nothing (or see `shutOut`) */ }
      if (isFull) write();
      tell({ switched: true });
    },

    // Before a hand-over, on a device that is shared: what is here, with the
    // pass to its record, so that its owner can pick up where they were.
    // → false if it couldn't be kept.
    setAside() { return catchUp() && putAside(state); },
    // → [{ id, at, gen, doc, name, pass, localOnly, saved, onlyHere, unasked }], the latest
    // first. (`saved`: the server had all of it. `onlyHere`: its owner had no other device
    // connected and no recovery key put somewhere. `unasked`: nobody chose to set it aside.)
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
              id, at: Number(id.slice(ASIDE_PREFIX.length)), gen: Number(raw.gen) || undefined, doc, name: text(raw.name) ?? '', pass: text(raw.pass),
              localOnly: raw.localOnly === true, saved: raw.synced === fingerprint(doc),
              onlyHere: !doc.keys[raw.record?.key] && !(raw.record?.devices > 1), unasked: raw.unasked === true,
            });
          } catch { /* not one of ours */ }
        }
      } catch { /* blocked */ }
      return out.sort((a, b) => b.at - a.at);
    },
    // Something was set aside without anyone asking for it, and nobody has looked at it yet.
    get unasked() { return api.asides().some((a) => a.unasked); },
    sawAsides() {
      const news = api.asides().filter((a) => a.unasked);
      if (!news.length) return;
      try {
        for (const { id } of news) storage.setItem(id, JSON.stringify({ ...JSON.parse(storage.getItem(id)), unasked: false }));
      } catch { return; } // they are told again
      tell();
    },
    dropAside(id) {
      try {
        if (id.startsWith(ASIDE_PREFIX)) storage.removeItem(id);
      } catch { /* blocked */ }
    },
  };
  return api;
}
