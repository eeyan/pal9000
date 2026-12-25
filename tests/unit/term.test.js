import { describe, it, expect } from 'vitest';
import * as term from '../../src/assets/js/term.js';
import { loadBank } from '../../src/lib/bank.js';

const { TERM, SETS, WEEKS, OPENS } = term;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// These hold for any semester; nothing here should need editing for a new one.
describe('this semester\'s settings', () => {
  it('has a well-formed id that matches its label', () => {
    expect(TERM.id).toMatch(/^(SP|SU|FA|WI)\d{4}$/);
    const season = { SP: 'Spring', SU: 'Summer', FA: 'Fall', WI: 'Winter' }[TERM.id.slice(0, 2)];
    expect(TERM.label).toBe(`${season} ${TERM.id.slice(2)}`);
  });

  it('puts every week in exactly one set, in order, with no gaps', () => {
    expect(WEEKS).toEqual(WEEKS.map((_, i) => i + 1));
    expect(SETS.map((s) => s.set)).toEqual(SETS.map((_, i) => i + 1));
  });

  it('has real dates that run forward', () => {
    const all = [];
    for (const s of SETS) {
      for (const d of [s.testDate, s.due]) if (d !== null) expect(d).toMatch(DATE);
      if (s.testDate && s.due) expect(s.due >= s.testDate, `set ${s.set} is due before its test`).toBe(true);
      if (s.testDate) all.push(s.testDate);
      if (s.handInUrl) expect(s.handInUrl).toMatch(/^https:\/\//);
    }
    expect(all).toEqual([...all].sort());
    for (const [week, when] of Object.entries(OPENS)) {
      expect(WEEKS).toContain(Number(week));
      expect(when).toMatch(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/);
      const s = term.setForWeek(week);
      if (s.testDate) expect(when.slice(0, 10) < s.testDate, `week ${week} opens after its test`).toBe(true);
    }
    if (TERM.forgetAfter) {
      expect(TERM.forgetAfter).toMatch(DATE);
      for (const s of SETS) expect(TERM.forgetAfter > (s.due ?? s.testDate ?? '')).toBe(true);
    }
  });

  // The Privacy page promises that date, and says it is there before the first week opens.
  it('says when everything is deleted before a week is published', () => {
    if (loadBank().weeks.length) expect(TERM.forgetAfter, 'forgetAfter in src/assets/js/term.js').not.toBeNull();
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
