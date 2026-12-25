// Two students' semesters, in fast forward. The real store and sync talk to the real
// API, over a network that is as bad as a campus one.
//
// What they do: answer a week that is too long to finish, a few questions at a time
// on whatever device is at hand; finish shorter weeks and take them again; write
// notes, also typing on in a field that was left open while the note was replaced
// elsewhere; miss questions, clear the review list and bring it back; keep a copy
// as a file and add it again, or an earlier copy from the server. Jordan has a phone,
// and a tablet that is connected only later, when both have work of their own. Sam
// has a phone. They share a laptop, taking turns, leave each other's pages open on it,
// and remove what the other one set aside there. They take their progress off a device
// and connect it again, or disconnect all their other devices. They look at their recovery
// key, replace it, and write it down, or don't. When a page asks whether something is theirs,
// they look, and say so. If their own device has forgotten everything, they connect it again,
// or notice nothing and go on.
//
// What happens to them: tabs open and close; connections drop, or get so slow that
// requests and their answers arrive late, in any order, or after the page has given
// up or is gone; the browser clears storage, the cookie or both, with pages open or not,
// and somebody starts in a new tab before those have noticed, on the laptop perhaps the
// other one; it crashes, and has forgotten the last minute of what it stored, on the first
// day perhaps that there was anything; storage refuses to store, or says yes and keeps
// nothing; clocks are wrong, each device's in its own way, and change; a page that finds the
// device in someone else's hands loads again; the server's nightly clean-up runs in between.
//
// CHAOS=20 npx vitest run tests/unit/sync-chaos.test.js runs twenty times as
// many, and SEED=n repeats one. A failure comes with the diary of that semester.
//
// Promised, and checked at the end on a brand-new phone with each student's recovery key:
//   1. Whatever a page ever showed as "Saved" is there. Every lamp counts, whether
//      or not that browser stores anything. On a device that isn't connected to the
//      student's others yet, it counts until that browser is robbed of the way to its own
//      record: the storage or the cookie was cleared, it crashed, it stores nothing, or the
//      student took it off. It never loses the way by itself.
//   2. So is everything else,
//   3. and nothing of the other student's is.
//   4. Where a page says that the recovery key has been kept, one that the student
//      has written down opens their record.
// And on the way: what is removed from the laptop after it was set aside with a pass
// is on that record by then, and the laptop has not become connected to it. What a
// student takes off a device is online by then, and nothing of it is left there, whatever
// other pages are open.
//
// Permitted, for 2 only: work that no page had called saved, on a device that lost
// it before a save got through. That is: storage was cleared, or the browser crashed;
// the page was closed in a browser that stored nothing; or it was set aside without a
// pass, or was on a record that only this device knew, and then removed there. And a
// student who replaced the key, never wrote the new one down and has no device connected
// any more has locked themselves out: that semester is not looked at further.
//
// Left out, because it is not solved: in a browser that stores nothing, the cookie is all that
// says whose it is. If someone started there while the last student's page is still open,
// that page could bring its cookie back, and their first answers would go by it.
//
// "There" is: the result of every finished week; every answer in a week that is
// under way, or else the result of the attempt it became part of; every word of every
// note; and every missed question, on the review list once the list is brought back.
//
// (Checked by sabotage, like server-chaos.test.js, on 2026-12-25. Each of these makes it
// fail within 600 semesters (CHAOS=24), most of them within 30:
//   store.js   writing without merging what another tab wrote; dropping what a tab holds
//              when it finds that the device has changed hands; taking two students for
//              one; forgetting who has taken their progress along, or the pass; taking the
//              server's answer in place of what is here, or one that was meant for the
//              student before (which sync.js would have to let through too); calling the key
//              kept when any key ever was
//   sync.js    going by the cookie after a hand-over; setting nothing aside at one; a lamp
//              that stays on "Saved" when something new is answered; removing what was set
//              aside without saving it first, or though the server said no, or with
//              cookies; saying "removed" though the browser didn't let it
//   doc.js     reading only one of two sittings of a week; keeping one device's answers in
//              a sitting, or the latest attempt only; a copy that replaces what is here;
//              clearing the review list by deleting; a note text that gives way whatever
//              was typed in it since; new work that is sent without the sittings
//   api.js     storing what arrives in place of the record
// What goes wrong only once in thousands of semesters, or can't be seen in one, has tests
// of its own in sync.test.js, server.test.js and doc.test.js.)
import { describe, it, expect } from 'vitest';
import { memoryStore } from '../../server/store-memory.js';
import {
  addAttempt, adopt, clearReview, clearedIds, fileSitting, isEmpty, keepKey, noteIds, noteOf, noteParts, parseDoc, pickInSitting, recordAnswer, setNote, sitting,
  startSitting, unclearReview,
} from '../../src/assets/js/doc.js';
import { createStore } from '../../src/assets/js/store.js';
import { network } from './client-kit.js';
import { TERM, world } from './server-kit.js';

