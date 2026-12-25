import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addAttempt, emptyDoc, fileSitting, pickInSitting, recordAnswer, setHanded, startSitting } from '../../src/assets/js/doc.js';
import { isComplete, markOf, nextStep, practiceTestOpen, setStatus, weekStatus } from '../../src/assets/js/status.js';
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
const at = (when) => Date.parse(`${when}-05:00`);
const FEB = at('2027-02-02T12:00');
const ids = (week) => Array.from({ length: 10 }, (_, i) => `w${String(week).padStart(2, '0')}-q${String(i + 1).padStart(2, '0')}`);
const site = (...weeks) => weeks.map((week) => ({ week, title: `Week ${week}`, ids: ids(week) }));
const all = site(...SETS.flatMap((s) => s.weeks));
const doc = () => emptyDoc('SP2027');
const finish = (d, week, score = 9, when = FEB) => addAttempt(d, week, { at: when, score, total: 10 });
const finishAll = (d, set) => set.weeks.reduce((x, week) => finish(x, week), d);

describe('a week', () => {
  const [w] = all;

  it('goes from new to started to complete', () => {
    let d = doc();
    expect(weekStatus(d, w, FEB).state).toBe('new');
    d = startSitting(d, `week-${w.week}`, { ids: w.ids }, FEB);
    d = pickInSitting(d, `week-${w.week}`, w.ids[0], 'A', FEB + 1);
    expect(weekStatus(d, w, FEB)).toMatchObject({ state: 'started', answered: 1, total: 10 });
    expect(weekStatus(finish(d, w.week), w, FEB).state).toBe('complete');
  });

  it('finished under the goal is not complete, and the best score decides', () => {
    const low = finish(doc(), w.week, 6);
    expect(weekStatus(low, w, FEB)).toMatchObject({ state: 'below', needed: 7 });
    const better = finish(low, w.week, 7, FEB + 1000);
    expect(weekStatus(finish(better, w.week, 2, FEB + 2000), w, FEB)).toMatchObject({ state: 'complete', best: { score: 7 } });
  });

  it('that is not open yet says when it opens; one done early stays done', () => {
    OPENS[w.week] = '2027-02-03T18:00';
    expect(weekStatus(doc(), w, FEB)).toMatchObject({ state: 'soon', opens: at('2027-02-03T18:00') });
    expect(weekStatus(finish(doc(), w.week), w, FEB).state).toBe('complete');
  });

  it('an unfinished second go does not take the first result away', () => {
    let d = finish(doc(), w.week);
    d = startSitting(d, `week-${w.week}`, { ids: w.ids }, FEB + 5000);
    d = pickInSitting(d, `week-${w.week}`, w.ids[0], 'A', FEB + 6000);
    expect(weekStatus(d, w, FEB).state).toBe('complete');
  });

  // The page was closed between the last answer and the result. Nothing is left
  // to answer, but the week is not on record either: "new" would hide the work.
  it('with every answer in but no result yet is started, with nothing left to answer', () => {
    const key = `week-${w.week}`;
    let d = startSitting(doc(), key, { ids: w.ids }, FEB);
    w.ids.forEach((id, i) => { d = pickInSitting(d, key, id, 'A', FEB + 1 + i); });
    expect(weekStatus(d, w, FEB)).toMatchObject({ state: 'started', answered: 10, total: 10 });
    d = fileSitting(addAttempt(d, w.week, { at: FEB + 20, score: 9, total: 10 }), key, FEB + 20);
    expect(weekStatus(d, w, FEB).state).toBe('complete');
  });

  it('no attempt is not a complete one', () => expect(isComplete(null)).toBe(false));
});

