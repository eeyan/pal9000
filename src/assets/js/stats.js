// For the class totals (server/stats.js), which show the instructor before class
// what was hard: how a student answered a week the first time.
//
// Nothing in it says whose it is. And it only goes into the outbox, to be sent
// when the page is put away: right after the save that records the finished week,
// the two could be matched by the moment they arrived.

import { bestAttempt } from './doc.js';
import { tally } from './sitting.js';

// `sitting` is the finished one, and `doc` the progress without it.
export function countWeek(outbox, { week, doc, sitting, questions }) {
  if (bestAttempt(doc, week)) return;
  const { ids, missed } = tally(sitting, questions);
  outbox.put('stats', { week, answers: Object.fromEntries(ids.map((id) => [id, sitting.picks[id]])), missed });
}