const DAY = 86_400_000;
// Each has their own weeks, so that it shows whose something is: short ones to
// finish, a long one, and one whose questions get notes or are missed.
const WEEKS = { Jordan: { short: [1, 2, 3], long: 12, other: 4 }, Sam: { short: [6, 7, 8], long: 13, other: 9 } };
const qid = (week, n) => `w${String(week).padStart(2, '0')}-q${n}`;
const LONG = Object.fromEntries(Object.values(WEEKS).map(({ long }) => [`week-${long}`, Array.from({ length: 60 }, (_, i) => qid(long, i + 10))]));
const weekOf = (item) => Number(/^(\d+)@/.exec(item)?.[1] ?? /w(\d\d)-q/.exec(item)[1]);
const idOf = (pass) => pass?.split('.')[0] ?? null;

// What a document holds, one name for each thing:
//   3@1801234567890          the result of week 3, finished then
//   w12-q10                  an answer in the long week
//   w03-q02#1801234567890    an answer in week 3, in the sitting started then
//   note w04-q11 n12         a word in a note
//   missed w04-q23           a question that was answered wrong
const work = (doc) => [
  ...Object.entries(doc.done).flatMap(([week, list]) => list.map((a) => `${week}@${a.at}`)),
  ...Object.entries(doc.open).flatMap(([key, page]) => (LONG[key]
    ? Object.keys(sitting(doc, key)?.picks ?? {})
    : Object.entries(page.starts).flatMap(([at, s]) => Object.keys(s.picks).map((q) => `${q}#${at}`)))),
  ...noteIds(doc).flatMap((q) => noteOf(doc, q).split(/\s+/).map((word) => `note ${q} ${word}`)),
  ...Object.keys(doc.review).map((q) => `missed ${q}`),
];
// The sitting an answer in a short week was given in.
const startOf = (item) => (item.includes('#') ? `${weekOf(item)}#${item.split('#')[1]}` : null);

function rng(seed) {
  let s = Math.imul(seed, 2654435761) >>> 0;
  return () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 2 ** 32; };
}

