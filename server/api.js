// The PAL 9000 API: one function, Request in, Response out.
//
// Its one job is that a student's progress survives anything that happens to a
// device. Everything a device sends is merged into the record on the server
// (doc.js: that never drops anything) and written with a compare-and-swap, so two
// devices saving at once can't overwrite each other.
//
// It never learns whose progress it keeps. There are no names, emails or
// passwords; a record belongs to whoever can open it. A browser holds a pass
// that does, given with the first save. Another device gets in with a pairing
// code shown on the first, and after a total loss there is a recovery key. The
// record is sealed so that only those can open it (crypto.js).
//
//   acct/<id>   { sessions, key, docs, was }  a record; `docs` is sealed
//               { movedTo, k }                combined with another record
//               { gone }                      erased
//   key/<tag>   a recovery key: which record, and the record's key, wrapped
//   pair/<tag>  a pairing code, for 15 minutes: the same, all of it sealed
//   snap/       sealed copies of a record: one per active day
//
// Of when something was done with a record, only the day is noted.
//
// Storage and the clock are handed in, so the same code runs on the host, in
// the dev server and in the tests. With `withRecords: false` no progress is taken
// in or given out. More in docs/ARCHITECTURE.md.

import { contains, emptyDoc, isEmpty, keepKey, merge, parseDoc, same } from '../src/assets/js/doc.js';
import { TERM } from '../src/assets/js/term.js';
import { foldTyped, fromCode, fromToken, nameOf, newKey, open, randomCode, randomId, sameSecret, seal } from './crypto.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PASS_DAYS = 400; // how long a browser keeps the cookie, at the longest
const BODY_MAX = 512 * 1024;
const DOC_MAX = 1024 * 1024; // several times what a student can fill in a semester
const SESSIONS_MAX = 24;
const PAIR_MS = 15 * 60_000;
const PAIR_LENGTH = 8;
const KEY_LENGTH = 20;
const COPY_DAYS = 30;
const GUESS_COST = 200_000; // rounds of hashing per typed code

// The day a moment falls on where the class is, as 'YYYY-MM-DD' (which is how
// Swedes write a date), and as a number to compare.
export const dayOf = (now) => new Intl.DateTimeFormat('sv', { timeZone: TERM.zone }).format(now);
export const startOf = (now) => Date.parse(dayOf(now));

export class HttpError extends Error {
  constructor(status, error, extra = {}) {
    super(error);
    Object.assign(this, { status, body: { error, ...extra } });
  }
}

// The record was combined with another one while this request was under way.
class Moved extends Error {}

