import { describe, it, expect } from 'vitest';
import {
  addAttempt, addTest, adopt, bestAttempt, clearAll, clearReview, dueAt, dueIds, emptyDoc, endSitting, fileSitting,
  GRADUATED, isEmpty, merge, missedIds, moveOnInSitting, nextDueAt, NOTE_MAX, parseDoc, pickInSitting, progressOf,
  queuedIds, recordAnswer, recordGuess, reviewDays, same, setHanded, setNote, setStar, since, sitting, starredIds,
  startSitting, studyDay,
} from '../../src/assets/js/doc.js';

process.env.TZ = 'America/New_York';
const TERM = 'SP2027';
const DAY = 86_400_000;
const local = (s) => new Date(s).getTime(); // no zone in the string: local time
const T0 = local('2027-02-02T13:00:00'); // a Tuesday afternoon
const say = (d, id, correct, mode, now, extra = {}) => recordAnswer(d, id, { correct, mode, ...extra }, now);
const REC = { at: T0, score: 9, total: 10 };

// ---------- a small seeded generator, so a failure can be replayed ----------
function rng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 2 ** 32; };
  return { next, int: (n) => Math.floor(next() * n), pick: (xs) => xs[Math.floor(next() * xs.length)] };
}
const IDS = ['w01-q01', 'w01-q02', 'w02-q01'];

// A random document built through the public API, on a clock that is sometimes wrong.
function randomDoc(r) {
  let d = emptyDoc(TERM);
  const steps = 1 + r.int(14);
  for (let i = 0; i < steps; i += 1) {
    const now = T0 + r.int(6) * 1000 - (r.int(8) === 0 ? DAY : 0);
    const id = r.pick(IDS);
    switch (r.int(12)) {
      case 0: case 1: case 2: {
        const total = r.pick([3, 4]);
        d = addAttempt(d, r.pick([1, 2]), { at: now, score: r.int(total + 1), total }, now);
        break;
      }
      case 3: d = addTest(d, { at: now, score: 1, total: 2, label: r.pick(['Set 1', 'Set 2']) }, now); break;
      case 4: d = setStar(d, id, r.int(2) === 0, now); break;
      case 5: d = setNote(d, id, r.pick(['because', 'cost', '']), now); break;
      case 6: {
        const key = r.pick(['week-1', 'review']);
        if (r.int(3) === 0) d = startSitting(d, key, { ids: IDS }, now);
        for (let k = r.int(4); k > 0; k -= 1) d = pickInSitting(d, key, r.pick(IDS), r.pick(['A', 'B', 'C']), now);
        if (r.int(4) === 0) d = r.pick([(x) => endSitting(x, key), (x) => fileSitting(x, key), (x) => moveOnInSitting(x, key, now)])(d);
        break;
      }
      case 7: if (r.int(3) === 0) d = clearReview(d, now); else d = setHanded(d, r.pick([1, 2]), r.pick(['a', 'b', null]), now); break;
      case 8: if (r.int(5) === 0) d = clearAll(d, now); else d = recordGuess(d, id, now); break;
      default: {
        // Some answers come days later, so that due items and review days happen too.
        const when = now + r.pick([0, 0, DAY, 2 * DAY, 8 * DAY]);
        d = say(d, id, r.int(2) === 0, r.pick(['week', 'review', 'practice', 'retry']), when, { pick: r.pick(['A', 'B', 'C', 'D', null]) });
      }
    }
  }
  return d;
}
const RUNS = 1500 * Number(process.env.CHAOS ?? 1);
const json = (d) => JSON.stringify(d);
// A few devices that began as copies of one document and went their own ways.
function randomFamily(r, n) {
  const root = randomDoc(r);
  return Array.from({ length: n }, () => {
    let d = root;
    for (let i = 0; i < 1 + r.int(3); i += 1) {
      const key = r.pick(['week-1', 'review']);
      const now = T0 + 10_000 + r.int(5) * 1000;
      d = r.int(5) === 0 ? clearAll(d, now) : pickInSitting(sitting(d, key) ? d : startSitting(d, key, { ids: IDS }, now), key, r.pick(IDS), r.pick(['A', 'B']), now);
      if (r.int(5) === 0) d = r.int(2) ? endSitting(d, key) : fileSitting(d, key);
    }
    return d;
  });
}
function forAll(name, body) {
  it(name, () => {
    for (let seed = 1; seed <= RUNS; seed += 1) {
      const r = rng(seed * 7919);
      try { body(r); } catch (err) { err.message = `seed ${seed}: ${err.message}`; throw err; }
    }
  });
}