async function semester(seed, diary) {
  const r = rng(seed);
  const pick = (xs) => xs[Math.floor(r() * xs.length)];
  const note = (line) => diary.push(line);
  // Two records can be combined: then the one goes on in the other.
  const store = memoryStore();
  const { set } = store;
  const into = new Map();
  store.set = async (key, value, how) => {
    const done = await set(key, value, how);
    if (done && value.movedTo) into.set(value.id, value.movedTo);
    return done;
  };
  const goesOn = (id) => { let now = id; while (into.has(now)) now = into.get(now); return now; };
  const record = (pass) => goesOn(idOf(pass));
  const w = world({ store });
  const net = network(w, r);
  // The passes that were handed back, to take somebody's progress off a device. (It may never
  // have heard that this worked, or have crashed and got the old pass back.)
  const handedBack = new Set();
  const { handle } = w.api;
  w.api.handle = async (req, from) => {
    const { pass, others } = await req.clone().json();
    const res = await handle(req, from);
    if (res.ok && !others && req.url.endsWith('/leave')) handedBack.add(pass);
    return res;
  };
  const students = Object.entries(WEEKS).map(([name, weeks]) => ({
    name,
    weeks,
    pass: null, //          to their record, from the first day
    get record() { return record(this.pass); },
    saved: new Set(), //    a page said so
    finished: new Set(), // everything they ever did…
    doomed: new Set(), //   …minus this
    covered: new Map(), //  sitting → the attempts it became part of
    files: [], //           copies they kept
    hand: [], //            recovery keys they have put somewhere
    replaced: false, //     did they ever ask for a new one?
    n: 10,
  }));
  const [jordan, sam] = students;
  const ownerOf = (a) => students.find((s) => s.finished.has(a));
  // An answer is there, or the result of an attempt that it became part of is.
  const results = (a) => [...(ownerOf(a)?.covered.get(startOf(a)) ?? [])];
  const there = (have, a) => have.has(a) || results(a).some((result) => have.has(result));
  const browsers = [['the laptop', jordan], ['Jordan\'s phone', jordan], ['Sam\'s phone', sam], ['Jordan\'s tablet', jordan]]
    .map(([name, who]) => Object.assign(net.browser(name), {
      who, live: [], stored: new Set(), read: -1, soft: new Map(), held: new Set(), robbed: false, past: [],
    }));
  const [shared, , , tablet] = browsers;
  tablet.apart = true;

  // Something the student asked for and waits for, while whatever is under way arrives in any order.
  async function act(start) {
    let out = null;
    start().then((x) => { out = x ?? {}; }, (err) => { out = { error: `threw ${err?.message}` }; });
    for (let n = 0; ; n += 1) {
      await net.settle();
      if (out) break;
      if (n > 3000) throw new Error('something the student asked for never finished');
      if (net.held.length && r() < 0.9) await net.step(pick(net.held));
      else await net.pass(net.held.length ? 16_000 : 1_000);
    }
    return out;
  }

  // ---------- keeping track ----------

  // What a browser has stored, also while it lets no page at it.
  const onDisk = (b) => {
    const { blocked } = b.storage;
    b.storage.blocked = false;
    const store = createStore({ storage: b.storage, clock: () => w.now + b.clockOff });
    const disk = { doc: store.doc, pass: store.pass, gen: store.gen, fresh: store.fresh, asides: store.asides() };
    b.storage.blocked = blocked;
    return disk;
  };
  // Whose turn it is on a device is whoever's progress it shows.
  const at = (tab) => students.find((s) => work(tab.store.doc).some((a) => s.finished.has(a)));
  // Lost from a device. That is permitted if no page had called it saved.
  const lose = (docs, but = new Set()) => {
    for (const doc of docs) for (const a of work(doc)) if (!ownerOf(a)?.saved.has(a) && !but.has(a)) ownerOf(a)?.doomed.add(a);
  };
  const look = () => {
    for (const b of browsers) {
      if (b.read !== b.storage.writes) { // what storage has taken, a wipe aside, has to last
        const disk = onDisk(b);
        for (const doc of [disk.doc, ...disk.asides.map((x) => x.doc)]) for (const a of work(doc)) b.stored.add(a);
        b.read = b.storage.writes;
      }
      if (b.live[0]) b.who = at(b.live[0]) ?? b.who;
      for (const tab of b.live) {
        if (tab.sync.state.status !== 'saved') continue;
        const to = record(tab.store.pass);
        for (const a of work(tab.store.doc)) {
          const who = ownerOf(a);
          if (to === who?.record) who.saved.add(a);
          else if (who) b.soft.set(to, (b.soft.get(to) ?? new Set()).add(a)); // a record of this device's own
        }
      }
      // The records that this browser finds by itself: by the pass it has stored, by one that is
      // set aside there, or else by its cookie.
      const { pass, fresh, asides } = onDisk(b);
      const finds = [pass, ...asides.map((x) => x.pass), !pass && !fresh && b.cookie?.split('=')[1]].filter((x) => x && !handedBack.has(x)).map(record);
      // (Where nothing is stored, only by what it finds at this moment.)
      const { blocked, full, drops } = b.storage;
      const storesNothing = blocked || full || drops;
      b.held = new Set([...(b.robbed || storesNothing ? [] : b.held), ...finds].map(goesOn));
      b.robbed = storesNothing;
    }
  };
  const open = async (b) => {
    const tab = Object.assign(b.open(), { mine: {}, fields: {}, switched: false });
    tab.store.subscribe(({ switched }) => { if (switched) tab.switched = true; });
    b.live.push(tab);
    // A page that finds nothing tries whether anything would stay. The others hear that,
    // unless they are asleep.
    if (isEmpty(tab.store.doc) && r() < 0.5) ring(b, tab);
    tab.sync.start({ patience: 0 });
    await net.pass(0);
    return tab;
  };
  // A page goes away. What it alone had, and storage never took, is gone with it.
  const close = async (b, tab) => {
    tab.sync.flush();
    await net.settle();
    look();
    b.shut(tab);
    b.live.splice(b.live.indexOf(tab), 1);
    lose([tab.store.doc], b.stored);
  };
  // A browser writes down what it stores some time later, the cookie at another time. After
  // a crash both are as they were at some moment of the last minute.
  const remember = () => {
    for (const b of browsers) {
      b.past.push({ at: w.now, map: new Map(b.storage.map), cookie: b.cookie });
      while (b.past.length > 1 && b.past[1].at < w.now - 60_000) b.past.shift();
    }
  };
  const crash = (b) => {
    const has = () => { const disk = onDisk(b); return [disk.doc, ...disk.asides.map((x) => x.doc)]; };
    const had = [...has(), ...b.live.map((tab) => tab.store.doc)];
    net.crash(b);
    b.robbed = true;
    b.live = [];
    b.storage.restore(pick(b.past).map);
    b.cookie = pick(b.past).cookie;
    b.stored = new Set(has().flatMap(work));
    lose(had, b.stored);
  };
  // app.js: a page that learns that the device has changed hands loads again.
  const reloads = async () => {
    for (const b of browsers) for (const tab of [...b.live]) if (tab.switched) { await close(b, tab); await open(b); }
  };
  const ring = (b, from) => { for (const tab of b.live) if (tab !== from) tab.store.refresh(); };

  // ---------- what a student does ----------

  const KINDS = ['answers', 'answers', 'takes a week', 'takes a week', 'takes a week', 'notes', 'notes', 'misses'];
  const does = (b, tab, kind = pick(KINDS)) => {
    const who = at(tab) ?? b.who;
    const did = [];
    const filed = []; // [sitting, attempt]
    tab.store.update((d, now) => {
      if (kind === 'answers') {
        // The long week: the next question, in whatever has been begun anywhere.
        const key = `week-${who.weeks.long}`;
        const begun = sitting(d, key) ? d : startSitting(d, key, { ids: LONG[key] }, now);
        const q = LONG[key].find((id) => !sitting(begun, key).picks[id]);
        did.push(q);
        return pickInSitting(begun, key, q, 'A', now);
      }
      if (kind === 'takes a week') {
        // As the quiz page does: go on with the sitting there is, or begin one if the
        // last has its result; answer up to three; with the last answer, the result
        // goes on record. `mine` is the sitting this page has on screen.
        const week = pick(who.weeks.short);
        const key = `week-${week}`;
        const ids = [1, 2, 3].map((n) => qid(week, `0${n}`));
        let doc = d;
        let s = sitting(doc, key, tab.mine[key]);
        if (s?.filed) s = sitting(doc, key); // "Take it again", unless one is waiting to be finished
        if (!s || s.filed) {
          doc = startSitting(doc, key, { ids, mix: Boolean(s) }, now);
          s = sitting(doc, key);
        }
        let mine = s.at;
        for (const q of ids.filter((id) => !s.picks[id]).slice(0, 1 + Math.floor(r() * 3))) {
          did.push(`${q}#${sitting(doc, key, mine).at}`);
          doc = pickInSitting(doc, key, q, pick(['A', 'B']), now, mine);
        }
        s = sitting(doc, key, mine);
        if (ids.every((id) => s.picks[id])) {
          const read = Object.keys(doc.open[key].starts).filter((start) => !doc.open[key].starts[start].filed);
          mine = s.at;
          doc = fileSitting(doc, key, now, mine);
          const result = `${week}@${sitting(doc, key, mine).filed}`;
          doc = addAttempt(doc, week, { at: sitting(doc, key, mine).filed, score: 2, total: 3 });
          did.push(result);
          for (const start of read) filed.push([`${week}#${start}`, result]);
        }
        tab.mine[key] = mine;
        return doc;
      }
      who.n += 1;
      if (kind === 'notes') {
        // Another word in a note, as the page does it: typed on in the field that this
        // page has had open since it first showed the note, whatever another page or
        // device has made of the note since; or in the field as it is drawn now.
        const q = qid(who.weeks.other, pick([11, 12]));
        const field = (r() < 0.7 && tab.fields[q]) || { text: noteOf(d, q), place: { over: noteParts(d, q) } };
        did.push(`note ${q} n${who.n}`);
        field.text = `${field.text} n${who.n}`.trim();
        const next = setNote(d, q, field.text, now, field.place);
        const begun = Object.keys(noteParts(next, q)).find((part) => !(part in noteParts(d, q)));
        if (begun) field.place = { at: begun, over: {} };
        tab.fields[q] = field;
        return next;
      }
      const q = qid(who.weeks.other, who.n + 10);
      did.push(`missed ${q}`);
      return recordAnswer(d, q, { correct: false, pick: 'B', mode: 'week' }, now);
    });
    if (!did.length) return; // the tab learned just now that the device has changed hands; the page loads again
    for (const a of did) who.finished.add(a);
    for (const [start, result] of filed) who.covered.set(start, (who.covered.get(start) ?? new Set()).add(result));
    note(`${who.name} ${kind} on ${b.name}${b.online ? '' : ' offline'}${b.slow ? ' (slow)' : ''}: ${did.join(' ')}`);
    w.now += 1;
  };

  // A recovery key is on the page, and the student puts it somewhere.
  const keep = (tab, who, shown) => {
    who.hand.push(shown.key);
    tab.store.update((d) => keepKey(d, shown.name));
  };
  // Connect with a key that the student has, the newest first. ("Is it yours?" Yes.)
  const withKey = async (tab, who) => {
    let res = { error: 'no key' };
    for (const key of [...who.hand].reverse()) {
      res = await act(() => tab.sync.connect(key, { mine: tab.store.doc }));
      if (res.error !== 'wrong-code') break;
    }
    return res;
  };

  // They wanted to take their progress off a device, and only the answer to that got lost.
  const isCutOff = (tab) => tab.sync.state.status === 'disconnected';
  const cutOff = (b) => b.live.some(isCutOff);

  // A browser that has lost track of whose it is: the student connects it with
  // their recovery key. If it shows progress that isn't theirs, they say so when
  // the page asks, and that is set aside first. The page asks again if something
  // turns up only then.
  const reconnect = async (b) => {
    const { who } = b;
    await act(() => b.live[0].sync.run());
    let res;
    for (let n = 0; n === 0 || (n < 3 && res.error === 'look-first'); n += 1) {
      if (work(b.live[0].store.doc).some((a) => ownerOf(a) && ownerOf(a) !== who)) {
        const { error } = await act(() => b.live[0].sync.switchTo());
        if (error) { note(`${who.name} finds someone else's progress on ${b.name}: ${error}`); return; }
        ring(b, b.live[0]);
        await reloads();
      }
      res = await withKey(b.live[0], who);
      note(`${who.name} types the key on ${b.name}: ${res.error ?? 'ok'}`);
    }
    if (!res.error) Object.assign(b, { who, lostTrack: false, apart: false });
    ring(b, b.live[0]);
  };

  // Whoever is at the laptop removes something that was set aside there, theirs or not.
  // If it has a pass, all of it is on that record afterwards, and neither the laptop's
  // cookie nor its page has become that record's by that. (The cookie may have been, from
  // the turn before. Or a late answer to something sent in that turn brings it back, until
  // the next save.) Without a pass it was on this device only, and is gone.
  const remove = async (b, tab) => {
    const aside = pick(tab.store.asides());
    const theirs = [idOf(aside.pass), record(aside.pass)];
    const isTheirs = (pass) => theirs.includes(idOf(pass));
    const has = [tab.store.pass, onDisk(b).pass, tab.store.fresh ? null : b.cookie?.split('=')[1]];
    const [was, before] = [has.some((pass) => pass && record(pass) === record(aside.pass)), net.sent];
    const res = await act(() => tab.sync.dropAside(aside));
    note(`${b.who.name} removes what ${aside.name || 'someone'} set aside on ${b.name}: ${res.error ?? 'ok'}`);
    const now = [isTheirs(b.cookie?.split('=')[1]) && b.cookieBy > before, isTheirs(tab.store.pass)];
    if (aside.pass && !was) expect(now, `seed ${seed}: ${b.name}'s cookie or page is connected to what was removed`).toEqual([false, false]);
    if (res.error) {
      expect(tab.store.asides().some((x) => x.id === aside.id), `seed ${seed}: it couldn't be removed (${res.error}), and is still set aside`).toBe(true);
      return;
    }
    const answer = aside.pass ? await (await w.api.handle(new Request('https://pal.example/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ pass: aside.pass, fresh: true, doc: null }),
    }), { ip: '10.0.0.1' })).json() : {};
    b.robbed = true;
    if (!answer.ok) { lose([aside.doc]); return; }
    const have = new Set(answer.doc ? work(parseDoc(answer.doc, TERM)) : []);
    for (const a of work(aside.doc)) {
      if (!ownerOf(a)) continue;
      expect(there(have, a), `seed ${seed}: ${ownerOf(a).name}'s ${a} was set aside on ${b.name}, and is not on its record now that it has been removed`).toBe(true);
      if (record(answer.pass) === ownerOf(a).record) ownerOf(a).saved.add(a);
    }
    lose([aside.doc]); // (a record that only this laptop was connected to: nobody finds it again)
  };

  // They take their progress off a device, as Help says for a public computer. Then all of
  // it is online, and nothing of it is left there, whatever other pages are open. (A page
  // that has something storage never took still sets that aside. So does one that nobody
  // could know to be theirs: it was begun apart and never connected.)
  const leaves = async (b, tab) => {
    const who = at(tab) ?? b.who;
    const { pass } = tab.store;
    const disk = onDisk(b);
    const had = [disk.doc, tab.store.doc];
    const isKnown = ({ store }) => (store.kept && store.gen === disk.gen) || (pass && idOf(store.pass) === idOf(pass) && !store.dirty);
    const known = tab.store.kept && b.live.every((x) => at(x) !== who || isKnown(x));
    const res = await act(() => tab.sync.leave());
    note(`${who.name} takes their progress off ${b.name}: ${res.error ?? 'ok'}`);
    ring(b, tab);
    await reloads();
    if (res.error) return;
    const were = new Set(disk.asides.map((x) => x.id));
    const now = onDisk(b);
    const left = [now.doc, ...now.asides.filter((x) => !were.has(x.id)).map((x) => x.doc)].flatMap(work).filter((a) => ownerOf(a) === who);
    if (known) expect(left, `seed ${seed}: ${who.name} took their progress off ${b.name}`).toEqual([]);
    if (record(pass) === who.record) for (const a of had.flatMap(work)) ownerOf(a)?.saved.add(a);
    lose(had); // (a record that only this device was connected to: nobody finds it again)
    Object.assign(b, { who: b === shared ? pick([jordan, sam]) : b.who, lostTrack: true, robbed: true });
  };

  // The browser loses everything, the cookie too, while pages are open. Then somebody starts
  // in a new tab: on the laptop perhaps the other student. (Not if it stores nothing: see
  // "left out" in the comment on top.)
  const startsAnew = async (b) => {
    const disk = onDisk(b);
    lose([disk.doc], new Set(b.live.flatMap((tab) => work(tab.store.doc))));
    lose(disk.asides.map((x) => x.doc));
    b.storage.clear();
    const { blocked, full, drops } = b.storage;
    const next = b === shared && !blocked && !full && !drops ? pick([jordan, sam]) : b.who;
    Object.assign(b, { cookie: null, stored: new Set(), who: next, lostTrack: true, robbed: true });
    b.live.unshift(await open(b));
    b.live.pop();
    note(`${b.name} loses everything while pages are open, and ${b.who.name} starts in a new one`);
    if (r() < 0.5) does(b, b.live[0]);
  };

  // ---------- the first day of class, on a good connection ----------
  // Everyone answers something and writes down the recovery key. The laptop is
  // connected to Jordan's phone, then handed to Sam. The tablet stays as it is.
  for (const b of browsers) await open(b);
  remember();
  const [laptop, phone, sams] = browsers.map((b) => b.live[0]);
  for (const b of browsers.slice(1)) does(b, b.live[0], 'answers');
  remember();
  keep(phone, jordan, await act(() => phone.sync.recoveryKey()));
  await act(async () => laptop.sync.connect((await phone.sync.pair()).code));
  keep(sams, sam, await act(() => sams.sync.recoveryKey()));
  laptop.store.setName(jordan.name);
  await act(() => laptop.sync.switchTo());
  shared.who = sam;
  await reloads();
  await act(async () => shared.live[0].sync.connect((await sams.sync.pair()).code));
  await act(() => tablet.live[0].sync.run());
  for (const [s, tab] of [[jordan, phone], [sam, sams]]) s.pass = tab.store.pass;
  expect(phone.store.keyKept && sams.store.keyKept && jordan.record !== sam.record && record(tablet.live[0].store.pass) !== jordan.record, `seed ${seed}: the first day`).toBeTruthy();

  // ---------- the semester ----------
  remember();
  for (let step = 0; step < 40; step += 1) {
    const b = pick(browsers);
    const roll = r();
    if (!b.live.length || roll < 0.10) {
      note(`a tab opens on ${b.name}`);
      await open(b);
    } else if (b === shared && r() < 0.2 && b.live[0].store.asides().length) {
      await remove(b, b.live[0]);
    } else if (b === tablet && b.apart && roll > 0.8 && b.live[0].store.pass && browsers[1].live.length) {
      // Two devices with work of their own, connected with a code. ("Is it yours?" Yes.)
      const res = await act(async () => {
        const { code, error } = await browsers[1].live[0].sync.pair();
        return code ? b.live[0].sync.connect(code, { mine: b.live[0].store.doc }) : { error };
      });
      note(`Jordan connects ${b.name} with a code from the phone: ${res.error ?? 'ok'}`);
      if (!res.error && record(b.live[0].store.pass) === jordan.record) b.apart = false;
    } else if (roll < 0.37) {
      const tab = pick(b.live);
      does(b, tab);
      if (r() < 0.7) ring(b, tab);
      if (r() < 0.5) tab.sync.run();
    } else if (roll < 0.40) {
      // The recovery key: looked at again, or replaced by a new one, which may happen
      // though the answer never arrives; and one that is on a page is put somewhere.
      const tab = pick(b.live);
      const who = at(tab) ?? b.who;
      if (record(tab.store.pass) !== who.record) {
        does(b, tab);
      } else if (r() < 0.15) {
        const res = await act(() => tab.sync.leaveOthers());
        note(`${who.name} disconnects all other devices, on ${b.name}: ${res.error ?? 'ok'}`);
      } else if (tab.shown && r() < 0.4) {
        note(`${who.name} writes down the key that a page on ${b.name} shows`);
        keep(tab, who, tab.shown);
      } else {
        const replace = r() < 0.4;
        const res = await act(() => tab.sync.recoveryKey({ replace }));
        tab.shown = res.error || tab.switched ? null : res;
        const kept = tab.shown && r() < 0.5;
        if (replace) who.replaced = true;
        if (kept) keep(tab, who, tab.shown);
        note(`${who.name} ${replace ? 'replaces' : 'looks at'} the recovery key on ${b.name}: ${res.error ?? 'ok'}${kept ? ', and writes it down' : ''}`);
      }
    } else if (roll < 0.44) {
      const back = r() < 0.5;
      note(`${b.who.name} ${back ? 'brings back' : 'clears'} the review list on ${b.name}`);
      pick(b.live).store.update(back ? unclearReview : clearReview);
    } else if (roll < 0.48) {
      // A copy: kept as a file, or added again from one, or from the earlier copies online.
      const tab = pick(b.live);
      const who = at(tab) ?? b.who;
      const how = r();
      let copy = null;
      if (how < 0.4) {
        who.files.push(JSON.stringify(tab.store.doc));
      } else if (how < 0.7) {
        copy = who.files.length ? parseDoc(JSON.parse(pick(who.files)), TERM) : null;
      } else {
        const { copies = [] } = await act(() => tab.sync.copies());
        if (copies.length) copy = (await act(() => tab.sync.copy(pick(copies)))).doc ?? null;
      }
      note(`${who.name} ${how < 0.4 ? 'keeps a copy of what is' : copy ? `adds a copy ${how < 0.7 ? 'from a file' : 'from the server'}` : 'finds no copy to add'} on ${b.name}`);
      if (copy && !tab.switched && (at(tab) ?? who) === who) tab.store.update((d, now) => adopt(d, copy, now));
    } else if (roll < 0.56) {
      const ms = pick([1_000, 6_000, 20_000, 60_000, 600_000, 3_600_000, 2 * DAY]);
      note(`${ms / 1000}s pass`);
      if (ms <= 600_000) {
        await net.pass(ms);
      } else {
        // Everything is asleep that long, and no timer runs. Then the pages are looked at again.
        w.now += ms;
        for (const x of browsers) for (const tab of x.live) tab.sync.wake();
        await net.pass(0);
      }
    } else if (roll < 0.64) {
      for (let k = 1 + Math.floor(r() * 3); k > 0 && net.held.length; k -= 1) {
        const e = pick(net.held);
        note(`a ${e.path} of ${e.b.name} gets ${e.leg === 'there' ? 'to the server' : 'back'}`);
        await net.step(e);
        await net.settle();
      }
    } else if (roll < 0.70) {
      b.slow = !b.slow;
      note(`${b.name} is on a ${b.slow ? 'slow' : 'fast'} connection`);
    } else if (roll < 0.75) {
      b.online = !b.online;
      note(`${b.name} is ${b.online ? 'online' : 'offline'}`);
      if (b.online) for (const tab of b.live) tab.sync.wake();
    } else if (roll < 0.77) {
      b.loseAnswers = !b.loseAnswers;
      note(`${b.name} ${b.loseAnswers ? 'stops' : 'starts'} hearing answers`);
    } else if (roll < 0.80) {
      note(`a tab closes on ${b.name}`);
      await close(b, pick(b.live));
    } else if (roll < 0.81) {
      note(`the browser on ${b.name} crashes`);
      crash(b);
    } else if (roll < 0.84) {
      // The browser clears the site's storage, with or without pages open.
      const how = r();
      if (how < 0.25) {
        await startsAnew(b);
      } else {
        const withPages = how < 0.5;
        if (!withPages) while (b.live.length) await close(b, b.live[0]);
        const disk = onDisk(b);
        note(`${b.name} is wiped by the browser${withPages ? ' with its pages open' : ''}`);
        lose([disk.doc], new Set(b.live.flatMap((tab) => work(tab.store.doc))));
        lose(disk.asides.map((x) => x.doc));
        b.storage.clear();
        Object.assign(b, { stored: new Set(), robbed: true });
        // Whoever's turn it was before, the cookie is what remains, and may be
        // missing or the other student's when the last hand-over was offline. A
        // student who finds the page empty, or someone else's, uses their key.
        if (!b.live.length) b.lostTrack = true;
      }
    } else if (roll < 0.86) {
      note(`${b.name} loses its cookie`);
      Object.assign(b, { cookie: null, robbed: true });
    } else if (roll < 0.885) {
      const what = pick(['blocked', 'full', 'drops']);
      b.storage[what] = !b.storage[what];
      note(`${b.name}'s storage ${b.storage[what] ? 'is' : 'is no longer'} ${{ blocked: 'blocked', full: 'full', drops: 'dropping what it is given' }[what]}`);
    } else if (roll < 0.91) {
      b.clockOff = pick([0, 0, 90_000, -90_000, 3_600_000, 3 * DAY, -20 * DAY]);
      note(`${b.name}'s clock is now off by ${b.clockOff / 1000}s`);
    } else if (roll < 0.92) {
      note('the nightly clean-up runs');
      await w.api.tidy({ now: w.now });
    } else if (roll < 0.93) {
      // The page goes to the background and comes back: a save outside the queue.
      const tab = pick(b.live);
      note(`a page on ${b.name} is put away and brought back`);
      tab.sync.flush();
      if (r() < 0.5) await net.settle();
      tab.sync.wake();
    } else if (r() < 0.3) {
      await leaves(b, pick(b.live));
    } else if (b === shared) {
      // The other one's turn, from whatever page is in front. The others stay open.
      const tab = pick(b.live);
      const next = b.who === jordan ? sam : jordan;
      const mine = tab.store.asides().find((a) => a.name === next.name);
      tab.store.setName(b.who.name);
      if (r() < 0.5) does(b, tab); // one more, before getting up
      if (r() < 0.5) tab.sync.flush(); // the page was put away first, as the laptop changed hands
      const res = await act(() => tab.sync.switchTo(mine));
      note(`${next.name} ${mine ? 'switches back on' : 'starts on'} ${b.name}${b.online ? '' : ' offline'}${res.error ? `: ${res.error}` : ''}`);
      if (!res.error) Object.assign(b, { who: next, lostTrack: !mine });
      if (r() < 0.6) ring(b, tab);
    } else {
      does(b, pick(b.live));
    }
    await net.settle();
    await reloads();
    for (const x of browsers) if (cutOff(x) || (!x.live.length && !onDisk(x).pass)) x.lostTrack = true;
    // A new start on this browser: connect with the recovery key, as the page
    // suggests, before doing anything else. Or, on a device that is theirs alone, go on as
    // if nothing had happened, and connect it some other time.
    if (b.lostTrack && b !== shared && !cutOff(b) && r() < 0.4) {
      Object.assign(b, { lostTrack: false, apart: true });
      note(`${b.who.name} just goes on, on ${b.name}`);
    } else if (b.lostTrack && b.live.length && b.online && !b.loseAnswers) {
      await reconnect(b);
    } else if (b.lostTrack) {
      while (b.live.length) await close(b, b.live[0]); // later, with a connection
    }
    await net.settle();
    await reloads();
    look();
    remember();
  }

  // ---------- the last day ----------
  // Everyone gets home to working Wi-Fi and opens the site once more.
  for (const b of browsers) Object.assign(b, { online: true, loseAnswers: false, slow: false });
  while (net.held.length) await net.step(pick(net.held));
  await net.settle();
  await reloads();
  look();
  for (const b of browsers) {
    Object.assign(b.storage, { blocked: false, full: false, drops: false });
    await open(b);
    for (const tab of [...b.live]) { tab.sync.wake(); await net.settle(); await act(() => tab.sync.run()); }
    ring(b);
    await net.pass(20_000); // what one page has told another is saved some seconds later
    await reloads();
    look();
    b.lostTrack ||= cutOff(b);
    // What this device had called saved to a record of its own counts, if it still finds that
    // or should, or if that has become part of the student's.
    const counts = (id, a) => id === ownerOf(a).record || b.held.has(id);
    for (const [id, list] of b.soft) for (const a of list) if (counts(goesOn(id), a)) ownerOf(a).saved.add(a);
    if (!cutOff(b)) expect(b.live.at(-1).sync.state.status, `seed ${seed}: ${b.name}`).toMatch(/^(saved|none)$/);
  }

  // The recovery key. Where a page says that the student has kept it, one that they
  // have opens their record: tried on a brand-new phone. (What the pages say is noted
  // first. A key that opens the record counts as kept from then on.)
  const pages = () => browsers.flatMap((b) => b.live);
  const isIn = (tab, s) => record(tab.store.pass) === s.record && tab.sync.state.status === 'saved';
  const says = students.map((s) => pages().some((tab) => isIn(tab, s) && tab.store.keyKept));
  for (const [i, s] of students.entries()) {
    s.phone = net.browser('a new phone').open();
    const opens = async () => !(await withKey(s.phone, s)).error && record(s.phone.store.pass) === s.record;
    s.in = await opens();
    expect(s.in || !says[i], `seed ${seed}: a page says that ${s.name} has kept the recovery key, and none of those they have opens their record`).toBe(true);
    // Without one, they look at it once more on a device that is still connected, and
    // write it down this time.
    const tab = !s.in && pages().find((t) => isIn(t, s));
    const shown = tab ? await act(() => tab.sync.recoveryKey()) : { error: 'no device' };
    if (!shown.error) keep(tab, s, shown);
    s.in ||= !shown.error && await opens();
    // Or else nothing opens it any more, which is their own doing: the key was replaced,
    // the new one never written down, and every device has lost its connection since.
    expect(s.in || s.replaced, `seed ${seed}: ${s.name} has no key that opens their record, and never replaced it`).toBe(true);
  }
  const count = (what) => students.reduce((n, s) => n + s[what].size, 0);
  if (!students.every((s) => s.in)) return { finished: 0, saved: 0, doomed: 0, out: 1 };

  for (const b of browsers) {
    b.who = at(b.live.at(-1)) ?? b.who;
    if (b.lostTrack || record(b.live.at(-1).store.pass) !== b.who.record) await reconnect(b);
    // Then whatever was set aside. Their own they add; the other student takes
    // one more turn, for which nothing but the pass kept with it is needed. (One
    // from a time when the browser refused storage has a record of its own, or
    // none: that takes the key.)
    for (const aside of b.live.at(-1).store.asides()) {
      const owner = students.find((s) => work(aside.doc).some((a) => s.finished.has(a)));
      if (!owner) {
        b.live.at(-1).store.dropAside(aside.id);
      } else if (owner === b.who) {
        await act(() => b.live.at(-1).sync.takeIn(aside));
      } else {
        await act(() => b.live.at(-1).sync.switchTo(aside));
        await reloads();
        b.who = owner;
        if (record(b.live.at(-1).store.pass) !== owner.record || cutOff(b)) await withKey(b.live.at(-1), owner);
      }
      if (!owner) continue;
      await act(() => b.live.at(-1).sync.run());
      expect(b.live.at(-1).sync.state.status, `seed ${seed}: ${owner.name} on ${b.name}`).toBe('saved');
    }
    look();
  }
  for (const s of students) {
    await act(() => s.phone.sync.run());
    s.phone.store.update(unclearReview);
    const have = new Set(work(s.phone.store.doc));
    for (const a of s.saved) expect(there(have, a), `seed ${seed}: ${s.name}'s ${a} was shown as saved, then lost`).toBe(true);
    for (const a of s.finished) if (!s.doomed.has(a) && !results(a).some((result) => s.doomed.has(result))) expect(there(have, a), `seed ${seed}: ${s.name}'s ${a} is missing`).toBe(true);
    for (const a of have) expect(Object.values(s.weeks).flat().includes(weekOf(a)), `seed ${seed}: ${s.name} has someone else's ${a}`).toBe(true);
    expect(clearedIds(s.phone.store.doc), `seed ${seed}: ${s.name}'s review list, brought back`).toEqual([]);
  }
  return { finished: count('finished'), saved: count('saved'), doomed: count('doomed'), out: 0 };
}

describe('nothing a page called saved is lost, and nobody gets anybody else\'s', () => {
  it('across browsers, tabs, slow connections, wipes, wrong clocks and a shared laptop', async () => {
    const runs = 25 * Number(process.env.CHAOS ?? 1);
    const first = Number(process.env.SEED ?? Math.floor(Math.random() * 1e9));
    const sum = { finished: 0, saved: 0, doomed: 0, out: 0 };
    for (let seed = first; seed < first + runs; seed += 1) {
      const diary = [];
      try {
        const res = await semester(seed, diary);
        for (const k of Object.keys(sum)) sum[k] += res[k];
      } catch (err) {
        err.message = `${err.message}\n${diary.join('\n')}`;
        throw err;
      }
    }
    // The semesters were real ones: most of what was done got saved, and few ended with
    // a student who had locked themselves out.
    expect(sum.saved).toBeGreaterThan(sum.finished * 0.7);
    expect(sum.out).toBeLessThan(runs / 4);
  }, 60_000 * Number(process.env.CHAOS ?? 1));
});
