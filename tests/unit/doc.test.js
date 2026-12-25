import { describe, it, expect } from 'vitest';
import {
  addAttempt, addTest, adopt, bestAttempt, clearedIds, clearReview, contains, dueAt, dueIds, emptyDoc, fileSitting,
  GRADUATED, isEmpty, keepKey, lastFinished, merge, missedIds, moveOnInSitting, nextDueAt, noteIds, noteOf, noteParts, parseDoc, pickInSitting, progressOf,
  queuedIds, recordAnswer, recordGuess, reviewDays, same, setHanded, setNote, setStar, since, sitting, starredIds,
  startSitting, studyDay, unclearReview,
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
        d = addAttempt(d, r.pick([1, 2]), { at: now, score: r.int(total + 1), total });
        break;
      }
      case 3: d = r.int(3) ? addTest(d, { at: now, score: 1, total: 2, label: r.pick(['Set 1', 'Set 2']) }) : keepKey(d, r.pick(['0a1b2c3d4e5f', 'ffffffffffff'])); break;
      case 4: d = setStar(d, id, r.int(2) === 0, now); break;
      // Written at once, or typed on in the same text.
      case 5: d = setNote(d, id, r.pick(['because', 'cost', '']), now, r.int(3) ? {} : { at: r.pick(noteParts(d, id)), over: [] }); break;
      case 6: {
        const key = r.pick(['week-1', 'review']);
        const start = (x) => startSitting(x, key, { ids: r.pick([IDS, IDS, IDS.slice(1)]) }, now);
        if (r.int(3) === 0) d = start(d);
        for (let k = r.int(4); k > 0; k -= 1) d = pickInSitting(d, key, r.pick(sitting(d, key)?.ids ?? IDS), r.pick(['A', 'B', 'C']), now);
        if (r.int(4) === 0) d = r.pick([start, (x) => fileSitting(x, key, now), (x) => moveOnInSitting(x, key, now)])(d);
        break;
      }
      case 7: if (r.int(3) === 0) d = clearReview(d, now); else d = setHanded(d, r.pick([1, 2]), r.pick(['a', 'b', null]), now); break;
      case 8: if (r.int(5) === 0) d = unclearReview(d, now); else d = recordGuess(d, id, now); break;
      default: {
        // Some answers come days later, so that due items and review days happen too.
        const when = now + r.pick([0, 0, DAY, 2 * DAY, 8 * DAY]);
        d = say(d, id, r.int(2) === 0, r.pick(['week', 'review', 'practice', 'retry']), when, { pick: r.pick(['A', 'B', 'C', 'D', null]) });
      }
    }
  }
  return d;
}
const CHAOS = Number(process.env.CHAOS ?? 1);
const RUNS = 1500 * CHAOS;
const json = (d) => JSON.stringify(d);
// A few devices that began as copies of one document and went their own ways.
function randomFamily(r, n) {
  const root = randomDoc(r);
  return Array.from({ length: n }, () => {
    let d = root;
    for (let i = 0; i < 1 + r.int(3); i += 1) {
      const key = r.pick(['week-1', 'review']);
      const now = T0 + 10_000 + r.int(5) * 1000;
      if (!sitting(d, key)) d = startSitting(d, key, { ids: IDS }, now);
      d = pickInSitting(d, key, r.pick(sitting(d, key).ids), r.pick(['A', 'B']), now);
      if (r.int(5) === 0) d = r.int(2) ? startSitting(d, key, { ids: IDS }, now) : fileSitting(d, key, now);
    }
    return d;
  });
}
function forAll(name, body) {
  it(name, { timeout: 15_000 * CHAOS }, () => {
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

  forAll('nothing that is in one of the copies is missing afterwards, whatever the clocks said', (r) => {
    const [a, b] = [randomDoc(r), randomDoc(r)];
    const m = merge(a, b);
    expect([contains(m, a), contains(m, b), contains(a, m)]).toEqual([true, true, same(a, m)]);
    for (const side of [a, b]) {
      for (const part of ['tests', 'review', 'seen', 'days', 'stars', 'notes', 'handed', 'open', 'keys']) {
        for (const key of Object.keys(side[part])) expect(m[part][key], `${part} ${key}`).toBeTruthy();
      }
      for (const [week, list] of Object.entries(side.done)) for (const x of list) expect(m.done[week], `week ${week}`).toContainEqual(x);
      for (const [key, { starts }] of Object.entries(side.open)) {
        for (const at of Object.keys(starts)) expect(m.open[key].starts[at] ?? m.open[key].gone.includes(Number(at)), `${key} ${at}`).toBeTruthy();
      }
      // Nor does a week get worse, or a day of review stop counting.
      for (const [week, best] of Object.entries(progressOf(side))) {
        const now = bestAttempt(m, week);
        expect(now.score / now.total).toBeGreaterThanOrEqual(best.score / best.total);
        if (now.score / now.total === best.score / best.total) expect(now.at).toBeLessThanOrEqual(best.at);
      }
      expect(reviewDays(m)).toEqual(expect.arrayContaining(reviewDays(side)));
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
    expect(noteOf(again, id)).toBe('my newest note');
    expect(again.stars[id].on).toBe(true);
  });

  it('refuses to mix two terms', () => {
    expect(() => merge(emptyDoc('SP2027'), emptyDoc('FA2026'))).toThrow(/SP2027/);
  });
});

describe('attempts', () => {
  it('keeps every attempt and reports the best', () => {
    let d = addAttempt(emptyDoc(TERM), 1, { ...REC, score: 6 });
    d = addAttempt(d, 1, { ...REC, at: T0 + DAY, score: 9 });
    d = addAttempt(d, 1, { ...REC, at: T0 + 2 * DAY, score: 7 });
    expect(d.done[1].length).toBe(3);
    expect(bestAttempt(d, 1)).toMatchObject({ score: 9, at: T0 + DAY });
  });

  it('a tie keeps the date the score was first earned', () => {
    let d = addAttempt(emptyDoc(TERM), 1, REC);
    d = addAttempt(d, 1, { ...REC, at: T0 + 60 * DAY });
    expect(bestAttempt(d, 1).at).toBe(T0);
  });

  it('compares by share correct, so a week that gained a question ranks fairly', () => {
    let d = addAttempt(emptyDoc(TERM), 1, { ...REC, score: 9, total: 10 });
    d = addAttempt(d, 1, { ...REC, at: T0 + DAY, score: 9, total: 12 });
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

describe('notes', () => {
  const Q = 'w01-q01';
  const write = (d, text, now, place) => setNote(d, Q, text, now, place);
  const first = () => write(emptyDoc(TERM), 'cost', T0);

  it('a new text takes the place of the old one, on every device', () => {
    const d = write(first(), 'cost, and focus', T0 + 1000);
    expect(noteOf(d, Q)).toBe('cost, and focus');
    expect(noteOf(merge(d, first()), Q)).toBe('cost, and focus');
    const emptied = write(d, '  ', T0 + 2000);
    expect([noteOf(emptied, Q), noteIds(emptied)]).toEqual(['', []]);
    expect(noteOf(merge(emptied, d), Q)).toBe('');
    expect(noteOf(write(emptied, 'again', T0 + 3000), Q)).toBe('again');
  });

  it('two that were written before the devices heard of each other are both there', () => {
    const [phone, laptop] = [write(first(), 'on the phone', T0 + 1000), write(first(), 'on the laptop', T0 + 9000)];
    const both = merge(phone, laptop);
    expect(noteOf(both, Q)).toBe('on the phone\n\non the laptop');
    expect(parseDoc(JSON.parse(json(both)), TERM)).toEqual(both);
    // Until the student has made one of them, having seen both. The same text twice is one.
    const one = write(both, 'on both', T0 + 10_000);
    expect(noteOf(merge(merge(one, phone), laptop), Q)).toBe('on both');
    expect(noteOf(merge(write(first(), 'same', T0 + 1), write(first(), 'same', T0 + 2)), Q)).toBe('same');
    // Emptied on one, changed on the other: the change stays.
    expect(noteOf(merge(write(first(), '', T0 + 9000), phone), Q)).toBe('on the phone');
  });

  it('a page left open replaces what it showed, and not what has been written elsewhere since', () => {
    const over = noteParts(first(), Q); // what the page shows
    const since_ = write(first(), 'from class', T0 + 5000);
    const d = write(since_, 'typed later', T0 + 9000, { over });
    expect(noteOf(d, Q)).toBe('from class\n\ntyped later');
  });

  it('typing on is still the same text, and leaves nothing behind', () => {
    let d = write(first(), 'on', T0 + 1000);
    const [at] = Object.keys(noteParts(d, Q));
    for (const [i, text] of ['one', 'one and', 'one and two'].entries()) d = write(d, text, T0 + 2000 + i, { at, over: {} });
    expect(noteOf(d, Q)).toBe('one and two');
    expect(Object.keys(d.notes[Q].gone).length).toBe(1);
    expect(noteOf(merge(d, write(first(), 'on', T0 + 1000)), Q)).toBe('one and two');
    // Unless the student has put it behind them on another device meanwhile: then it is a new one, next to that.
    const other = write(d, 'rewritten', T0 + 60_000);
    expect(noteOf(write(other, 'one and two, three', T0 + 61_000, { at, over: {} }), Q)).toBe('rewritten\n\none and two, three');
  });

  it('what is typed on, after another device has seen a part of it and replaced that, stays', () => {
    const laptop = write(emptyDoc(TERM), 'cost', T0);
    const [at] = Object.keys(noteParts(laptop, Q));
    const phone = write(laptop, 'focus', T0 + 60_000);
    // The laptop hasn't heard of the phone, and its clock is a minute behind.
    const typedOn = write(laptop, 'cost, as in the case', T0 + 1000, { at, over: {} });
    const both = merge(phone, typedOn);
    expect(noteOf(both, Q)).toBe('cost, as in the case\n\nfocus');
    expect(parseDoc(JSON.parse(json(both)), TERM)).toEqual(both);
    // Two tabs, where one has shown an earlier state of what the other is typing.
    expect(noteOf(write(typedOn, 'cost?', T0 + 9000, { over: noteParts(laptop, Q) }), Q)).toBe('cost, as in the case\n\ncost?');
    // Once the student has seen it, it can be replaced.
    const one = write(both, 'cost and focus', T0 + 90_000);
    expect(noteOf(merge(merge(one, typedOn), phone), Q)).toBe('cost and focus');
  });

  it('without a change, nothing is written', () => {
    const d = first();
    for (const place of [{}, { at: Object.keys(noteParts(d, Q))[0], over: {} }, { over: noteParts(d, Q) }]) expect(write(d, ' cost ', T0 + 1000, place)).toBe(d);
    expect(write(emptyDoc(TERM), '', T0)).toEqual(emptyDoc(TERM));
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

  it('goes on counting when another device has done less that day', () => {
    const next = T0 + DAY;
    const laptop = ids.slice(0, 5).reduce((d, id) => say(d, id, true, 'review', next), missed());
    const phone = say(missed(), ids[7], true, 'review', next + 60_000);
    expect(reviewDays(phone)).toEqual([]);
    expect(reviewDays(merge(laptop, phone))).toEqual(['2027-02-03']);
  });

  it('answering what was not due does not count', () => {
    let d = missed();
    for (const id of ids) d = say(d, id, true, 'practice', T0 + 1000);
    expect(reviewDays(d)).toEqual([]);
  });
});

describe('clearing the review list', () => {
  const Q = 'w01-q01';
  const full = () => {
    const d = setNote(setStar(say(emptyDoc(TERM), Q, false, 'week', T0), Q, true, T0), Q, 'why', T0);
    return addAttempt(say(d, 'w01-q02', true, 'week', T0), 1, REC);
  };

  it('empties it, on every device, and touches nothing else', () => {
    const d = clearReview(full(), T0 + 1000);
    expect([queuedIds(d), clearedIds(d)]).toEqual([[], [Q, 'w01-q02']]);
    expect(queuedIds(merge(full(), d))).toEqual([]);
    expect({ ...d, review: 0 }).toEqual({ ...full(), review: 0 });
    expect(parseDoc(JSON.parse(json(d)), TERM)).toEqual(d);
  });

  it('leaves alone what this device has not heard of, however wrong its clock is', () => {
    const phone = say(emptyDoc(TERM), 'w02-q01', false, 'week', T0 + 60_000);
    const laptop = clearReview(full(), T0 + 365 * DAY);
    expect(queuedIds(merge(phone, laptop))).toEqual(['w02-q01']);
  });

  it('can be undone, each question where it was', () => {
    const before = full();
    const d = unclearReview(clearReview(before, T0 + 1000), T0 + 2000);
    expect(queuedIds(d)).toEqual(queuedIds(before));
    expect(nextDueAt(d)).toBe(nextDueAt(before));
    expect(clearedIds(d)).toEqual([]);
    expect(queuedIds(merge(d, clearReview(before, T0 + 1000)))).toEqual(queuedIds(before));
  });

  it('holds until a question is answered again', () => {
    const d = clearReview(full(), T0 + 1000);
    expect(queuedIds(say(d, Q, true, 'week', T0 + DAY))).toEqual([Q]);
    expect(queuedIds(say(d, Q, false, 'practice', T0 + DAY))).toEqual([Q]);
    expect(queuedIds(say(d, Q, true, 'practice', T0 + DAY))).toEqual([]);
    expect(queuedIds(recordGuess(d, Q, T0 + DAY))).toEqual([Q]);
  });

  it('is not the same as having finished with a question', () => {
    let d = say(emptyDoc(TERM), Q, true, 'week', T0);
    d = say(d, Q, true, 'review', T0 + 7 * DAY);
    expect(clearedIds(clearReview(d, T0 + 8 * DAY))).toEqual([]);
  });
});

describe('adding a copy (adopt)', () => {
  const Q = 'w01-q01';

  it('adds weeks without removing or lowering anything', () => {
    const mine = addAttempt(emptyDoc(TERM), 1, REC);
    let theirs = addAttempt(emptyDoc(TERM), 1, { ...REC, at: T0 + 5, score: 4 });
    theirs = addAttempt(theirs, 3, { ...REC, at: T0 + 9 });
    const d = adopt(mine, theirs, T0 + DAY);
    expect(progressOf(d)[1].score).toBe(9);
    expect(progressOf(d)[3].at).toBe(T0 + 9);
  });

  it('keeps the later review schedule where both have one', () => {
    const mine = say(emptyDoc(TERM), Q, false, 'week', T0 + DAY);
    const theirs = say(say(emptyDoc(TERM), Q, true, 'week', T0), 'w01-q02', false, 'week', T0);
    const d = adopt(mine, theirs, T0 + 2 * DAY);
    expect(d.review[Q].idx).toBe(0);
    expect(queuedIds(d).sort()).toEqual([Q, 'w01-q02']);
  });

  it('brings back what was taken away since, and keeps what was written since', () => {
    const copy = setNote(setNote(setStar(say(emptyDoc(TERM), Q, false, 'week', T0), Q, true, T0), Q, 'why', T0), 'w01-q02', 'old', T0);
    let d = setNote(setStar(clearReview(copy, T0 + DAY), Q, false, T0 + DAY), Q, '', T0 + DAY);
    d = setNote(d, 'w01-q02', 'new', T0 + DAY);
    const back = adopt(d, copy, T0 + 2 * DAY);
    expect([queuedIds(back), starredIds(back), noteOf(back, Q), noteOf(back, 'w01-q02')]).toEqual([[Q], [Q], 'why', 'new']);
    // …and that also holds for the device on which it was taken away.
    expect(merge(d, back)).toEqual(back);
    expect(parseDoc(JSON.parse(json(back)), TERM)).toEqual(back);
  });

  forAll('has everything that was in either', (r) => {
    const [mine, copy] = [randomDoc(r), randomDoc(r)];
    const d = adopt(mine, copy, T0 + 30 * DAY);
    expect(starredIds(d).sort()).toEqual([...new Set([...starredIds(mine), ...starredIds(copy)])].sort());
    for (const side of [mine, copy]) {
      for (const id of noteIds(side)) expect(noteOf(d, id)).toBeTruthy();
      for (const [week, list] of Object.entries(side.done)) for (const x of list) expect(d.done[week]).toContainEqual(x);
    }
    expect(json(adopt(d, copy, T0 + 31 * DAY))).toBe(json(d)); // twice changes nothing
  });

  it('refuses another term', () => {
    expect(() => adopt(emptyDoc('SP2027'), emptyDoc('FA2026'), T0)).toThrow(/FA2026/);
  });
});

describe('parseDoc', () => {
  const good = () => addAttempt(say(emptyDoc(TERM), 'w01-q01', false, 'week', T0), 1, REC);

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
    raw.notes = { 'w01-q01': { gone: {}, texts: { 7: { text: 5, t: 7 }, 8: null } }, 'w01-q02': { gone: { x: 1, 2: 'x', 3: 5 }, texts: { 3: { text: 'gone', t: 5 }, 4: { text: 'fine', t: 4 } } }, 'w01-q03': 'x' };
    raw.open = { 'week-1': { gone: [5, 'x'], starts: { 6: { nonsense: true }, x: {} } }, 'week-2': { starts: null }, constructor: { gone: [5] } };
    raw.extra = 'ride along';
    const d = parseDoc(raw, TERM);
    expect(Object.keys(d.review)).toEqual(['w01-q01']);
    expect(d.done[2].length).toBe(1);
    expect(Object.keys(d.done)).toEqual(['1', '2']);
    expect(d.stars).toEqual({});
    expect(d.notes).toEqual({ 'w01-q02': { gone: { 3: 5 }, texts: { 4: { text: 'fine', t: 4 } } } });
    expect(d.open).toEqual({ 'week-1': { gone: [5], starts: {} }, 'week-2': { gone: [], starts: {} } });
    expect(d.extra).toBeUndefined();
  });

  it('has no room for a name, an email or a code', () => {
    const d = parseDoc({
      ...good(), name: { value: 'Jordan', t: 1 }, email: 'j@example.edu', done: { 1: [{ ...REC, name: 'Jordan', code: '0WDFS4-DG9QGM', t: 1 }] },
      keys: { 'Jordan Rivera': { kept: true }, '7K3M9QX2ABCDEFGH1234': { kept: true }, '0a1b2c3d4e5f': { kept: true, key: '7K3M9QX2ABCDEFGH1234' } },
    });
    expect(JSON.stringify(d)).not.toMatch(/Jordan|example\.edu|0WDFS4|7K3M/);
    expect(d.keys).toEqual({ '0a1b2c3d4e5f': { kept: true } });
  });

  it('keeps in mind which texts of a note were put behind, also if none is left', () => {
    const note = (gone, texts = {}) => parseDoc({ ...emptyDoc(TERM), notes: { 'w01-q01': { gone, texts } } });
    const [behind, old] = [note({ 5: 9 }), note({}, { 5: { text: 'old', t: 9 } })];
    expect(noteOf(merge(behind, old), 'w01-q01')).toBe('');
    expect(note({ 5: 0 }).notes).toEqual({}); // no moment at all
  });

  it('is safe against prototype keys', () => {
    const raw = JSON.parse('{"v":3,"term":"SP2027","review":{"__proto__":{"idx":0,"due":1,"t":1}},"done":{"__proto__":[]}}');
    const d = parseDoc(raw);
    expect(Object.keys(d.review)).toEqual([]);
    expect({}.idx).toBeUndefined();
  });

  it('caps notes, far above what can be typed', () => {
    const d = parseDoc({ v: 3, term: TERM, notes: { 'w01-q01': { gone: {}, texts: { 1: { text: 'x'.repeat(50_000), t: 1 } } } } });
    expect(noteOf(d, 'w01-q01').length).toBe(20_000);
  });
});

describe('sittings in progress', () => {
  const KEY = 'week-1';
  const Q = ['w01-q01', 'w01-q02', 'w01-q03'];
  const begin = () => startSitting(emptyDoc(TERM), KEY, { ids: Q }, T0);

  it('keeps first and second picks apart, and what is on screen', () => {
    let d = pickInSitting(begin(), KEY, Q[0], 'B', T0 + 1);
    expect(sitting(d, KEY)).toMatchObject({ picks: { [Q[0]]: 'B' }, again: {}, on: Q[0] });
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
    const stale = pickInSitting(d, KEY, Q[0], 'A', T0 + 60_000);
    const next = startSitting(d, KEY, { ids: Q }, T0 + 5);
    expect(sitting(merge(next, stale), KEY)).toMatchObject({ at: T0 + 5, picks: {} });
  });

  it('starting again is a new one also in the same millisecond, or on a clock that has gone back', () => {
    const again = startSitting(begin(), KEY, { ids: Q }, T0);
    expect(sitting(merge(again, begin()), KEY).at).toBe(T0 + 1);
    const back = pickInSitting(startSitting(begin(), KEY, { ids: Q }, T0 - DAY), KEY, Q[1], 'C', T0 - DAY + 1);
    expect(sitting(merge(back, begin()), KEY)).toMatchObject({ at: T0 - DAY, picks: { [Q[1]]: 'C' } });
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
    const phone = fileSitting(answers(T0, 'BCD'), KEY, T0 + 9);
    const laptop = answers(T0 + 60_000, 'A');
    const both = merge(phone, laptop);
    expect(sitting(both, KEY)).toMatchObject({ at: T0 + 60_000, filed: 0, picks: { [Q[0]]: 'A' } });
    // The phone still has its results on screen.
    expect(sitting(both, KEY, T0)).toMatchObject({ at: T0, filed: T0 + 3, picks: { [Q[2]]: 'D' } });
    expect(lastFinished(both, KEY).at).toBe(T0);
    // Finishing that one too leaves the latest.
    expect(sitting(fileSitting(both, KEY, T0 + DAY), KEY).at).toBe(T0 + 60_000);
  });

  it('a week that was wiped from the browser after it was finished, and begun anew, goes on', () => {
    const server = fileSitting(answers(T0, 'BCD'), KEY, T0 + 9);
    const afresh = answers(T0 + DAY, 'AA');
    expect(sitting(merge(server, afresh), KEY).picks).toEqual({ [Q[0]]: 'A', [Q[1]]: 'A' });
  });

  it('starting again on one device leaves alone what was begun on another, which this one has never heard of', () => {
    const phone = answers(T0, 'BC'); // in a tunnel
    const done = fileSitting(answers(T0 + 60_000, 'BCD'), KEY, T0 + 60_009);
    const again = answers(T0 + 120_000, 'A', { from: done });
    const both = merge(phone, again);
    expect(sitting(both, KEY, T0).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C' });
    expect(sitting(both, KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C' });
    // Nor does it matter if the laptop's clock was a year ahead when it finished.
    const ahead = answers(T0 + 120_000, 'A', { from: fileSitting(answers(T0 + 365 * DAY, 'BCD'), KEY, T0 + 365 * DAY) });
    expect(sitting(merge(phone, ahead), KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C' });
  });

  it('of two practice tests with other questions, the one on screen stays, else the one used last; then the other', () => {
    const other = ['w02-q01', 'w02-q02', 'w02-q03', 'w02-q04'];
    const both = merge(answers(T0, 'AAA', { ids: other }), answers(T0 + DAY, 'B'));
    expect(sitting(both, KEY)).toMatchObject({ at: T0 + DAY, picks: { [Q[0]]: 'B' } });
    expect(sitting(both, KEY, T0)).toMatchObject({ at: T0, ids: other });
    // With a result for one, or after starting over in it, the other still waits.
    expect(sitting(fileSitting(both, KEY, T0 + 2 * DAY, T0 + DAY), KEY)).toMatchObject({ at: T0, ids: other });
    const over = startSitting(both, KEY, { ids: Q }, T0 + 2 * DAY, T0);
    expect(Object.keys(over.open[KEY].starts).map(Number)).toEqual([T0 + DAY, T0 + 2 * DAY]);
  });

  it('in a week, answers count also if a question was added or taken out before it was begun on the other device', () => {
    const phone = answers(T0, 'BC');
    const laptop = answers(T0 + DAY, 'D', { ids: [Q[2], Q[1]] }); // without the first one
    expect(sitting(merge(phone, laptop), KEY)).toMatchObject({ at: T0 + DAY, picks: { [Q[1]]: 'C', [Q[2]]: 'D' } });
    expect(sitting(merge(phone, laptop), KEY, T0).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C', [Q[2]]: 'D' });
    // Once it has its result, nothing is left over that would look like a new try.
    expect(sitting(fileSitting(merge(phone, laptop), KEY, T0 + 2 * DAY, T0), KEY)).toMatchObject({ at: T0, filed: T0 + DAY + 1 });
  });

  it('two practice tests that share a question keep their answers, and their results, apart', () => {
    const [mine, theirs] = [[Q[0], Q[1]], [Q[1], Q[2]]];
    const test = (ids, picks, at) => [...picks].reduce((d, pick, i) => pickInSitting(d, 'test-1', ids[i], pick, at + i + 1), startSitting(emptyDoc(TERM), 'test-1', { ids, atEnd: true }, at));
    const both = merge(test(mine, 'A', T0), test(theirs, 'BC', T0 + DAY));
    expect(sitting(both, 'test-1', T0).picks).toEqual({ [Q[0]]: 'A' });
    expect(sitting(both, 'test-1', T0 + DAY).picks).toEqual({ [Q[1]]: 'B', [Q[2]]: 'C' });
    // Finishing one leaves the other as it was.
    const filed = fileSitting(pickInSitting(both, 'test-1', Q[1], 'D', T0 + 2 * DAY, T0), 'test-1', T0 + 2 * DAY, T0);
    expect(sitting(filed, 'test-1')).toMatchObject({ at: T0 + DAY, filed: 0, picks: { [Q[1]]: 'B', [Q[2]]: 'C' } });
    const [few, more] = [test(theirs, 'B', T0 + DAY), test(mine, 'AD', T0)]; // all of `few` is in `mine`, too
    expect(sitting(fileSitting(merge(few, more), 'test-1', T0 + 2 * DAY, T0), 'test-1')).toMatchObject({ at: T0 + DAY, picks: { [Q[1]]: 'B' } });
    // The same test, begun as one and gone on with on two devices, adds up like a week.
    const one = test(mine, 'A', T0);
    const [x, y] = [pickInSitting(one, 'test-1', Q[1], 'B', T0 + 50), one];
    expect(sitting(merge(x, y), 'test-1').picks).toEqual({ [Q[0]]: 'A', [Q[1]]: 'B' });
  });

  it('a second round after the first is a new start, for whoever knows of the first', () => {
    const first = fileSitting(answers(T0, 'BCD'), KEY, T0 + 9);
    const [phone, laptop] = [answers(T0 + DAY, 'A', { from: first }), answers(T0 + DAY + 5000, 'CC', { from: first })];
    expect(sitting(phone, KEY).picks).toEqual({ [Q[0]]: 'A' });
    expect(sitting(merge(phone, laptop), KEY).picks).toEqual({ [Q[0]]: 'A', [Q[1]]: 'C' }); // one second round, on two devices
    expect(sitting(merge(phone, first), KEY, T0).picks).toEqual({ [Q[0]]: 'A' }); // the first is gone, though it was on screen
  });

  it('two devices that find the same week complete put the same on record', () => {
    const [phone, laptop] = [answers(T0, 'BC'), answers(T0 + 60_000, 'BCD')];
    const both = merge(phone, laptop);
    const [x, y] = [fileSitting(both, KEY, T0 + DAY), fileSitting(JSON.parse(JSON.stringify(both)), KEY, T0 + 2 * DAY)];
    expect(sitting(x, KEY)).toMatchObject({ at: T0, filed: T0 + 60_003, picks: { [Q[0]]: 'B', [Q[1]]: 'C', [Q[2]]: 'D' } });
    expect(x).toEqual(y);
    expect(fileSitting(x, KEY, T0 + 3 * DAY)).toEqual(x);
    // The laptop's answers are in that result: its own sitting isn't left over, whatever it still sends.
    const more = pickInSitting(laptop, KEY, Q[0], 'A', T0 + 90_000);
    expect(sitting(merge(x, more), KEY, T0 + 60_000)).toMatchObject({ at: T0, filed: T0 + 60_003 });
  });

  it('a result is never dated in the future, though the clock was ahead when the week was begun', () => {
    const d = pickInSitting(answers(T0 + DAY, 'BC'), KEY, Q[2], 'D', T0);
    expect(sitting(d, KEY).t).toBeGreaterThan(T0 + DAY);
    expect(sitting(fileSitting(d, KEY, T0), KEY).filed).toBe(T0);
  });

  it('an explanation that is open on the laptop does not come up on the phone', () => {
    const phone = moveOnInSitting(answers(T0, 'BC'), KEY, T0 + 10);
    const laptop = answers(T0 + 60_000, 'A');
    expect(sitting(laptop, KEY).on).toBe(Q[0]);
    expect(sitting(merge(phone, laptop), KEY)).toMatchObject({ at: T0, on: null });
    expect(sitting(merge(phone, laptop), KEY, T0)).toMatchObject({ at: T0, on: null });
  });

  it('second tries go to the sitting on screen, not to one that has turned up since', () => {
    const both = merge(fileSitting(answers(T0, 'BCD'), KEY, T0 + 9), answers(T0 + DAY, 'A'));
    const d = moveOnInSitting(pickInSitting(both, KEY, Q[1], 'A', T0 + 2 * DAY, T0), KEY, T0 + 2 * DAY + 1, T0);
    expect(sitting(d, KEY, T0)).toMatchObject({ again: { [Q[1]]: 'A' }, on: null });
    expect(sitting(d, KEY)).toMatchObject({ at: T0 + DAY, picks: { [Q[0]]: 'A' }, again: {} });
  });

  it('nothing that is behind comes back, however often a week is taken', () => {
    let d = emptyDoc(TERM);
    const all = [];
    for (let i = 0; i < 150; i += 1) {
      d = answers(T0 + i * DAY, 'BCD', { from: d });
      all.push(d);
      d = fileSitting(d, KEY, T0 + i * DAY + 9);
    }
    for (const old of all.slice(0, -1)) expect(merge(d, old)).toEqual(d);
  });

  forAll('no answer given in an unfinished sitting disappears when copies meet', (r) => {
    const docs = randomFamily(r, 3);
    const m = docs.reduce(merge);
    for (const [key, page] of docs.flatMap((d) => Object.entries(d.open))) {
      const now = m.open[key];
      for (const [at, was] of Object.entries(page.starts)) {
        if (now.gone.includes(Number(at))) continue; // put behind
        for (const id of Object.keys(was.picks)) expect(now.starts[at].picks[id], `${key} ${id}`).toBeTruthy();
      }
      const s = sitting(m, key);
      if (!s || s.filed) continue;
      for (const x of Object.values(now.starts)) if (!x.filed) for (const id of Object.keys(x.picks)) if (s.ids.includes(id)) expect(s.picks[id]).toBeTruthy();
    }
  });

  it('a restored copy brings a half-done week back, but not one that was put behind since', () => {
    const copy = answers(T0, 'BC');
    expect(sitting(adopt(emptyDoc(TERM), copy, T0 + DAY), KEY).picks).toEqual({ [Q[0]]: 'B', [Q[1]]: 'C' });
    expect(sitting(adopt(startSitting(copy, KEY, { ids: Q }, T0 + DAY), copy, T0 + DAY + 1), KEY)).toMatchObject({ at: T0 + DAY, picks: {} });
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