describe('merge: the laws that make sync safe', () => {
  forAll('commutative: the order two copies meet in does not matter', (r) => {
    const [a, b] = [randomDoc(r), randomDoc(r)];
    expect(json(merge(a, b))).toBe(json(merge(b, a)));
  });

  forAll('associative: neither does the order three devices sync in', (r) => {
    const [a, b, c] = [randomDoc(r), randomDoc(r), randomDoc(r)];
    expect(json(merge(merge(a, b), c))).toBe(json(merge(a, merge(b, c))));
  });

  forAll('idempotent: syncing twice changes nothing', (r) => {
    const [a, b] = [randomDoc(r), randomDoc(r)];
    const m = merge(a, b);
    expect(json(merge(m, a))).toBe(json(m));
    expect(json(merge(m, m))).toBe(json(m));
  });

  forAll('the same holds for devices that share a history, in the same sitting', (r) => {
    const [a, b, c] = randomFamily(r, 3);
    expect(json(merge(a, b))).toBe(json(merge(b, a)));
    expect(json(merge(merge(a, b), c))).toBe(json(merge(a, merge(b, c))));
    expect(json(merge(merge(a, b), b))).toBe(json(merge(a, b)));
  });

  // What a page sends when it is put away (sync.js).
  forAll('what is new since a copy does the same as the whole document, wherever that copy has gone since', (r) => {
    const base = randomDoc(r);
    const doc = merge(base, randomDoc(r));
    const grown = merge(base, randomDoc(r));
    expect(json(merge(grown, since(doc, base)))).toBe(json(merge(grown, doc)));
    expect(isEmpty(since(doc, doc))).toBe(true);
  });

  forAll('a finished week is never lost and never gets worse, unless the student cleared it', (r) => {
    const [a, b] = [randomDoc(r), randomDoc(r)];
    const m = merge(a, b);
    for (const side of [a, b]) {
      for (const [week, list] of Object.entries(side.done)) {
        for (const rec of list.filter((x) => x.t > m.cleared.all)) {
          const kept = m.done[week]?.find((x) => x.at === rec.at && x.score === rec.score);
          expect(kept, `week ${week}`).toBeTruthy();
        }
      }
      if (side.cleared.all === m.cleared.all) {
        for (const [week, best] of Object.entries(progressOf(side))) {
          const now = bestAttempt(m, week);
          expect(now.score / now.total).toBeGreaterThanOrEqual(best.score / best.total);
          if (now.score / now.total === best.score / best.total) expect(now.at).toBeLessThanOrEqual(best.at);
        }
      }
    }
  });

  forAll('survives a trip through JSON and parseDoc unchanged', (r) => {
    const d = merge(randomDoc(r), randomDoc(r));
    expect(json(parseDoc(JSON.parse(json(d)), TERM))).toBe(json(d));
  });

  forAll('a change made after merging is never undone by merging an older copy again', (r) => {
    const [a, b] = [randomDoc(r), randomDoc(r)];
    const id = r.pick(IDS);
    // This device's clock may be a day behind the one that wrote the other copy.
    const now = T0 - r.int(2) * DAY;
    const m = setStar(setNote(merge(a, b), id, 'my newest note', now), id, true, now);
    const again = merge(merge(m, a), b);
    expect(again.notes[id].text).toBe('my newest note');
    expect(again.stars[id].on).toBe(true);
  });

  it('refuses to mix two terms', () => {
    expect(() => merge(emptyDoc('SP2027'), emptyDoc('FA2026'))).toThrow(/SP2027/);
  });
});

