import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addAttempt, addTest, emptyDoc, pickInSitting, recordAnswer, setHanded, startSitting } from '../../src/assets/js/doc.js';
import { lastDay, missingWeeks, practiceTests, submitPhase, testLine, totals, weekLine } from '../../src/assets/js/standing.js';
import { markOf } from '../../src/assets/js/status.js';
import { OPENS, SETS } from '../../src/assets/js/term.js';

// Dates are set here, so that these hold in any semester.
const saved = SETS.map((s) => ({ ...s }));
const savedOpens = { ...OPENS };
beforeEach(() => {
  Object.assign(SETS[0], { testDate: '2027-03-09', due: null });
  Object.assign(SETS[1], { testDate: '2027-05-25', due: null });
  for (const k of Object.keys(OPENS)) delete OPENS[k];
});
afterEach(() => {
  SETS.forEach((s, i) => Object.assign(s, saved[i]));
  for (const k of Object.keys(OPENS)) delete OPENS[k];
  Object.assign(OPENS, savedOpens);
});

const [first, second] = SETS;
const [one, two] = first.weeks;
const at = (when) => Date.parse(`${when}-05:00`);
const FEB = at('2027-02-02T12:00');
const MARCH = at('2027-03-05T12:00');
const LAST_EVENING = at('2027-03-09T23:00');
const DAY_AFTER = at('2027-03-10T09:00');

const week = (n, of = 10) => ({ week: n, title: `Week ${n}`, ids: Array.from({ length: of }, (_, i) => `w${String(n).padStart(2, '0')}-q${String(i + 1).padStart(2, '0')}`) });
const all = SETS.flatMap((s) => s.weeks).map((n) => week(n));
const doc = () => emptyDoc('SP2027');
const finish = (d, n, score = 9, when = FEB) => addAttempt(d, n, { at: when, score, total: 10 });
const finishAll = (d, set) => set.weeks.reduce((x, n) => finish(x, n), d);
const submit = (d, set, when) => setHanded(d, set.set, markOf(d, set), when);
const answer = (d, w, how, when = FEB) => how.reduce((x, id, i) => pickInSitting(x, `week-${w.week}`, id, 'A', when + i + 1), startSitting(d, `week-${w.week}`, { ids: w.ids }, when));

describe('when the page asks for the completion record', () => {
  it('not before a week is complete, unless it is the day of the test', () => {
    const below = finish(doc(), one, 3);
    expect(submitPhase(doc(), first, FEB)).toBe(null);
    expect(submitPhase(below, first, MARCH)).toBe(null);
    expect(submitPhase(below, first, at('2027-03-09T08:00'))).toBe('submit');
  });

  it('while weeks are missing and there is time, it asks to finish them first', () => {
    const d = finish(doc(), one);
    expect(submitPhase(d, first, FEB)).toBe('wait');
    expect(submitPhase(d, first, at('2027-03-04T12:00'))).toBe('submit');
    expect(submitPhase(finishAll(d, first), first, FEB)).toBe('submit');
  });

  it('before the test has a date, it waits for all weeks', () => {
    first.testDate = null;
    expect(submitPhase(finish(doc(), one), first, FEB)).toBe('wait');
    expect(submitPhase(finishAll(doc(), first), first, FEB)).toBe('submit');
  });

  it('once submitted it is done, until a week gets better before the last day', () => {
    const d = submit(finish(doc(), one), first, MARCH);
    expect(submitPhase(d, first, MARCH)).toBe('done');
    expect(submitPhase(finish(d, two), first, MARCH)).toBe('submit');
    expect(submitPhase(finish(submit(finish(doc(), one), first, FEB), two), first, FEB + 1)).toBe('submit');
  });

  it('after the last day nobody is told to submit again; only one who never did sees what to do', () => {
    const d = finish(doc(), one);
    expect(submitPhase(d, first, LAST_EVENING)).toBe('submit');
    expect(submitPhase(d, first, DAY_AFTER)).toBe('closed');
    expect(submitPhase(finish(submit(d, first, MARCH), two, 9, DAY_AFTER), first, DAY_AFTER)).toBe('done');
    expect(submitPhase(doc(), first, DAY_AFTER)).toBe(null);
  });
});

