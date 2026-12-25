import { describe, expect, it } from 'vitest';
import { emptyDoc, pickInSitting, recordAnswer, sitting, startSitting } from '../../src/assets/js/doc.js';
import { byWeek, draw, TEST_LENGTH, weakest, weeksFor } from '../../src/assets/js/draw.js';
import { CUMULATIVE, SETS } from '../../src/assets/js/term.js';

const DAY = 86_400_000;
const T0 = Date.parse('2027-02-02T18:00:00Z');

// Chance that can be replayed.
function chance(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 2 ** 32; };
}
const idOf = (week, n) => `w${String(week).padStart(2, '0')}-q${String(n).padStart(2, '0')}`;
const weekOf = (id) => Number(id.slice(1, 3));
const bank = (...sizes) => sizes.map((size, i) => ({ week: i + 1, ids: Array.from({ length: size }, (_, n) => idOf(i + 1, n + 1)) }));
const sizes = (ids, weeks) => weeks.map((w) => ids.filter((id) => weekOf(id) === w.week).length);
const say = (doc, id, correct, at) => recordAnswer(doc, id, { correct, pick: 'A', mode: 'practice' }, at);
const nothing = emptyDoc('SP2027');

describe('which questions a practice test asks', () => {
  it('asks 20 different ones, from every week in proportion to its size', () => {
    for (const [weeks, expected] of [[bank(10, 30), [5, 15]], [bank(12, 15, 15, 15, 15), [4, 4, 4, 4, 4]], [bank(10, 10, 15, 15, 15, 15), [2, 2, 4, 4, 4, 4]]]) {
      for (let seed = 1; seed <= 50; seed += 1) {
        const ids = draw(weeks, nothing, { random: chance(seed) });
        expect(new Set(ids).size).toBe(TEST_LENGTH);
        expect(sizes(ids, weeks)).toEqual(expected);
      }
    }
  });

  it('asks everything there is when that is less than 20, once each', () => {
    const weeks = bank(12, 5);
    expect(draw(weeks, nothing).sort()).toEqual(weeks.flatMap((w) => w.ids));
    expect(draw([], nothing)).toEqual([]);
  });

  it('first asks what was missed twice, then missed, then never answered, then answered longest ago', () => {
    const [week] = bank(35);
    const [twice, once, never, oldest] = [0, 5, 10, 15].map((from) => week.ids.slice(from, from + 5));
    const recent = week.ids.slice(20);
    let doc = nothing;
    twice.forEach((id, i) => { doc = say(say(doc, id, false, T0 + 8 * DAY + i), id, false, T0 + 9 * DAY + i); });
    once.forEach((id, i) => { doc = say(say(doc, id, false, T0 + 8 * DAY + i), id, true, T0 + 9 * DAY + i); });
    oldest.forEach((id, i) => { doc = say(doc, id, true, T0 + i); });
    recent.forEach((id, i) => { doc = say(doc, id, true, T0 + DAY + i); });
    for (let seed = 1; seed <= 50; seed += 1) {
      expect(draw([week], doc, { random: chance(seed) }).sort()).toEqual([...twice, ...once, ...never, ...oldest].sort());
    }
  });

  it('is fair: questions alike come up equally often, in every place of the test', () => {
    const weeks = bank(15, 15, 15);
    // Answered one after the other on the same evening is alike too.
    let doc = nothing;
    weeks[1].ids.forEach((id, i) => { doc = say(doc, id, true, T0 + i * 60_000); });
    const [asked, opened] = [{}, {}];
    const RUNS = 6000;
    const random = chance(7);
    for (let i = 0; i < RUNS; i += 1) {
      const ids = draw(weeks, doc, { random });
      for (const id of ids) asked[id] = (asked[id] ?? 0) + 1;
      opened[ids[0]] = (opened[ids[0]] ?? 0) + 1;
    }
    for (const id of weeks.flatMap((w) => w.ids)) {
      expect(Math.abs(asked[id] / RUNS - 20 / 45), id).toBeLessThan(0.04);
      expect(Math.abs(opened[id] / RUNS - 1 / 45), id).toBeLessThan(0.012);
    }
  });

  it('never gives the same test twice in a row, not even to someone who misses everything', () => {
    const weeks = bank(12, 15, 15, 15, 15);
    for (const correct of [false, true]) {
      let [doc, last, now] = [nothing, [], T0];
      for (let test = 1; test <= 8; test += 1) {
        const ids = draw(weeks, doc, { last, random: chance(test) });
        expect(ids.filter((id) => last.includes(id)), `test ${test}`).toEqual([]);
        for (const id of ids) doc = say(doc, id, correct, now += 60_000);
        last = ids;
      }
    }
  });

  it('with few questions to choose from, asks the ones that were not in the last test, then fills up', () => {
    const [week] = bank(25);
    const last = draw([week], nothing, { random: chance(1) });
    const next = draw([week], nothing, { last, random: chance(2) });
    expect(next).toHaveLength(TEST_LENGTH);
    expect(week.ids.filter((id) => !last.includes(id) && !next.includes(id))).toEqual([]);
  });

  it('test after test, a student gets to see every question', () => {
    const weeks = bank(12, 15, 15, 15, 15);
    let [doc, last] = [nothing, []];
    for (let test = 0; test < 4; test += 1) {
      last = draw(weeks, doc, { last, random: chance(test + 1) });
      for (const id of last) doc = say(doc, id, true, T0 + test * DAY);
    }
    expect(weeks.flatMap((w) => w.ids).filter((id) => !doc.seen[id])).toEqual([]);
  });

  it('is about the weeks of its own test, of those that are open', () => {
    const open = SETS.flatMap((s) => s.weeks).slice(0, -1).map((week) => ({ week, ids: [idOf(week, 1)] }));
    const weeksOf = (set) => weeksFor(set, open).map((w) => w.week);
    expect(weeksOf(SETS[0])).toEqual(SETS[0].weeks);
    const last = SETS.at(-1).weeks.slice(0, -1);
    expect(weeksOf(SETS.at(-1))).toEqual(CUMULATIVE ? open.map((w) => w.week) : last);
  });
});

describe('how each week went', () => {
  const questions = new Map(bank(3, 4, 2).flatMap((w) => w.ids.map((id) => [id, { id, week: w.week, answer: 'B' }])));
  const result = (missed) => {
    const ids = [...questions.keys()].reverse();
    const doc = ids.reduce((d, id, i) => pickInSitting(d, 'test-1', id, missed.includes(id) ? 'A' : 'B', T0 + i), startSitting(nothing, 'test-1', { ids, atEnd: true }, T0));
    return byWeek(sitting(doc, 'test-1'), questions);
  };

  it('adds up, week by week', () => {
    const rows = result([idOf(2, 1), idOf(2, 3), idOf(3, 1)]);
    expect(rows).toEqual([{ week: 1, right: 3, total: 3 }, { week: 2, right: 2, total: 4 }, { week: 3, right: 1, total: 2 }]);
  });

  it('names the week to go over first: the smallest share right, then the most missed', () => {
    expect(weakest(result([idOf(1, 1), idOf(3, 1)])).week).toBe(3);
    expect(weakest(result([idOf(2, 1), idOf(2, 3), idOf(3, 1)])).week).toBe(2);
  });

  it('names none when nothing was missed', () => {
    expect(weakest(result([]))).toBe(null);
  });
});