describe('attempts', () => {
  it('keeps every attempt and reports the best', () => {
    let d = addAttempt(emptyDoc(TERM), 1, { ...REC, score: 6 }, T0);
    d = addAttempt(d, 1, { ...REC, at: T0 + DAY, score: 9 }, T0 + DAY);
    d = addAttempt(d, 1, { ...REC, at: T0 + 2 * DAY, score: 7 }, T0 + 2 * DAY);
    expect(d.done[1].length).toBe(3);
    expect(bestAttempt(d, 1)).toMatchObject({ score: 9, at: T0 + DAY });
  });

  it('a tie keeps the date the score was first earned', () => {
    let d = addAttempt(emptyDoc(TERM), 1, REC, T0);
    d = addAttempt(d, 1, { ...REC, at: T0 + 60 * DAY }, T0 + 60 * DAY);
    expect(bestAttempt(d, 1).at).toBe(T0);
  });

  it('compares by share correct, so a week that gained a question ranks fairly', () => {
    let d = addAttempt(emptyDoc(TERM), 1, { ...REC, score: 9, total: 10 }, T0);
    d = addAttempt(d, 1, { ...REC, at: T0 + DAY, score: 9, total: 12 }, T0 + DAY);
    expect(bestAttempt(d, 1).total).toBe(10);
  });
});