describe('the line under the name of a test', () => {
  it('goes from the last day, to the day of submitting, to submitting again', () => {
    const d = submit(finish(doc(), one), first, MARCH);
    expect(testLine(doc(), first, FEB)).toBe('Submit by Tuesday, March 9');
    expect(testLine(d, first, MARCH)).toBe('Submitted on March 5');
    expect(testLine(finish(d, two), first, MARCH)).toBe('Submit again by Tuesday, March 9');
  });

  it('says that it is over, but not to someone who has submitted', () => {
    const d = submit(finish(doc(), one), first, MARCH);
    expect(testLine(finish(doc(), one), first, DAY_AFTER)).toBe('Closed Tuesday, March 9');
    expect(testLine(finish(d, two, 9, DAY_AFTER), first, DAY_AFTER)).toBe('Submitted on March 5');
  });

  it('gives the day the record is due, if that is not the day of the test', () => {
    first.due = '2027-03-08';
    expect(testLine(doc(), first, FEB)).toBe('Submit by Monday, March 8');
    first.testDate = null;
    first.due = null;
    expect(testLine(doc(), first, FEB)).toBe('Date to be announced');
    expect(lastDay(first)).toBe(null);
  });
});

describe('a week in the list', () => {
  const w = week(one);

  it('says how it stands and what it still takes', () => {
    expect(weekLine(doc(), w, FEB)).toEqual({ state: 'new', text: 'Not started', date: '' });
    expect(weekLine(answer(doc(), w, w.ids.slice(0, 6)), w, FEB).text).toBe('6 of 10 answered');
    expect(weekLine(finish(doc(), one, 5), w, FEB).text).toBe('Not complete yet, best 5 of 10. You need 7.');
    expect(weekLine(finish(doc(), one, 9), w, FEB)).toEqual({ state: 'complete', text: 'Complete, 9 of 10', date: 'February 2' });
  });

  it('taken again halfway, keeps showing the best score so far', () => {
    const d = answer(finish(doc(), one, 5), w, w.ids.slice(0, 2), FEB + 1000);
    expect(weekLine(d, w, FEB).text).toBe('2 of 10 answered. Best so far 5 of 10. You need 7.');
  });

  it('answered half on the phone and half on the laptop, has no result until it is opened, and says so', () => {
    const d = answer(doc(), w, w.ids);
    expect(weekLine(d, w, FEB).text).toBe('Every question is answered. Open it to see your result.');
    expect(missingWeeks(d, first, all, FEB).open[0]).toEqual({ week: one, text: 'every question is answered. Open it to see your result.' });
  });

  it('that is not open yet says when it opens', () => {
    OPENS[one] = '2027-02-10T18:00';
    expect(weekLine(doc(), w, FEB)).toEqual({ state: 'soon', text: 'Opens February 10', date: '' });
  });

  it('that has lost a question since asks for what it takes now', () => {
    const shorter = week(one, 9);
    expect(weekLine(finish(doc(), one, 5), shorter, FEB).text).toBe('Not complete yet, best 5 of 10. You need 7 of 9.');
  });
});

describe('what is missing before submitting', () => {
  it('names each open week with the right answers it needs, and leaves out the complete ones', () => {
    const d = finish(finish(doc(), one), two, 4);
    const { open, later } = missingWeeks(d, first, all, FEB);
    expect(open.map((w) => w.week)).toEqual(first.weeks.slice(1));
    expect(open[0].text).toBe('you need 7 right answers of 10. Your best is 4.');
    expect(open[1].text).toBe('you need 7 right answers of 10.');
    expect(later).toEqual([]);
  });

  it('does not send anyone to a week that is not published or not open yet', () => {
    const [, , , fourth, fifth] = first.weeks;
    OPENS[fourth] = '2027-03-01';
    const { open, later } = missingWeeks(doc(), first, all.filter((w) => w.week !== fifth), FEB);
    expect(open.map((w) => w.week)).toEqual(first.weeks.slice(0, 3));
    expect(later).toEqual([fourth, fifth]);
  });

  it('is nothing once every week is complete', () => {
    expect(missingWeeks(finishAll(doc(), first), first, all, FEB)).toEqual({ open: [], later: [] });
  });
});

it('practice tests are listed under their own test, the latest first', () => {
  let d = addTest(doc(), { at: FEB, score: 14, total: 20, label: 'test-1' });
  d = addTest(d, { at: MARCH, score: 17, total: 20, label: 'test-1' });
  d = addTest(d, { at: MARCH + 1, score: 12, total: 20, label: 'test-2' });
  expect(practiceTests(d, first)).toEqual([{ at: MARCH, score: 17, total: 20 }, { at: FEB, score: 14, total: 20 }]);
  expect(practiceTests(d, second)).toHaveLength(1);
});

it('the sentence at the end counts questions and days of review, and is left out when there is nothing', () => {
  expect(totals(doc())).toBe('');
  const seen = recordAnswer(doc(), 'w01-q01', { correct: true, pick: 'A', mode: 'week' }, FEB);
  expect(totals(seen)).toBe('You have answered 1 question.');
  const reviewed = { ...seen, days: { '2027-02-03': { n: 5, all: true, t: FEB } } };
  expect(totals(reviewed)).toBe('You have answered 1 question and reviewed on 1 day.');
});
