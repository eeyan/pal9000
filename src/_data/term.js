import { TERM, SETS, WEEKS, SERVER_COPY, longDate, testTitle, testKey, weekRange } from '../assets/js/term.js';

export default function () {
  return {
    ...TERM,
    serverCopy: SERVER_COPY,
    weeks: WEEKS,
    sets: SETS.map((s) => ({
      ...s, key: testKey(s), title: testTitle(s), range: weekRange(s), dueLong: s.due ?? s.testDate ? longDate(s.due ?? s.testDate) : null,
    })),
  };
}