describe('the review ladder', () => {
  const Q = 'w01-q01';

  it('a miss comes due the next morning, then 3 days on, then 7, then it is finished', () => {
    let d = say(emptyDoc(TERM), Q, false, 'week', local('2027-02-02T21:00:00'));
    expect(nextDueAt(d)).toBe(local('2027-02-03T04:00:00'));
    expect(dueIds(d, local('2027-02-02T23:59:00'))).toEqual([]);
    expect(dueIds(d, local('2027-02-03T07:30:00'))).toEqual([Q]); // the morning train, not 9 PM
    d = say(d, Q, true, 'review', local('2027-02-03T08:00:00'));
    expect(nextDueAt(d)).toBe(local('2027-02-06T04:00:00'));
    d = say(d, Q, true, 'review', local('2027-02-06T12:00:00'));
    expect(nextDueAt(d)).toBe(local('2027-02-13T04:00:00'));
    d = say(d, Q, true, 'review', local('2027-02-13T12:00:00'));
    expect(d.review[Q].idx).toBe(GRADUATED);
    expect(queuedIds(d)).toEqual([]);
    expect(nextDueAt(d)).toBeNull();
  });

  it('a session that runs past midnight still counts as the same evening', () => {
    expect(studyDay(local('2027-02-03T01:30:00'))).toBe('2027-02-02');
    expect(studyDay(local('2027-02-03T04:00:00'))).toBe('2027-02-03');
    expect(dueAt(0, local('2027-02-03T01:30:00'))).toBe(local('2027-02-03T04:00:00'));
  });

  it('keeps to 4 AM across the clock change', () => {
    expect(dueAt(2, local('2027-03-10T20:00:00'))).toBe(local('2027-03-17T04:00:00')); // DST starts Mar 14, 2027
  });

  it('a first-try success joins at the 7-day rung and needs one recall', () => {
    let d = say(emptyDoc(TERM), Q, true, 'week', T0);
    expect(nextDueAt(d)).toBe(local('2027-02-09T04:00:00'));
    d = say(d, Q, true, 'review', T0 + 7 * DAY);
    expect(queuedIds(d)).toEqual([]);
  });

  it('a review that would land after the test moves into the two days before it', () => {
    const test = local('2027-03-09T18:00:00');
    expect(dueAt(2, local('2027-03-01T20:00:00'), test)).toBe(local('2027-03-08T04:00:00')); // fits as it is
    expect(dueAt(2, local('2027-03-04T20:00:00'), test)).toBe(local('2027-03-07T04:00:00'));
    expect(dueAt(2, local('2027-03-08T20:00:00'), test)).toBe(local('2027-03-09T04:00:00')); // still today, before class
    expect(dueAt(2, local('2027-03-09T10:00:00'), test)).toBe(local('2027-03-16T04:00:00')); // test day: the normal schedule
    expect(dueAt(2, local('2027-04-01T10:00:00'), test)).toBe(local('2027-04-08T04:00:00')); // long past
  });

  it('retaking a week never moves an item up, and never re-queues a finished one', () => {
    let d = say(emptyDoc(TERM), Q, false, 'week', T0);
    d = say(d, Q, true, 'week', T0 + 1000);
    expect(d.review[Q].idx).toBe(0);
    d = say(emptyDoc(TERM), Q, true, 'week', T0);
    d = say(d, Q, true, 'review', T0 + 7 * DAY);
    d = say(d, Q, true, 'week', T0 + 8 * DAY);
    expect(queuedIds(d)).toEqual([]);
    d = say(d, Q, false, 'week', T0 + 9 * DAY);
    expect(dueIds(d, T0 + 10 * DAY)).toEqual([Q]);
  });

  it('a retry in the same sitting does not climb', () => {
    let d = say(emptyDoc(TERM), Q, false, 'review', T0, { pick: 'C' });
    d = say(d, Q, true, 'retry', T0 + 5000);
    expect(d.review[Q].idx).toBe(0);
    expect(d.seen[Q]).toEqual({ last: T0 + 5000, lastOk: true, wrong: [{ t: T0, pick: 'C' }] });
  });

  it('a practice test climbs only what was due', () => {
    let d = say(emptyDoc(TERM), Q, false, 'week', T0);
    expect(say(d, Q, true, 'practice', T0 + 1000).review[Q].idx).toBe(0);
    expect(say(d, Q, true, 'practice', T0 + DAY).review[Q].idx).toBe(1);
    d = say(d, Q, false, 'practice', T0 + 2 * DAY);
    expect(nextDueAt(d)).toBe(local('2027-02-05T04:00:00'));
  });

  it('"I guessed" sends a right answer back to the bottom rung and leaves the record alone', () => {
    let d = say(emptyDoc(TERM), Q, true, 'week', T0);
    d = recordGuess(d, Q, T0 + 1000);
    expect(d.review[Q].idx).toBe(0);
    expect(d.seen[Q].lastOk).toBe(true);
    expect(missedIds(d)).toEqual([]);
  });

  it('remembers the last two wrong answers, newest first', () => {
    let d = emptyDoc(TERM);
    for (const [i, pick] of ['A', 'B', 'C'].entries()) d = say(d, Q, false, 'review', T0 + i * DAY, { pick });
    expect(d.seen[Q].wrong.map((w) => w.pick)).toEqual(['C', 'B']);
    expect(missedIds(d)).toEqual([Q]);
  });

  it('a finished item stays finished when an older copy syncs', () => {
    const old = say(emptyDoc(TERM), Q, true, 'week', T0);
    const finished = say(old, Q, true, 'review', T0 + 7 * DAY);
    expect(queuedIds(merge(finished, old))).toEqual([]);
  });

  it('ignores questions that are no longer in the bank without forgetting them', () => {
    const d = say(emptyDoc(TERM), Q, false, 'week', T0);
    expect(dueIds(d, T0 + DAY, ['w02-q01'])).toEqual([]);
    expect(dueIds(d, T0 + DAY, [Q])).toEqual([Q]);
  });

  it('a review scheduled by a clock set a year ahead is due now, not next year', () => {
    const d = say(emptyDoc(TERM), Q, false, 'week', T0 + 365 * DAY);
    expect(dueIds(d, T0)).toEqual([Q]);
  });

  it('answers still register when this device clock has gone backwards', () => {
    let d = say(emptyDoc(TERM), Q, true, 'week', T0);
    d = say(d, Q, false, 'week', T0 - DAY);
    expect(d.seen[Q].lastOk).toBe(false);
    expect(d.review[Q].idx).toBe(0);
  });
});

describe('review days', () => {
  const ids = Array.from({ length: 8 }, (_, i) => `w01-q0${i + 1}`);
  const missed = () => ids.reduce((d, id) => say(d, id, false, 'week', T0), emptyDoc(TERM));

  it('counts a day with five due questions answered, or with the queue emptied', () => {
    const next = T0 + DAY;
    let d = missed();
    expect(reviewDays(d)).toEqual([]); // the weekly set itself is not a review
    for (const id of ids.slice(0, 4)) d = say(d, id, true, 'review', next);
    expect(reviewDays(d)).toEqual([]);
    d = say(d, ids[4], true, 'review', next);
    expect(reviewDays(d)).toEqual(['2027-02-03']);

    let one = say(emptyDoc(TERM), ids[0], false, 'week', T0);
    one = say(one, ids[0], true, 'review', next);
    expect(reviewDays(one)).toEqual(['2027-02-03']);
  });

  it('answering what was not due does not count', () => {
    let d = missed();
    for (const id of ids) d = say(d, id, true, 'practice', T0 + 1000);
    expect(reviewDays(d)).toEqual([]);
  });
});

