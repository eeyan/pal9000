import { describe, expect, it } from 'vitest';
import { count, date, list, moment, onDay } from '../../src/assets/js/words.js';

const at = (...parts) => new Date(...parts).getTime(); // in this device's zone, like the words

describe('words', () => {
  it('counts and lists the way people write', () => {
    expect(count(1, 'question')).toBe('1 question');
    expect(count(0, 'question')).toBe('0 questions');
    expect(count(2, 'try', 'tries')).toBe('2 tries');
    expect([[], [2], [2, 3], [2, 3, 4]].map(list)).toEqual(['', '2', '2 and 3', '2, 3 and 4']);
  });

  it('says when something is due by the calendar, not by hours', () => {
    const now = at(2027, 1, 2, 23, 30);
    expect(onDay(at(2027, 1, 3, 4), now)).toBe('tomorrow');
    expect(onDay(at(2027, 1, 2, 23, 59), now)).toBe('today');
    expect(onDay(at(2027, 0, 20), now)).toBe('today'); // overdue
    expect(onDay(at(2027, 1, 4, 4), now)).toBe('on Thursday, February 4');
    expect(onDay(at(2027, 2, 15, 4), at(2027, 2, 13, 23))).toBe('on Monday, March 15'); // the night the clocks change
  });

  it('gives the year only when it is another one, and the day only when it isn\'t today', () => {
    const now = at(2027, 1, 2, 12);
    expect(date(at(2027, 0, 28), now)).toBe('January 28');
    expect(date(at(2026, 11, 24), now)).toBe('December 24, 2026');
    expect(moment(at(2027, 1, 2, 8, 15), now)).toMatch(/^8:15\sAM$/);
    expect(moment(at(2027, 1, 1, 20, 5), now)).toMatch(/^February 1 at 8:05\sPM$/);
  });
});
