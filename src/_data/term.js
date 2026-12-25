import { INTERVALS_DAYS } from '../assets/js/doc.js';
import { CUMULATIVE, GOAL, TERM, SETS, WEEKS, SERVER_COPY, longDate, testTitle, testKey, weekRange } from '../assets/js/term.js';

export default function () {
  return {
    ...TERM,
    forgetAfterLong: TERM.forgetAfter && `${longDate(TERM.forgetAfter)}, ${TERM.forgetAfter.slice(0, 4)}`,
    serverCopy: SERVER_COPY,
    cumulative: CUMULATIVE,
    goal: Math.round(GOAL * 100),
    reviewDays: INTERVALS_DAYS,
    weeks: WEEKS,
    sets: SETS.map((s) => ({
      ...s, key: testKey(s), title: testTitle(s), range: weekRange(s), dueLong: s.due ?? s.testDate ? longDate(s.due ?? s.testDate) : null,
    })),
  };
}