describe('clearing', () => {
  const full = () => {
    let d = say(emptyDoc(TERM), 'w01-q01', false, 'week', T0);
    d = setNote(setStar(d, 'w01-q01', true, T0), 'w01-q01', 'why', T0);
    d = startSitting(d, 'week-2', { ids: ['w02-q01'] }, T0);
    d = setHanded(d, 1, 'W1 9/10', T0);
    d = say(d, 'w01-q01', false, 'review', T0 + DAY / 2, { pick: 'B' });
    return addTest(addAttempt(d, 1, REC, T0), { at: T0, score: 5, total: 10, label: 'Set 1' }, T0);
  };

  it('clearing the queue keeps everything else', () => {
    const d = clearReview(full(), T0 + 1000);
    expect(queuedIds(d)).toEqual([]);
    expect(progressOf(d)[1].score).toBe(9);
    expect(starredIds(d)).toEqual(['w01-q01']);
  });

  it('clearing everything reaches other devices, and does not come back from them', () => {
    const phone = full();
    const laptop = clearAll(phone, T0 + 1000);
    expect(isEmpty(laptop)).toBe(true);
    expect(isEmpty(merge(phone, laptop))).toBe(true);
  });

  it('work done after a clear is kept, even if the clear was made on a clock a day fast', () => {
    const cleared = clearAll(full(), T0 + DAY);
    let d = addAttempt(cleared, 2, { ...REC, at: T0 + 2000 }, T0 + 2000);
    d = say(d, 'w02-q01', false, 'week', T0 + 2000);
    const m = merge(d, full());
    expect(progressOf(m)[2].at).toBe(T0 + 2000);
    expect(progressOf(m)[1]).toBeUndefined();
    expect(queuedIds(m)).toEqual(['w02-q01']);
  });

  it('restoring a saved copy after a clear brings it all back', () => {
    const backup = full();
    const d = adopt(clearAll(backup, T0 + DAY), backup, T0 + DAY + 1000);
    expect(progressOf(d)[1]).toMatchObject({ at: T0, score: 9 });
    expect(queuedIds(d)).toEqual(['w01-q01']);
    expect(d.seen['w01-q01'].wrong.map((w) => w.pick)).toEqual(['B', null]);
    expect(starredIds(d)).toEqual(['w01-q01']);
    expect(d.handed[1].mark).toBe('W1 9/10');
    // …and stays back after meeting the device that cleared.
    const m = merge(d, clearAll(backup, T0 + DAY));
    expect(progressOf(m)[1].at).toBe(T0);
    expect(m.seen['w01-q01'].wrong.length).toBe(2);
    expect(parseDoc(JSON.parse(JSON.stringify(d)), TERM)).toEqual(d);
  });
});

describe('restoring (adopt)', () => {
  it('adds weeks without removing or lowering anything', () => {
    const mine = addAttempt(emptyDoc(TERM), 1, REC, T0);
    let theirs = addAttempt(emptyDoc(TERM), 1, { ...REC, at: T0 + 5, score: 4 }, T0);
    theirs = addAttempt(theirs, 3, { ...REC, at: T0 + 9 }, T0);
    const d = adopt(mine, theirs, T0 + DAY);
    expect(progressOf(d)[1].score).toBe(9);
    expect(progressOf(d)[3].at).toBe(T0 + 9);
  });

  it('keeps this device review schedule where both have one', () => {
    const mine = say(emptyDoc(TERM), 'w01-q01', false, 'week', T0 + DAY);
    const theirs = say(say(emptyDoc(TERM), 'w01-q01', true, 'week', T0), 'w01-q02', false, 'week', T0);
    const d = adopt(mine, theirs, T0 + 2 * DAY);
    expect(d.review['w01-q01'].idx).toBe(0);
    expect(queuedIds(d).sort()).toEqual(['w01-q01', 'w01-q02']);
  });

  it('refuses another term', () => {
    expect(() => adopt(emptyDoc('SP2027'), emptyDoc('FA2026'), T0)).toThrow(/FA2026/);
  });
});

