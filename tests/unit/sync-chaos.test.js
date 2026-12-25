// Two students' semesters, in fast forward: tabs opened and closed, tunnels,
// answers that never arrive, storage or cookies cleared by the browser, storage
// that refuses to store, clocks that are wrong, a laptop that the two of them
// share. The real store and sync talk to the real API.
//
// CHAOS=20 npx vitest run tests/unit/sync-chaos.test.js runs twenty times as
// many, and SEED=n repeats one.
//
// Checked at the end, on a brand-new phone with each student's recovery key:
//   1. whatever a page ever called "saved" is there;
//   2. so is everything else, except work that was finished offline and then
//      wiped before the device was online again;
//   3. and nothing of the other student's is.
//
// "Whatever" is weeks finished, and answers given in one that is too long to
// finish, begun wherever the student happens to be.
//
// (Checked by sabotage, like server-chaos.test.js. Each of these makes it fail:
// going by the cookie after a hand-over; dropping what a tab holds when it finds
// that the device has changed hands; writing without merging what another tab
// wrote; forgetting the pass; keeping only the latest of two half-done weeks.
// sync.test.js catches the first four too, and three more.)
import { describe, it, expect } from 'vitest';
import { addAttempt, pickInSitting, sitting, startSitting } from '../../src/assets/js/doc.js';
import { browser } from './client-kit.js';
import { world } from './server-kit.js';

const DAY = 86_400_000;
// Each student has their own long week, so that it shows whose answers those are.
const LONG = { Jordan: 'week-12', Sam: 'week-13' };
const QUESTIONS = Object.fromEntries(Object.values(LONG).map((key) => [key, Array.from({ length: 40 }, (_, i) => `w${key.slice(5)}-q${String(i + 10)}`)]));
const work = (doc) => [
  ...Object.entries(doc.done).flatMap(([week, list]) => list.map((a) => `${week}@${a.at}`)),
  ...Object.values(LONG).flatMap((key) => Object.keys(sitting(doc, key)?.picks ?? {})),
];

function rng(seed) {
  let s = Math.imul(seed, 2654435761) >>> 0;
  return () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 2 ** 32; };
}

