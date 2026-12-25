// How a student stands with a week and with a test, and what to do next. Pure
// functions over the progress document, so that the home page, the end of a week
// and the Progress page always say the same.
//
// `weeks` is what the site has: [{ week, title, ids }] (bank/index.js).

import { bestAttempt, dueIds, nextDueAt, sitting } from './doc.js';
import { currentSet, dueBy, goalFor, isOpen, opensAt, zoned } from './term.js';

const DAY = 86_400_000;
export const SUBMIT_SOON_DAYS = 7;
export const PRACTICE_TEST_DAYS = 14;

export const isComplete = (attempt) => Boolean(attempt) && attempt.score >= goalFor(attempt.total);

// → { state, answered, total, best, needed, opens }
//   'soon'      not open yet
//   'new'       nothing answered
//   'started'   some questions answered, no result yet
//   'below'     finished, but under the score that completes a week
//   'complete'  finished
export function weekStatus(doc, w, now) {
  const best = bestAttempt(doc, w.week);
  const s = sitting(doc, `week-${w.week}`);
  const total = s ? s.ids.filter((id) => w.ids.includes(id)).length : w.ids.length;
  const answered = s ? s.ids.filter((id) => w.ids.includes(id) && s.picks[id]).length : 0;
  const state = isComplete(best) ? 'complete'
    : !isOpen(w.week, now) ? 'soon'
      : answered > 0 && !s.filed ? 'started'
        : best ? 'below' : 'new';
  return { state, answered, total, best, needed: goalFor(best?.total ?? total), opens: opensAt(w.week) };
}

// What a record shows that matters: which weeks are complete. Kept when the student
// marks it as submitted. A better score in one of those weeks changes the record too,
// but that is no reason to submit it again.
export function markOf(doc, set) {
  return `complete: ${set.weeks.filter((week) => isComplete(bestAttempt(doc, week))).join(' ') || 'none'}`;
}

// → { complete, of, due, daysLeft, over, submitted }
//   submitted: null, 'yes', or 'changed' when more weeks are complete since
export function setStatus(doc, set, now) {
  const due = dueBy(set);
  const handed = doc.handed[set.set];
  return {
    complete: set.weeks.filter((week) => isComplete(bestAttempt(doc, week))).length,
    of: set.weeks.length,
    due,
    daysLeft: due === null ? null : Math.floor((due - now) / DAY),
    over: due !== null && due < now,
    submitted: !handed?.mark ? null : handed.mark === markOf(doc, set) ? 'yes' : 'changed',
  };
}

// The one thing to do now. → { kind, week?, set?, left?, best?, due? }
//   'submit'    the record is ready and its test is near
//   'resume'    a week was started: `left` questions to go. `best` is its result from before, or null
//   'start'     an open week not done yet
//   'again'     a week finished under the score that completes it
//   'practice'  the test is near: take a practice test
//   'review'    `due` questions are due
//   'clear'     nothing to do until `next` (null: until something opens)
export function nextStep(doc, weeks, now) {
  const set = currentSet(now);
  const status = setStatus(doc, set, now);
  const open = weeks.filter((w) => isOpen(w.week, now));
  const mine = open.filter((w) => set.weeks.includes(w.week)).map((w) => ({ week: w.week, ...weekStatus(doc, w, now) }));
  const due = dueIds(doc, now, open.flatMap((w) => w.ids)).length;
  const near = !status.over && status.daysLeft !== null && status.daysLeft < SUBMIT_SOON_DAYS;

  if (near && status.submitted !== 'yes' && status.complete > 0 && (status.complete === status.of || status.daysLeft < 1)) {
    return { kind: 'submit', set, due };
  }
  const started = mine.find((w) => w.state === 'started');
  if (started) return { kind: 'resume', week: started.week, left: started.total - started.answered, best: started.best, due };
  const fresh = mine.find((w) => w.state === 'new');
  if (fresh) return { kind: 'start', week: fresh.week, due };
  const below = mine.find((w) => w.state === 'below');
  if (below) return { kind: 'again', week: below.week, due };
  if (practiceTestOpen(set, open, now)) return { kind: 'practice', set, due };
  if (due) return { kind: 'review', due };
  return { kind: 'clear', next: nextDueAt(doc, open.flatMap((w) => w.ids)) };
}

// The day a practice test opens, two weeks before its test, as 'YYYY-MM-DD'; null while
// that has no date.
export function practiceTestDay(set) {
  return set.testDate && new Date(Date.parse(set.testDate) - PRACTICE_TEST_DAYS * DAY).toISOString().slice(0, 10);
}

// It is open from the beginning of that day, or without a date, once all of its weeks
// are open. It stays open afterwards.
export function practiceTestOpen(set, openWeeks, now) {
  const has = openWeeks.filter((w) => set.weeks.includes(w.week));
  if (!has.length) return false;
  const day = practiceTestDay(set);
  return day ? now >= zoned(day) : has.length === set.weeks.length;
}