describe('parseDoc', () => {
  const good = () => addAttempt(say(emptyDoc(TERM), 'w01-q01', false, 'week', T0), 1, REC, T0);

  it('rejects what is not a progress document for this term', () => {
    for (const bad of [null, 1, 'x', [], {}, { v: 2, term: TERM }, { v: 3 }, { v: 3, term: 'x' }]) expect(() => parseDoc(bad)).toThrow();
    expect(() => parseDoc(good(), 'FA2026')).toThrow(/SP2027/);
  });

  it('drops a damaged entry and keeps the rest', () => {
    const raw = JSON.parse(JSON.stringify(good()));
    raw.review['w01-q02'] = { idx: 'x' };
    raw.review['<script>'] = { idx: 0, due: 1, t: 1 };
    raw.done['2'] = [{ at: 'yesterday' }, null, { ...REC, score: 99 }, { ...REC }];
    raw.done.x = [REC];
    raw.stars = 7;
    raw.notes = { 'w01-q01': { text: 5, t: 1 } };
    raw.open = { 'week-1': { over: 5, starts: { 6: { nonsense: true }, x: {} } }, 'week-2': { starts: null } };
    raw.extra = 'ride along';
    const d = parseDoc(raw, TERM);
    expect(Object.keys(d.review)).toEqual(['w01-q01']);
    expect(d.done[2].length).toBe(1);
    expect(Object.keys(d.done)).toEqual(['1', '2']);
    expect(d.stars).toEqual({});
    expect(d.notes).toEqual({});
    expect(d.open).toEqual({ 'week-1': { over: 5, gone: [], starts: {} } });
    expect(d.extra).toBeUndefined();
  });

  it('has no room for a name, an email or a code', () => {
    const d = parseDoc({ ...good(), name: { value: 'Jordan', t: 1 }, email: 'j@example.edu', done: { 1: [{ ...REC, name: 'Jordan', code: '0WDFS4-DG9QGM', t: 1 }] } });
    expect(JSON.stringify(d)).not.toMatch(/Jordan|example\.edu|0WDFS4/);
  });

  it('is safe against prototype keys', () => {
    const raw = JSON.parse('{"v":3,"term":"SP2027","review":{"__proto__":{"idx":0,"due":1,"t":1}},"done":{"__proto__":[]}}');
    const d = parseDoc(raw);
    expect(Object.keys(d.review)).toEqual([]);
    expect({}.idx).toBeUndefined();
  });

  it('caps notes', () => {
    const d = parseDoc({ v: 3, term: TERM, notes: { 'w01-q01': { text: 'x'.repeat(5000), t: 1 } } });
    expect(d.notes['w01-q01'].text.length).toBe(NOTE_MAX);
  });
});

