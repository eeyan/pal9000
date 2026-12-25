// How a student stands with each test, in the words of the Progress page. Pure
// functions over the progress document, on top of status.js.
//
// `weeks` is what the site has: [{ week, title, ids }] (bank/index.js).

import { bestAttempt, reviewDays } from './doc.js';
import { isComplete, setStatus, SUBMIT_SOON_DAYS, weekStatus } from './status.js';
import { goalFor, isOpen, longDate, testKey, zoned } from './term.js';
import { count, date } from './words.js';

export const capital = (text) => text[0].toUpperCase() + text.slice(1);

// The last day to submit: "Tuesday, March 9", or null while it isn't known.
export function lastDay(set) {
  const by = set.due ?? set.testDate;
  return by ? longDate(by) : null;
}

const isDone = ({ submitted, over }) => submitted === 'yes' || (submitted === 'changed' && over);

// The line under a test's name.
export function testLine(doc, set, now) {
  const status = setStatus(doc, set, now);
  const by = lastDay(set);
  if (isDone(status)) return `Submitted on ${date(doc.handed[set.set].t, now)}`;
  if (!by) return 'Date to be announced';
  if (status.over) return `Closed ${by}`;
  return status.submitted ? `Submit again by ${by}` : `Submit by ${by}`;
}

// What there is to do about the completion record for a test.
//   null      nothing: no week is complete, and either the day of the test hasn't
//             come, or it's too late
//   'wait'    there is time to finish the weeks that are missing first
//   'submit'  now: all weeks are complete, the last day is near, or the record has
//             got better since it was submitted
//   'closed'  the last day has passed, and it wasn't submitted
//   'done'    it is submitted. What gets better after the last day changes nothing.
export function submitPhase(doc, set, now) {
  const status = setStatus(doc, set, now);
  if (isDone(status)) return 'done';
  if (status.over) return status.complete ? 'closed' : null;
  const dayOfTest = set.testDate !== null && now >= zoned(set.testDate);
  if (!status.complete && !dayOfTest) return null;
  const soon = status.daysLeft !== null && status.daysLeft < SUBMIT_SOON_DAYS;
  return status.complete === status.of || soon || status.submitted ? 'submit' : 'wait';
}

// How many right answers complete a week, next to a best score. A week can have got
// more or fewer questions since that score.
const needed = (w, best) => {
  const total = w.ids.length;
  return best.total === total ? `You need ${goalFor(total)}.` : `You need ${goalFor(total)} of ${total}.`;
};

// The result goes on record with the last answer. Only when two devices had half of
// the answers each does that wait until the week is opened.
const NO_RESULT = 'every question is answered. Open it to see your result.';
const lacksResult = ({ state, answered, total }) => state === 'started' && answered === total;

// A week's own line: → { state, text, date }, with the date it was completed.
export function weekLine(doc, w, now) {
  const status = weekStatus(doc, w, now);
  const { state, answered, total, best, opens } = status;
  const text = {
    complete: () => `Complete, ${best.score} of ${best.total}`,
    below: () => `Not complete yet, best ${best.score} of ${best.total}. ${needed(w, best)}`,
    started: () => (lacksResult(status) ? capital(NO_RESULT)
      : `${answered} of ${total} answered${best ? `. Best so far ${best.score} of ${best.total}. ${needed(w, best)}` : ''}`),
    new: () => 'Not started',
    soon: () => `Opens ${date(opens, now)}`,
  }[state]();
  return { state, text, date: state === 'complete' ? date(best.at, now) : '' };
}

// The weeks of a test that aren't complete.
// → { open: [{ week, text }], later: [week] }: those that can be finished now, and
// what that takes; and those that students can't open yet.
export function missingWeeks(doc, set, weeks, now) {
  const open = [];
  const later = [];
  for (const week of set.weeks) {
    const best = bestAttempt(doc, week);
    if (isComplete(best)) continue;
    const w = weeks.find((x) => x.week === week);
    if (!w || !isOpen(week, now)) { later.push(week); continue; }
    if (lacksResult(weekStatus(doc, w, now))) { open.push({ week, text: NO_RESULT }); continue; }
    const total = w.ids.length;
    const sofar = best ? ` Your best is ${best.score}${best.total === total ? '' : ` of ${best.total}`}.` : '';
    open.push({ week, text: `you need ${goalFor(total)} right answers of ${total}.${sofar}` });
  }
  return { open, later };
}

// The practice tests taken for a test, the latest first: [{ at, score, total }]
export function practiceTests(doc, set) {
  return Object.entries(doc.tests)
    .filter(([, r]) => r.label === testKey(set))
    .map(([at, { score, total }]) => ({ at: Number(at), score, total }))
    .sort((a, b) => b.at - a.at);
}

// Everything so far, in one sentence; '' if there is nothing to say.
export function totals(doc) {
  const answered = Object.keys(doc.seen).length;
  const days = reviewDays(doc).length;
  if (!answered) return '';
  return `You have answered ${count(answered, 'question')}${days ? ` and reviewed on ${count(days, 'day')}` : ''}.`;
}