describe('a test', () => {
  it('counts complete weeks and days left, and is over after its last minute', () => {
    const d = finish(finish(doc(), first.weeks[0]), first.weeks[1], 3);
    expect(setStatus(d, first, FEB)).toMatchObject({ complete: 1, of: first.weeks.length, daysLeft: 35, over: false, submitted: null });
    expect(setStatus(d, first, at('2027-03-09T23:59')).over).toBe(false);
    expect(setStatus(d, first, at('2027-03-10T00:00')).over).toBe(true);
  });

  it('notices when another week is complete since the record was submitted, and nothing less', () => {
    const [one, two] = first.weeks;
    const before = finish(finish(doc(), one), two, 3);
    const d = setHanded(before, first.set, markOf(before, first), FEB);
    const submitted = (x) => setStatus(x, first, FEB).submitted;
    expect(submitted(d)).toBe('yes');
    expect(submitted(finish(d, one, 10, FEB + 1))).toBe('yes'); // was complete already
    expect(submitted(finish(d, two, 5, FEB + 1))).toBe('yes'); // still isn't
    expect(submitted(finish(d, two, 9, FEB + 1))).toBe('changed');
  });

  it('can be submitted with no complete week in the record', () => {
    const d = finish(doc(), first.weeks[0], 3);
    expect(setStatus(setHanded(d, first.set, markOf(d, first), FEB), first, FEB).submitted).toBe('yes');
  });

  it('opens its practice test two weeks before, or without a date once all its weeks are open', () => {
    expect(practiceTestOpen(first, all, at('2027-02-20T12:00'))).toBe(false);
    expect(practiceTestOpen(first, all, at('2027-02-24T12:00'))).toBe(true);
    expect(practiceTestOpen(first, all, at('2027-04-01T12:00'))).toBe(true);
    first.testDate = null;
    expect(practiceTestOpen(first, site(...first.weeks), FEB)).toBe(true);
    expect(practiceTestOpen(first, site(...first.weeks.slice(1)), FEB)).toBe(false);
    expect(practiceTestOpen(second, site(...first.weeks), FEB)).toBe(false);
  });
});

describe('what to do next', () => {
  const [w1, w2] = first.weeks;
  const missedOne = (d) => recordAnswer(d, ids(w1)[0], { correct: false, pick: 'A', mode: 'week' }, FEB - 3 * 86_400_000);

  it('starts with the first open week, then goes on with the one that was started', () => {
    expect(nextStep(doc(), all, FEB)).toMatchObject({ kind: 'start', week: w1 });
    let d = finish(doc(), w1);
    expect(nextStep(d, all, FEB)).toMatchObject({ kind: 'start', week: w2 });
    const key = `week-${first.weeks[2]}`;
    d = startSitting(d, key, { ids: ids(first.weeks[2]) }, FEB);
    d = pickInSitting(d, key, ids(first.weeks[2])[0], 'A', FEB + 1);
    expect(nextStep(d, all, FEB)).toMatchObject({ kind: 'resume', week: first.weeks[2], left: 9 });
  });

  it('mentions what is due for review along the way, and offers it when the weeks are done', () => {
    expect(nextStep(missedOne(doc()), all, FEB)).toMatchObject({ kind: 'start', due: 1 });
    expect(nextStep(missedOne(finishAll(doc(), first)), all, FEB)).toEqual({ kind: 'review', due: 1 });
    expect(nextStep(finishAll(doc(), first), all, FEB).kind).toBe('clear');
  });

  it('asks for the record in the last week before the test, once it is ready, until it is submitted', () => {
    let d = finishAll(doc(), first);
    const near = at('2027-03-05T12:00');
    expect(nextStep(d, all, near)).toMatchObject({ kind: 'submit', set: first });
    d = setHanded(d, first.set, markOf(d, first), near);
    expect(nextStep(d, all, near).kind).toBe('practice');
  });

  it('on the last day, asks for the record even with weeks missing', () => {
    const d = finish(doc(), w1);
    expect(nextStep(d, all, at('2027-03-08T12:00')).kind).toBe('start');
    expect(nextStep(d, all, at('2027-03-09T12:00')).kind).toBe('submit');
    expect(nextStep(doc(), all, at('2027-03-09T12:00')).kind).toBe('start'); // nothing to submit
  });

  it('after the test, moves on to the next one', () => {
    expect(nextStep(finishAll(doc(), first), all, at('2027-03-10T12:00'))).toMatchObject({ kind: 'start', week: second.weeks[0] });
  });

  it('a week finished under the goal comes back once nothing newer is left', () => {
    const d = finish(first.weeks.slice(1).reduce((x, week) => finish(x, week), doc()), w1, 3);
    expect(nextStep(d, all, FEB)).toMatchObject({ kind: 'again', week: w1 });
  });
});
