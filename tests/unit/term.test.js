import { describe, it, expect } from 'vitest';
import * as term from '../../src/assets/js/term.js';
import { loadBank } from '../../src/lib/bank.js';
import { problemsWith } from '../../src/lib/semester.js';

// (These hold for any semester; nothing here should need editing for a new one.)
it('nothing is wrong with the settings of this semester', () => {
  expect(problemsWith(term, loadBank().weeks.map((w) => w.week))).toEqual([]);
});

describe('what the build stops at', () => {
  const [one, two] = [
    { set: 1, weeks: [1, 2], test: 'Test 1', testDate: '2027-03-09', testTime: '18:00', due: null, handInUrl: null },
    { set: 2, weeks: [3], test: 'the final exam', testDate: '2027-05-25', testTime: '18:00', due: '2027-05-27', handInUrl: 'https://lms.example/2' },
  ];
  const TERM = { id: 'SP2027', label: 'Spring 2027', forgetAfter: '2027-06-30' };
  const wrong = ({ term: t = {}, sets = [one, two], opens = {}, published = [1] }) => (
    problemsWith({ TERM: { ...TERM, ...t }, SETS: sets, OPENS: opens }, published));

  it('is nothing in a semester that is filled in, or one that isn\'t yet', () => {
    expect(wrong({ opens: { 1: '2027-02-02T21:00', 2: '2027-02-09' } })).toEqual([]);
    const open = (s) => ({ ...s, testDate: null, due: null, handInUrl: null });
    expect(wrong({ term: { forgetAfter: null }, sets: [open(one), open(two)], published: [] })).toEqual([]);
    for (const [id, label, forgetAfter] of [['WI2028', 'Winter 2028', '2028-03-01'], ['SU2027', 'Summer 2027', '2027-10-01'], ['FA2027', 'Fall 2027', '2028-02-03']]) {
      expect(wrong({ term: { id, label, forgetAfter }, sets: [open(one), open(two)] })).toEqual([]);
    }
  });

  // The server deletes everything the night after that day.
  it.each([['2026-06-30', 'over'], ['2027-03-30', 'over'], ['2027-06-01', 'over'], ['2072-06-30', 'year'], ['2027-06-31', 'not a day'], ['June 30', 'not a day'], ['', 'not a day'], [null, 'needs a date']])(
    'forgetAfter: %s',
    (forgetAfter, why) => {
      const problems = wrong({ term: { forgetAfter } });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(new RegExp(`^forgetAfter: .*${why}`));
    },
  );

  it.each([
    ['another name than its id', { term: { label: 'Fall 2027' } }, /^label: "Fall 2027" should be "Spring 2027"$/],
    ['an id that is none', { term: { id: 'SPRING27' } }, /^id: /],
    ['a week in no set', { sets: [one, { ...two, weeks: [4] }] }, /^weeks: /],
    ['a week in two sets', { sets: [one, { ...two, weeks: [2, 3] }] }, /^weeks: /],
    ['sets out of order', { sets: [{ ...one, set: 2 }, { ...two, set: 1 }] }, /^set: /],
    ['a week on the site that no test covers', { published: [1, 12] }, /^week 12 /],
    ['a test last year', { sets: [{ ...one, testDate: '2026-03-09' }, two] }, /^testDate of Test 1: 2026-03-09 is not in Spring 2027$/],
    ['a test on a day that does not exist', { sets: [{ ...one, testDate: '2027-02-30' }, two] }, /^testDate of Test 1: "2027-02-30" is not a day/],
    ['the final before Test 1', { sets: [one, { ...two, testDate: '2027-03-01' }] }, /^testDate of the final exam: 2027-03-01 is before Test 1$/],
    ['a time that is none', { sets: [{ ...one, testTime: '6 PM' }, two] }, /^testTime of Test 1: /],
    ['a last day before the test', { sets: [{ ...one, due: '2027-03-08' }, two] }, /^due of Test 1: 2027-03-08 is before the test$/],
    ['a last day in another year', { sets: [one, { ...two, due: '2026-05-27' }] }, /^due of the final exam: 2026-05-27 is not in /],
    ['a link that is none', { sets: [{ ...one, handInUrl: 'lms.example/1' }, two] }, /^handInUrl of Test 1: /],
    ['a week that opens after its test', { opens: { 2: '2027-03-09T21:00' } }, /^OPENS, week 2: 2027-03-09 is not before Test 1$/],
    ['a week that opens next year', { opens: { 2: '2028-02-09' } }, /^OPENS, week 2: 2028-02-09 is not in /],
    ['a week that opens at no time', { opens: { 2: '2027-02-09T9 PM' } }, /^OPENS, week 2: /],
    ['an opening for no week', { opens: { 9: '2027-02-09' } }, /^OPENS: there is no week 9$/],
  ])('%s', (_, settings, problem) => {
    const problems = wrong(settings);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(problem);
  });
});

describe('dates and times', () => {
  it('places a class time in the course\'s zone, on both sides of the clock change', () => {
    expect(new Date(term.zoned('2027-02-02', '18:00')).toISOString()).toBe('2027-02-02T23:00:00.000Z');
    expect(new Date(term.zoned('2027-04-06', '18:00')).toISOString()).toBe('2027-04-06T22:00:00.000Z');
    expect(new Date(term.zoned('2027-03-14', '12:00')).toISOString()).toBe('2027-03-14T16:00:00.000Z');
  });

  it('reads as calendar dates whatever zone the browser is in', () => {
    expect(term.shortDate('2027-03-09')).toBe('Mar 9');
    expect(term.longDate('2027-03-09')).toBe('Tuesday, March 9');
  });

  it('the goal rounds up to a whole question', () => {
    expect([10, 12, 15].map(term.goalFor)).toEqual([7, 9, 11]);
  });
});