describe('sittings in progress', () => {
  const KEY = 'week-1';
  const Q = ['w01-q01', 'w01-q02', 'w01-q03'];
  const begin = () => startSitting(emptyDoc(TERM), KEY, { ids: Q, label: 'Week 1' }, T0);

  it('keeps first and second picks apart, and what is on screen', () => {
    let d = pickInSitting(begin(), KEY, Q[0], 'B', T0 + 1);
    expect(sitting(d, KEY)).toMatchObject({ picks: { [Q[0]]: 'B' }, again: {}, on: Q[0], label: 'Week 1' });
    d = moveOnInSitting(d, KEY, T0 + 2);
    expect(sitting(d, KEY).on).toBeNull();
    d = pickInSitting(d, KEY, Q[0], 'C', T0 + 3);
    expect(sitting(d, KEY)).toMatchObject({ picks: { [Q[0]]: 'B' }, again: { [Q[0]]: 'C' } });
    expect(parseDoc(JSON.parse(JSON.stringify(d)), TERM)).toEqual(d);
    expect(isEmpty(d)).toBe(false);
  });

  it('two tabs in one sitting add up', () => {
    const d = begin();
    const [x, y] = [pickInSitting(d, KEY, Q[0], 'A', T0 + 1), pickInSitting(d, KEY, Q[1], 'D', T0 + 2)];
    expect(sitting(merge(x, y), KEY).picks).toEqual({ [Q[0]]: 'A', [Q[1]]: 'D' });
  });

  it('an old tab cannot bring back what the student has put behind them', () => {
    const d = begin();
    const left = endSitting(d, KEY);
    const stale = pickInSitting(d, KEY, Q[0], 'A', T0 + 60_000);
    expect(sitting(merge(left, stale), KEY)).toBeNull();
    const next = startSitting(d, KEY, { ids: Q }, T0 + 5);
    expect(sitting(merge(next, stale), KEY).picks).toEqual({});
  });

  it('starting again always counts as newer, even on a slow clock', () => {
    const d = startSitting(endSitting(begin(), KEY), KEY, { ids: Q }, T0 - DAY);
    expect(sitting(merge(d, begin()), KEY)).toMatchObject({ at: T0 + 1 });
  });

  // answers(start time, 'AB'): a sitting begun then, with these answers to the first questions.
  const answers = (at, picks, { ids = Q, from = emptyDoc(TERM) } = {}) => [...picks]
    .reduce((d, pick, i) => pickInSitting(d, KEY, ids[i], pick, at + i + 1), startSitting(from, KEY, { ids }, at));

  it('the same week begun twice, before the devices heard of each other: every answer counts', () => {
    const phone = answers(T0, 'BC');
    const laptop = answers(T0 + DAY, 'A');
    const both = merge(phone, laptop);
    expect(sitting(both, KEY)).toMatchObject({ at: T0, picks: { [Q[0]]: 'B', [Q[1]]: 'C' } }); // on the first question, the first answer
    const third = merge(both, answers(T0 + 2 * DAY, 'DDD'));
    expect(sitting(third, KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C', [Q[2]]: 'D' });
    // Going on from there, on either device, keeps adding up.
    const [x, y] = [pickInSitting(both, KEY, Q[2], 'A', T0 + 3 * DAY), moveOnInSitting(both, KEY, T0 + 3 * DAY)];
    expect(sitting(merge(x, y), KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C', [Q[2]]: 'A' });
  });

  it('a week finished on one device leaves the half-done one on another alone, and the other way around', () => {
    const phone = fileSitting(answers(T0, 'BCD'), KEY);
    const laptop = answers(T0 + 60_000, 'A');
    const both = merge(phone, laptop);
    expect(sitting(both, KEY)).toMatchObject({ at: T0 + 60_000, filed: 0, picks: { [Q[0]]: 'A' } });
    // The phone still has its results on screen.
    expect(sitting(both, KEY, T0)).toMatchObject({ at: T0, filed: T0 + 3, picks: { [Q[2]]: 'D' } });
    // Finishing that one too leaves the latest.
    expect(sitting(fileSitting(both, KEY), KEY).at).toBe(T0 + 60_000);
  });

  it('a week that was wiped from the browser after it was finished, and begun anew, goes on', () => {
    const server = fileSitting(answers(T0, 'BCD'), KEY);
    const afresh = answers(T0 + DAY, 'AA');
    expect(sitting(merge(server, afresh), KEY).picks).toEqual({ [Q[0]]: 'A', [Q[1]]: 'A' });
  });

  it('of two practice tests with other questions, the one further along comes first, then the other', () => {
    const [long, short] = [answers(T0, 'AAA', { ids: ['w02-q01', 'w02-q02', 'w02-q03', 'w02-q04'] }), answers(T0 + DAY, 'B')];
    const both = merge(long, short);
    expect(sitting(both, KEY)).toMatchObject({ at: T0, ids: ['w02-q01', 'w02-q02', 'w02-q03', 'w02-q04'] });
    const later = fileSitting(both, KEY);
    expect(sitting(later, KEY)).toMatchObject({ at: T0 + DAY, picks: { [Q[0]]: 'B' } });
  });

  it('a second round after the first is a new start, for whoever knows of the first', () => {
    const first = fileSitting(answers(T0, 'BCD'), KEY);
    const [phone, laptop] = [answers(T0 + DAY, 'A', { from: first }), answers(T0 + DAY + 5000, 'CC', { from: first })];
    expect(sitting(phone, KEY).picks).toEqual({ [Q[0]]: 'A' });
    expect(sitting(merge(phone, laptop), KEY).picks).toEqual({ [Q[0]]: 'A', [Q[1]]: 'C' }); // one second round, on two devices
    expect(sitting(merge(phone, first), KEY, T0).picks).toEqual({ [Q[0]]: 'A' }); // the first is gone, though it was on screen
  });

  it('two devices that find the same week complete put the same on record', () => {
    const [phone, laptop] = [answers(T0, 'BC'), answers(T0 + 60_000, 'BCD')];
    const both = merge(phone, laptop);
    const [x, y] = [fileSitting(both, KEY), fileSitting(JSON.parse(JSON.stringify(both)), KEY)];
    expect(sitting(x, KEY)).toMatchObject({ at: T0, filed: T0 + 60_003, picks: { [Q[0]]: 'B', [Q[1]]: 'C', [Q[2]]: 'D' } });
    expect(x).toEqual(y);
    expect(fileSitting(x, KEY)).toEqual(x);
    // The laptop's answers are in that result: its own sitting isn't left over, whatever it still sends.
    const more = pickInSitting(laptop, KEY, Q[0], 'A', T0 + 90_000);
    expect(sitting(merge(x, more), KEY, T0 + 60_000)).toMatchObject({ at: T0, filed: T0 + 60_003 });
  });

  it('second tries go to the sitting on screen, not to one that has turned up since', () => {
    const both = merge(fileSitting(answers(T0, 'BCD'), KEY), answers(T0 + DAY, 'A'));
    const d = moveOnInSitting(pickInSitting(both, KEY, Q[1], 'A', T0 + 2 * DAY, T0), KEY, T0 + 2 * DAY + 1, T0);
    expect(sitting(d, KEY, T0)).toMatchObject({ again: { [Q[1]]: 'A' }, on: null });
    expect(sitting(d, KEY)).toMatchObject({ at: T0 + DAY, picks: { [Q[0]]: 'A' }, again: {} });
  });

  forAll('no answer given in an unfinished sitting disappears when copies meet', (r) => {
    const docs = randomFamily(r, 3);
    const m = docs.reduce(merge);
    for (const [key, page] of docs.flatMap((d) => Object.entries(d.open))) {
      const now = m.open[key];
      for (const [at, was] of Object.entries(page.starts)) {
        if (Number(at) <= Math.max(now?.over ?? 0, m.cleared.all) || now.gone.includes(Number(at))) continue; // put behind, or cleared
        for (const id of Object.keys(was.picks)) expect(now.starts[at].picks[id], `${key} ${id}`).toBeTruthy();
      }
      const s = sitting(m, key);
      if (s && !s.filed) for (const x of Object.values(now.starts)) if (!x.filed) for (const id of Object.keys(x.picks)) expect(s.picks[id]).toBeTruthy();
    }
  });

  it('a restored copy brings a half-done week back, also after a clear', () => {
    const copy = answers(T0, 'BC');
    expect(sitting(adopt(emptyDoc(TERM), copy, T0 + DAY), KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C' });
    const back = adopt(clearAll(copy, T0 + DAY), copy, T0 + DAY + 1);
    expect(sitting(back, KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C' });
    expect(sitting(merge(back, clearAll(copy, T0 + DAY)), KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C' });
    // One that was put behind since stays there.
    expect(sitting(adopt(endSitting(copy, KEY), copy, T0 + DAY), KEY)).toBeNull();
  });

  it('drops picks for unknown questions and invalid letters', () => {
    const raw = JSON.parse(JSON.stringify(begin()));
    raw.open[KEY].starts[T0] = { t: T0, ids: [Q[0], Q[0], 'nope'], picks: { [Q[0]]: 'E', 'w09-q09': 'A' }, on: 'w09-q09' };
    expect(sitting(parseDoc(raw), KEY)).toMatchObject({ ids: [Q[0]], picks: {}, on: null });
  });
});

describe('same', () => {
  it('ignores key order and dead entries', () => {
    const a = say(say(emptyDoc(TERM), 'w01-q01', true, 'week', T0), 'w01-q02', true, 'week', T0);
    const b = say(say(emptyDoc(TERM), 'w01-q02', true, 'week', T0), 'w01-q01', true, 'week', T0);
    expect(same(a, b)).toBe(true);
    expect(same(a, setStar(a, 'w01-q01', true, T0))).toBe(false);
  });
});