async function semester(seed, diary) {
  const r = rng(seed);
  const pick = (xs) => xs[Math.floor(r() * xs.length)];
  const note = (line) => diary.push(line);
  const w = world();
  const students = ['Jordan', 'Sam'].map((name) => ({
    name,
    saved: new Set(), //    a page said so
    finished: new Set(), // everything ever finished…
    doomed: new Set(), //   …minus this
  }));
  const [jordan, sam] = students;
  const wrong = () => pick([0, 0, 3 * DAY, -20 * DAY]);
  const shared = Object.assign(browser(w, { clockOff: wrong() }), { name: 'the laptop', who: jordan });
  const browsers = [
    shared,
    Object.assign(browser(w, { clockOff: wrong() }), { name: 'Jordan\'s phone', who: jordan }),
    Object.assign(browser(w, { clockOff: wrong() }), { name: 'Sam\'s phone', who: sam }),
  ];

  // First day of class: everyone answers something, connects their devices and
  // writes down the recovery key.
  for (const b of browsers) {
    b.live = [b.open()];
    await b.live[0].sync.start();
  }
  const finish = (b, tab, how = r()) => {
    const week = 1 + Math.floor(r() * 11);
    const key = LONG[b.who.name];
    let id;
    tab.store.update((d, now) => {
      if (how < 0.5) {
        id = `${week}@${now}`;
        return addAttempt(d, week, { at: now, score: 1, total: 2 }, now);
      }
      const begun = sitting(d, key) ? d : startSitting(d, key, { ids: QUESTIONS[key] }, now);
      id = QUESTIONS[key].find((q) => !sitting(begun, key).picks[q]);
      return pickInSitting(begun, key, id, 'A', now);
    });
    if (!id) return; // the tab learned just now that the device has changed hands; the page reloads
    b.who.finished.add(id);
    note(`${b.who.name} finishes ${id} on ${b.name}${b.online ? '' : ' offline'}`);
    w.now += 1;
  };
  const [laptop, phone, sams] = browsers.map((b) => b.live[0]);
  finish(browsers[1], phone, 0);
  jordan.key = (await phone.sync.recoveryKey()).key;
  await laptop.sync.connect((await phone.sync.pair()).code);
  finish(browsers[2], sams, 0);
  sam.key = (await sams.sync.recoveryKey()).key;
  laptop.store.setName(jordan.name);
  await laptop.sync.switchTo();
  shared.who = sam;
  await laptop.sync.connect((await sams.sync.pair()).code);
  for (const [s, tab] of [[jordan, phone], [sam, sams]]) s.record = tab.store.pass.split('.')[0];

  // Whose turn it is on a device is whoever's progress it shows.
  const seeWho = (b, tab) => {
    const shown = students.find((s) => work(tab.store.doc).some((a) => s.finished.has(a)));
    if (shown) b.who = shown;
  };
  const look = () => {
    for (const b of browsers) {
      if (b.live[0]) seeWho(b, b.live[0]);
      for (const t of b.live) {
        // (Without `kept` the page adds that this browser won't find its way back by itself.)
        if (t.sync.state.status === 'saved' && !t.store.dirty && t.store.kept) for (const a of work(t.store.doc)) b.who.saved.add(a);
      }
    }
  };
  // Whatever only existed here is lost, if no page had called it saved.
  const lose = ({ who }, docs) => {
    for (const doc of docs) for (const a of work(doc)) if (who.finished.has(a) && !who.saved.has(a)) who.doomed.add(a);
  };
  const close = async (b, tab) => {
    tab.sync.flush();
    await tab.settle();
    look();
    b.live.splice(b.live.indexOf(tab), 1);
    b.tabs.splice(b.tabs.indexOf(tab), 1);
    tab.sync.close();
    if (!tab.store.kept) lose(b, [tab.store.doc]);
  };
  // A browser that has lost track of whose it is: the student connects it with
  // their recovery key. If it shows progress that isn't theirs, they say so when
  // the page asks, and that is set aside first.
  const reconnect = async (b, tab) => {
    const { who } = b;
    await tab.sync.run();
    if (work(tab.store.doc).some((a) => !who.finished.has(a))) await tab.sync.switchTo();
    const res = await tab.sync.connect(who.key);
    note(`${who.name} types the key on ${b.name}: ${res.error ?? 'ok'}`);
    if (!res.error) Object.assign(b, { who, lostTrack: false });
    b.ring(tab);
  };
  const onDisk = (b) => {
    const { blocked } = b.storage;
    b.storage.blocked = false;
    const { store, sync } = b.open();
    const found = { doc: store.doc, pass: store.pass, asides: store.asides() };
    sync.close();
    b.tabs.pop();
    b.storage.blocked = blocked;
    return found;
  };

  for (let step = 0; step < 25; step += 1) {
    const b = pick(browsers);
    const roll = r();
    if (!b.live.length || roll < 0.15) {
      note(`a tab opens on ${b.name}`);
      const tab = b.open();
      b.live.push(tab);
      await Promise.all([tab.sync.start({ patience: 0 }), tab.wait(0)]);
    } else if (roll < 0.48) {
      const tab = pick(b.live);
      finish(b, tab);
      if (r() < 0.7) b.ring(tab);
      if (r() < 0.5) tab.sync.run();
    } else if (roll < 0.62) {
      const ms = pick([1_000, 6_000, 60_000, 3_600_000]);
      note(`${ms / 1000}s pass`);
      for (const t of b.live) await t.wait(ms);
    } else if (roll < 0.72) {
      b.online = !b.online;
      note(`${b.name} is ${b.online ? 'online' : 'offline'}`);
      if (b.online) for (const t of b.live) t.sync.wake();
    } else if (roll < 0.76) {
      b.loseAnswers = !b.loseAnswers;
      note(`${b.name} ${b.loseAnswers ? 'stops' : 'starts'} hearing answers`);
    } else if (roll < 0.83) {
      note(`a tab closes on ${b.name}`);
      await close(b, pick(b.live));
    } else if (roll < 0.87) {
      // The browser clears the site's storage while no tab is open.
      while (b.live.length) await close(b, b.live[0]);
      const disk = onDisk(b);
      note(`${b.name} is wiped by the browser`);
      lose(b, [disk.doc]);
      for (const aside of disk.asides) for (const who of students) lose({ who }, [aside.doc]);
      b.storage.clear();
      // Whoever's turn it was before, the cookie is what remains, and may be
      // missing or the other student's when the last hand-over was offline. A
      // student who finds the page empty, or someone else's, uses their key.
      b.lostTrack = true;
    } else if (roll < 0.9) {
      note(`${b.name} loses its cookie`);
      b.wire.wipeCookie();
      if (!onDisk(b).pass) b.lostTrack = true;
    } else if (roll < 0.94) {
      const what = r() < 0.5 ? 'blocked' : 'full';
      b.storage[what] = !b.storage[what];
      note(`${b.name} storage is ${b.storage[what] ? '' : 'no longer '}${what}`);
    } else if (b === shared) {
      // The other one's turn. They switch back if they were here before.
      const tab = b.live[0];
      const next = b.who === jordan ? sam : jordan;
      while (b.live.length > 1) await close(b, b.live[1]);
      const mine = tab.store.asides().find((a) => a.name === next.name);
      tab.store.setName(b.who.name);
      const res = await tab.sync.switchTo(mine);
      note(`${next.name} ${mine ? 'switches back on' : 'starts on'} ${b.name}${b.online ? '' : ' offline'}${res.error ? `: ${res.error}` : ''}`);
      if (!res.error) {
        b.who = next;
        b.lostTrack = !mine;
      }
    }
    // A new start on this browser: connect with the recovery key, as the page
    // suggests, before doing anything else.
    if (b.lostTrack && b.live.length && b.online && !b.loseAnswers) {
      await reconnect(b, b.live[0]);
    } else if (b.lostTrack) {
      while (b.live.length) await close(b, b.live[0]); // later, with a connection
    }
    await Promise.all(b.live.map((t) => t.settle()));
    look();
  }

  // Everyone gets home to working Wi-Fi and opens the site once more.
  for (const b of browsers) {
    Object.assign(b, { online: true, loseAnswers: false });
    Object.assign(b.storage, { blocked: false, full: false });
    const tab = b.open();
    b.live.push(tab);
    for (const t of b.live) { t.sync.wake(); await t.settle(); await t.sync.run(); await t.settle(); }
    expect(tab.sync.state.status, `seed ${seed}: ${b.name}`).toMatch(/^(saved|none)$/);
    seeWho(b, tab);
    if (b.lostTrack || tab.store.pass?.split('.')[0] !== b.who.record) await reconnect(b, tab);
    // Then whatever was set aside. Their own they add; the other student takes
    // one more turn, for which nothing but the pass kept with it is needed. (One
    // from a time when the browser refused storage has a record of its own, or
    // none: that takes the key.)
    for (const aside of tab.store.asides()) {
      const owner = students.find((s) => work(aside.doc).some((a) => s.finished.has(a)));
      if (owner === b.who) {
        await tab.sync.takeIn(aside);
      } else {
        await tab.sync.switchTo(aside);
        b.who = owner;
        if (aside.pass?.split('.')[0] !== owner.record) await tab.sync.connect(owner.key);
      }
      expect(tab.sync.state.status, `seed ${seed}: ${owner.name} on ${b.name}`).toBe('saved');
    }
  }
  for (const s of students) {
    const phoneNow = browser(w).open();
    expect((await phoneNow.sync.connect(s.key)).error, `seed ${seed}`).toBeUndefined();
    const have = new Set(work(phoneNow.store.doc));
    for (const a of s.saved) expect(have.has(a), `seed ${seed}: ${s.name}'s ${a} was shown as saved, then lost`).toBe(true);
    for (const a of s.finished) if (!s.doomed.has(a)) expect(have.has(a), `seed ${seed}: ${s.name}'s ${a} is missing`).toBe(true);
    for (const a of have) expect(s.finished.has(a), `seed ${seed}: ${s.name} has someone else's ${a}`).toBe(true);
  }
  return { saved: jordan.saved.size + sam.saved.size, doomed: jordan.doomed.size + sam.doomed.size };
}

describe('nothing finished is lost, and nobody gets anybody else\'s', () => {
  it('across browsers, tabs, tunnels, wipes, wrong clocks and a shared laptop', async () => {
    const runs = 60 * Number(process.env.CHAOS ?? 1);
    const first = Number(process.env.SEED ?? Math.floor(Math.random() * 1e9));
    const sum = { saved: 0, doomed: 0 };
    for (let seed = first; seed < first + runs; seed += 1) {
      const diary = [];
      try {
        const res = await semester(seed, diary);
        sum.saved += res.saved;
        sum.doomed += res.doomed;
      } catch (err) {
        err.message = `${err.message}\n${diary.join('\n')}`;
        throw err;
      }
    }
    expect(sum.saved).toBeGreaterThan(runs * 3);
  }, 60_000 * Number(process.env.CHAOS ?? 1));
});