export function createApi({
  store, term, withRecords = true, forgetAfter = null, adminToken = null, routes = {}, clock = Date.now, insecureCookie = false, guessCost = GUESS_COST,
  log = () => {}, pause = (ms) => new Promise((r) => { setTimeout(r, ms); }),
}) {
  const cookieName = insecureCookie ? 'pal' : '__Host-pal';

  // ---------- storage with compare-and-swap ----------

  // Read, change, write; if someone else wrote in between, start over from what
  // they wrote. `change` gets the current value (null if none) and returns the
  // next one, or undefined to leave it alone. → the value now stored.
  async function swap(key, change) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const found = await store.get(key);
      const next = await change(found?.value ?? null);
      if (next === undefined) return found?.value ?? null;
      if (await store.set(key, next, found ? { ifMatch: found.etag } : { ifNew: true })) return next;
      await pause(Math.random() * 25 * 2 ** attempt);
    }
    throw new HttpError(503, 'busy');
  }

  const read = async (key) => (await store.get(key))?.value ?? null;

  // A brake on abuse. It is counted in this process and nowhere else: nothing
  // about who asked is stored, and a whole class behind one campus address
  // never queues up to write the same counter.
  const counts = new Map();
  function limit(kind, ip, max, now) {
    const hour = Math.floor(now / HOUR);
    const key = `${kind} ${ip}`;
    const was = counts.get(key);
    const n = was?.hour === hour ? was.n + 1 : 1;
    if (counts.size > 10_000) counts.clear();
    counts.set(key, { hour, n });
    if (n > max) throw new HttpError(429, 'too-many', { retryAfter: Math.ceil(((hour + 1) * HOUR - now) / 1000) });
  }

  // ---------- records ----------

  const at = (id) => `acct/${id}`;
  const docLabel = (id) => `${id}/${term}`;

  // From a record and the key that opens it, through any it was combined into.
  // (Never a circle: progress only moves into a record that hasn't itself moved.)
  async function follow(row, k) {
    for (let hops = 0; row?.movedTo && hops < 50; hops += 1) {
      k = await open(k, row.k, `${row.id} moved`);
      row = await read(at(row.movedTo));
    }
    return row && !row.movedTo ? { acct: row, k } : null;
  }

  async function docOf(acct, k) {
    const sealed = acct.docs?.[term];
    return sealed ? parseDoc(await open(k, sealed, docLabel(acct.id)), term) : null;
  }

  // Merge a document into a record.
  async function addDoc({ acct: { id }, k }, incoming, now, alsoChange = (a) => a) {
    let doc = null;
    const acct = await swap(at(id), async (row) => {
      if (!row || row.gone || row.movedTo) throw new Moved();
      const had = await docOf(row, k);
      doc = had && incoming ? merge(had, incoming) : (incoming ?? had);
      const next = await alsoChange(row);
      if (doc && (!had || !same(had, doc))) {
        if (JSON.stringify(doc).length > DOC_MAX) throw new HttpError(413, 'too-large');
        if (had) await keepCopy(row, now);
        return { ...next, docs: { ...next.docs, [term]: await seal(k, doc, docLabel(id)) } };
      }
      return next === row ? undefined : next;
    });
    return { acct, k, doc };
  }

  // What the record held before the day's first change. Merging never takes anything away,
  // but a student can: a note, a star. And so could a mistake in a new version of the site.
  const kept = new Set(); // copies known to be there, so that the day's other saves don't try again
  async function keepCopy(row, now) {
    const key = `snap/${row.id}/${term}/${dayOf(now)}`;
    if (kept.has(key)) return;
    try {
      await store.set(key, row.docs[term], { ifNew: true });
      if (kept.size > 10_000) kept.clear();
      kept.add(key);
    } catch (err) {
      log('keeping a copy failed', err?.message); // worth knowing, not worth failing a save over
    }
  }

  // Combine record `from` into `to`. Its progress is copied over first, and it
  // becomes a pointer only if nothing was saved to it in the meantime; if
  // something was, that is copied over too. Its other devices follow the
  // pointer, and so does its recovery key.
  async function combine(from, to, now) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const found = await store.get(at(from.acct.id));
      const row = found?.value;
      if (!row || row.gone) return;
      if (row.movedTo) {
        // Combined by someone else just now. Into the same one: done. Into
        // another: start over from there, or its progress would be left behind.
        if ((await follow(row, from.k))?.acct.id === to.acct.id) return;
        throw new Moved();
      }
      await addDoc(to, await docOf(row, from.k), now, (x) => ({ ...x, was: [...new Set([...(x.was ?? []), row.id, ...(row.was ?? [])])] }));
      const pointer = {
        v: 1, id: row.id, created: row.created, sessions: row.sessions, key: row.key, movedTo: to.acct.id, k: await seal(from.k, to.k, `${row.id} moved`),
      };
      if (await store.set(at(row.id), pointer, { ifMatch: found.etag })) return;
    }
    throw new HttpError(503, 'busy');
  }

  // ---------- sessions ----------

  // A device's pass is `<record id>.<token>`, and it is kept in two places,
  // because browsers clear each of them at times when they leave the other. The
  // cookie is set by the server and hidden from scripts, so it outlives Safari's
  // clean-ups of script storage and is copied into an app put on the home
  // screen. The page keeps the same pass next to its progress and sends it along.
  // Then the cookie doesn't count. Nor after a device has changed hands, which the
  // page says too (`fresh`): it may still be the last student's.
  const cookieOf = (req) => new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`).exec(req.headers.get('cookie') ?? '')?.[1];
  const parsePass = (pass) => {
    const m = typeof pass === 'string' && /^([\w-]{16,40})\.([\w-]{20,80})$/.exec(pass);
    return m ? { id: m[1], token: m[2] } : null;
  };

  function cookieFor(pass, maxAge = PASS_DAYS * 86_400) {
    return `${cookieName}=${pass}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${insecureCookie ? '' : '; Secure'}`;
  }

  // This device, and those used last.
  function withSession(sessions, tag, session) {
    const others = Object.entries(sessions).filter(([other]) => other !== tag).sort(([, a], [, b]) => b.seen - a.seen);
    return Object.fromEntries([...others.slice(0, SESSIONS_MAX - 1), [tag, session]]);
  }

  async function newSession(id, k, now) {
    const token = randomId(32);
    const mine = await fromToken(token);
    return { token, tag: mine.tag, session: { k: await seal(mine.key, k, id), seen: startOf(now) } };
  }

  // → { acct, k, tag, token } for a device that is let in; { gone: true } if its
  // record was erased; { out: true } if another device disconnected this one; or
  // null, for a stranger. (`unseen`: only the cookie says so.)
  async function whoIs(req, body) {
    const own = parsePass(body.pass);
    const pass = own ?? (body.fresh === true ? null : parsePass(cookieOf(req)));
    const who = pass && await admit(pass);
    return who && { ...who, unseen: !own };
  }

  // The cookie finds a record, for a page that has nothing. It decides nothing: on a
  // shared device it can be somebody else's. So the page has to get the record first, and
  // show it (sync), before anything is combined, deleted or opened to others.
  async function asShown(req, body) {
    const who = await whoIs(req, body);
    if (who?.acct && who.unseen) throw new HttpError(409, 'look-first');
    return who;
  }

  // A device whose record was combined into another arrives with its old pass:
  // its session moves to the new record here, before anything else happens, so
  // whatever pass it is given next is a valid one.
  async function admit({ id, token }) {
    const row = await read(at(id));
    if (!row) return null;
    if (row.gone) return { gone: true };
    const mine = await fromToken(token);
    const session = row.sessions[mine.tag];
    if (!session) return { out: true };
    const k = await open(mine.key, session.k, row.id);
    if (!row.movedTo) return { acct: row, k, tag: mine.tag, token };

    const home = await follow(row, k);
    if (!home) return null;
    if (home.acct.gone) return { gone: true };
    const moved = { k: await seal(mine.key, home.k, home.acct.id), seen: session.seen };
    const acct = await swap(at(home.acct.id), (x) => {
      if (!x || x.gone || x.movedTo) throw new Moved();
      return x.sessions[mine.tag] ? undefined : { ...x, sessions: withSession(x.sessions, mine.tag, moved) };
    });
    return { acct, k: home.k, tag: mine.tag, token };
  }

  function turnAway(who) {
    if (who?.gone) throw new HttpError(410, 'erased');
    if (who?.out) throw new HttpError(401, 'disconnected');
  }

  async function mustBeIn({ req, body }) {
    const who = await asShown(req, body);
    turnAway(who);
    if (!who) throw new HttpError(401, 'no-record');
    return who;
  }

  async function createRecord(doc, now) {
    const id = randomId(16);
    const k = newKey();
    const { token, tag, session } = await newSession(id, k, now);
    const acct = {
      v: 1, id, created: startOf(now), key: null, sessions: { [tag]: session }, docs: { [term]: await seal(k, doc, docLabel(id)) },
    };
    await swap(at(id), (row) => (row ? undefined : acct));
    return { acct, k, doc, token };
  }

  // The cookie goes along if this browser hasn't got it, and once a day (`seen`: the day of
  // the last visit), so that its 400 days run from the last one. Not every time: an answer
  // can be so late that the device is in other hands by then, and it would bring back the
  // cookie of the student before.
  function reply({ acct, doc, token }, { req, now, seen }) {
    const record = { devices: Object.values(acct.sessions).filter((s) => now - s.seen < 45 * DAY).length, key: acct.key ? nameOf(acct.key.tag) : null };
    const pass = `${acct.id}.${token}`;
    const has = cookieOf(req) === pass && seen === startOf(now);
    return json(200, { ok: true, doc, record, pass, now }, has ? null : cookieFor(pass));
  }

  function incomingDoc(body) {
    if (body.doc === null || body.doc === undefined) return null;
    if (body.doc?.term && body.doc.term !== term) throw new HttpError(409, 'other-term', { term });
    try {
      const doc = parseDoc(body.doc, term);
      return isEmpty(doc) ? null : doc;
    } catch {
      throw new HttpError(400, 'bad-document');
    }
  }

  // ---------- routes ----------

  // `looked`: a page has something to save, and there was nothing for it when it looked before.
  // So the cookie has come since. Either with the answer to its own first save, which it
  // didn't live to see: then it still has all that is in the record. (Or the record has all
  // that it still has, if the browser crashed and forgot the last minute.) Or the cookie
  // came to a page of somebody else's that is still open.
  async function isItsOwn({ acct, k }, incoming) {
    const doc = acct && await docOf(acct, k);
    return Boolean(doc && incoming) && (contains(incoming, doc) || contains(doc, incoming));
  }

  // Save, and get back the merged result. This is also how a device with nothing
  // on it asks whether it has a record.
  async function sync({ req, body, ip, now }) {
    const incoming = incomingDoc(body);
    const found = await whoIs(req, body);
    const who = found?.unseen && body.looked === true && !(await isItsOwn(found, incoming)) ? null : found;
    turnAway(who);
    if (!who) {
      // Someone looking around has nothing to save and gets no cookie, and the
      // last student's is taken off a device that has changed hands.
      if (!incoming) return json(200, { ok: true, doc: null, record: null, now }, body.fresh === true && cookieOf(req) ? cookieFor('', 0) : null);
      limit('new', ip, 600, now);
      return reply(await createRecord(incoming, now), { req, now });
    }
    const { seen } = who.acct.sessions[who.tag] ?? {};
    const { acct, doc } = await addDoc(who, incoming, now, (row) => {
      const s = row.sessions[who.tag];
      return !s || s.seen === startOf(now) ? row : { ...row, sessions: { ...row.sessions, [who.tag]: { ...s, seen: startOf(now) } } };
    });
    return reply({ acct, doc, token: who.token }, { req, now, seen });
  }

  // A short code for connecting another device in the next few minutes.
  async function pair({ req, body, ip, now }) {
    const who = await mustBeIn({ req, body });
    limit('pair', ip, 300, now);
    const code = randomCode(PAIR_LENGTH);
    const until = now + PAIR_MS;
    const by = await fromCode('pair', code, guessCost);
    await store.set(`pair/${by.tag}`, { box: await seal(by.key, { acct: who.acct.id, k: who.k }, by.tag), until });
    return json(200, { ok: true, code, until });
  }

  // The recovery key: always the same one, unless it is replaced. The record
  // keeps it sealed, so any connected device can show it again. It comes with its name:
  // by that the document remembers whether the student has kept this one (doc.js).
  async function recoveryKey({ req, body, ip, now }) {
    const who = await mustBeIn({ req, body });
    const { id, key: old } = who.acct;
    const show = async (acct) => json(200, { ok: true, key: await open(who.k, acct.key.box, `${id} key`), name: nameOf(acct.key.tag) });
    if (old && body.replace !== true) return show(who.acct);
    limit('key', ip, 300, now);
    const code = randomCode(KEY_LENGTH);
    const by = await fromCode('key', code, guessCost);
    // The key must work before anything says that it exists.
    await store.set(`key/${by.tag}`, { acct: id, k: await seal(by.key, who.k, by.tag), made: startOf(now) });
    const mine = { tag: by.tag, box: await seal(who.k, code, `${id} key`) };
    const acct = await swap(at(id), (row) => {
      if (!row || row.gone || row.movedTo) throw new Moved();
      return row.key && row.key.tag !== old?.tag ? undefined : { ...row, key: mine }; // another device was faster
    });
    if (acct.key.tag !== by.tag) await store.delete(`key/${by.tag}`);
    else if (old) for (const tag of await keysOf({ ...acct, key: old })) await store.delete(`key/${tag}`);
    return show(acct);
  }

  // A record's own recovery key and those of the records combined into it.
  async function keysOf(acct) {
    const all = [acct, ...await Promise.all((acct.was ?? []).map((id) => read(at(id))))];
    return all.map((row) => row?.key?.tag).filter(Boolean);
  }

  // Connect this device with a pairing code or a recovery key. What is already on
  // it comes along. (If it isn't the same student's, the page has set it aside before.)
  async function join({ req, body, ip, now }) {
    limit('join', ip, 300, now);
    const code = typeof body.code === 'string' ? foldTyped(body.code) : '';
    const kind = { [PAIR_LENGTH]: 'pair', [KEY_LENGTH]: 'key' }[code.length];
    const by = kind && await fromCode(kind, code, guessCost);
    const row = by && await read(`${kind}/${by.tag}`);
    const found = row && !(row.until <= now) && (row.box ? await open(by.key, row.box, by.tag) : { acct: row.acct, k: await open(by.key, row.k, by.tag) });
    const target = found ? await follow(await read(at(found.acct)), found.k) : null;
    if (!target || target.acct.gone) throw new HttpError(400, 'wrong-code');

    const incoming = incomingDoc(body);
    // Someone who has the recovery key at hand has kept it.
    const held = kind === 'key' ? keepKey(emptyDoc(term), nameOf(by.tag)) : null;
    const and = (doc) => (doc && held ? merge(doc, held) : doc ?? held);
    const who = await asShown(req, body);
    const here = who?.acct ? who : null;
    let out;
    if (here?.acct.id === target.acct.id) {
      out = { ...(await addDoc(target, and(incoming), now)), token: here.token };
    } else {
      if (here) await combine(here, target, now);
      const { token, tag, session } = await newSession(target.acct.id, target.k, now);
      out = { ...(await addDoc(target, and(incoming), now, (x) => ({ ...x, sessions: withSession(x.sessions, tag, session) }))), token };
    }
    if (kind === 'pair') await store.delete(`pair/${by.tag}`);
    return reply(out, { req, now });
  }

  // Disconnect this device, or every other one.
  async function leave({ req, body, now }) {
    const others = body.others === true;
    const who = await asShown(req, body);
    if (who?.acct) {
      const staying = (sessions) => Object.fromEntries(Object.entries(sessions).filter(([tag]) => (tag === who.tag) === others));
      const acct = await swap(at(who.acct.id), (row) => {
        if (!row || row.gone || row.movedTo) throw new Moved();
        return { ...row, sessions: staying(row.sessions) };
      });
      // A record that was combined into this one still lets its old devices in.
      for (const id of acct.was ?? []) {
        await swap(at(id), (row) => (row?.movedTo ? { ...row, sessions: staying(row.sessions) } : undefined));
      }
      if (others) return reply({ acct, doc: await docOf(acct, who.k), token: who.token }, { req, now });
    }
    return json(200, { ok: true }, cookieFor('', 0));
  }

  // The copies kept of this record: their names, or the contents of one.
  async function copies({ req, body }) {
    const { acct, k } = await mustBeIn({ req, body });
    const folder = `snap/${acct.id}/${term}/`;
    if (body.copy === undefined) {
      return json(200, { ok: true, copies: (await store.list(folder)).map((key) => key.slice(folder.length)).sort().reverse() });
    }
    const sealed = typeof body.copy === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.copy) ? await read(folder + body.copy) : null;
    if (!sealed) throw new HttpError(404, 'no-copy');
    return json(200, { ok: true, doc: parseDoc(await open(k, sealed, docLabel(acct.id)), term) });
  }

  // Everything in the record is deleted. What stays is an empty marker, for as
  // long as another device of the student's may still have a pass: it would
  // upload everything again. (Nor can an older copy that is put back.)
  async function erase({ req, body, now }) {
    if (body.confirm !== true) throw new HttpError(400, 'confirm');
    const who = await mustBeIn({ req, body });
    const was = await markGone(who.acct.id, now);
    for (const id of was?.was ?? []) await markGone(id, now);
    return json(200, { ok: true }, cookieFor('', 0));
  }

  // (If this is cut off halfway, tidy finishes the job.)
  async function markGone(id, now) {
    let was = null;
    await swap(at(id), (row) => { was = row; return row?.gone ? undefined : { v: 1, id, gone: startOf(now) }; });
    if (was?.key) await store.delete(`key/${was.key.tag}`);
    for (const key of await store.list(`snap/${id}/`)) await store.delete(key);
    return was;
  }

  async function health() {
    try {
      await store.get('acct/health-check');
      return json(200, { ok: true, term });
    } catch (err) {
      log('storage check failed', err?.message);
      return json(503, { ok: false, term });
    }
  }

  // ---------- housekeeping, once a day ----------

  // Forget used-up codes, old copies, what an interrupted erase left behind and
  // progress from earlier semesters; and after the date promised on the privacy
  // page, everything. Should it be cut off, the next night goes on: so what was
  // promised comes first, and whatever can go without being read goes without.
  async function tidy({ now = clock() } = {}) {
    const removed = { codes: 0, copies: 0, records: 0, messages: 0 };
    const drop = async (key, what) => { await store.delete(key); removed[what] += 1; };
    if (isOver(now)) {
      const all = { pair: 'codes', key: 'codes', snap: 'copies', acct: 'records', feedback: 'messages', stats: 'messages' };
      for (const [kind, what] of Object.entries(all)) await each(await store.list(`${kind}/`), (key) => drop(key, what));
      return removed;
    }
    await each(await store.list('pair/'), async (key) => { if (!((await read(key))?.until > now)) await drop(key, 'codes'); });
    const copies = [];
    await each(await store.list('snap/'), async (key) => {
      const [, id, ofTerm, name] = key.split('/');
      if (ofTerm !== term || now - Date.parse(name) > COPY_DAYS * DAY) await drop(key, 'copies');
      else copies.push([key, id]);
    });

    const records = new Map();
    await each(await store.list('acct/'), async (key) => { records.set(key.slice(5), await read(key)); });
    // A list may be a minute out of date. So nothing is given up because a record
    // isn't in it: the record itself is asked first.
    const recordOf = async (id) => {
      if (!records.has(id)) records.set(id, await read(at(id)));
      return records.get(id);
    };

    await each(records.keys(), async (id) => {
      const row = records.get(id);
      if (!row) return;
      if (row.movedTo) {
        const to = await recordOf(row.movedTo);
        if (!to || to.gone) {
          await markGone(id, to?.gone ?? now);
          records.set(id, { gone: startOf(now) });
          return;
        }
      }
      const seen = Math.max(row.created ?? 0, ...Object.values(row.sessions ?? {}).map((s) => s.seen));
      const stale = row.gone ? now - row.gone > PASS_DAYS * DAY : !row.docs?.[term] && !row.movedTo && now - seen > COPY_DAYS * DAY;
      if (stale) {
        await drop(at(id), 'records');
        records.set(id, null);
      } else if (row.docs && Object.keys(row.docs).some((t) => t !== term)) {
        await swap(at(id), (x) => (x?.docs ? { ...x, docs: x.docs[term] ? { [term]: x.docs[term] } : {} } : undefined));
      }
    });
    const living = async (id) => { const row = await recordOf(id); return row && !row.gone ? row : null; };

    await each(copies, async ([key, id]) => { if (!(await living(id))) await drop(key, 'copies'); });
    // (A new key is stored before its record says so. `made` is a day, so up to 29 hours ago.)
    await each(await store.list('key/'), async (key) => {
      const row = await read(key);
      if (row && !(now - row.made < 2 * DAY) && (await living(row.acct))?.key?.tag !== key.slice(4)) await drop(key, 'codes');
    });
    return removed;
  }

  const isOver = (now) => forgetAfter !== null && now > forgetAfter;

  // ---------- dispatch ----------

  const table = {
    'POST sync': sync,
    'POST pair': pair,
    'POST key': recoveryKey,
    'POST join': join,
    'POST leave': leave,
    'POST copies': copies,
    'POST erase': erase,
  };
  const more = Object.fromEntries(Object.entries(routes).map(([name, fn]) => [name, (input) => fn({ ...input, store, swap, read, limit, term, log })]));

  async function handle(req, { ip = 'unknown' } = {}) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/api\//, '').replace(/\/$/, '');
    const name = `${req.method} ${path}`;
    try {
      if (name === 'GET health') return await health();
      const route = (withRecords && table[name]) || more[name];
      if (!route) throw new HttpError(404, 'not-found');
      const now = clock();
      if (path.startsWith('admin/')) await adminOnly(req, ip, now);
      else sameOriginOnly(req, url);
      if (table[name] && isOver(now)) throw new HttpError(410, 'term-over');
      const input = { req, url, ip, now, body: await readBody(req) };
      for (let attempt = 1; ; attempt += 1) {
        try {
          return await route(input);
        } catch (err) {
          if (!(err instanceof Moved)) throw err;
          if (attempt === 4) throw new HttpError(503, 'busy');
        }
      }
    } catch (err) {
      if (err instanceof HttpError) {
        return json(err.status, err.body, null, err.body.retryAfter ? { 'Retry-After': String(err.body.retryAfter) } : {});
      }
      log('unexpected', path, err?.stack ?? err);
      return json(500, { error: 'failed' });
    }
  }

  async function adminOnly(req, ip, now) {
    if (!adminToken) throw new HttpError(503, 'not-configured');
    const sent = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1] ?? '';
    if (await sameSecret(sent, adminToken)) return;
    limit('admin', ip, 30, now);
    throw new HttpError(401, 'not-allowed');
  }

  return { handle, tidy };
}

// Run `fn` over a list, a dozen at a time.
export async function each(list, fn) {
  const queue = [...list];
  await Promise.all(Array.from({ length: 12 }, async () => { while (queue.length) await fn(queue.shift()); }));
}

// Only this site's own pages may change anything.
function sameOriginOnly(req, url) {
  const site = req.headers.get('sec-fetch-site');
  const origin = req.headers.get('origin');
  if (site ? site !== 'same-origin' : origin !== url.origin) throw new HttpError(403, 'cross-site');
}

async function readBody(req) {
  if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) throw new HttpError(415, 'json-only');
  const text = await req.text();
  if (text.length > BODY_MAX) throw new HttpError(413, 'too-large');
  try {
    const body = JSON.parse(text || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* falls through */ }
  throw new HttpError(400, 'bad-json');
}

export function json(status, body, cookie = null, headers = {}) {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  if (cookie) h.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers: h });
}
