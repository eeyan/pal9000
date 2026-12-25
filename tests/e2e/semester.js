// A student in the middle of the semester, made up with the site's own functions, so
// that a scenario can start there instead of answering a hundred questions first.
import { addAttempt, emptyDoc, fileSitting, moveOnInSitting, pickInSitting, recordAnswer, sitting, startSitting } from '../../src/assets/js/doc.js';
import { tally } from '../../src/assets/js/sitting.js';
import { DOC_KEY } from '../../src/assets/js/store.js';
import { TERM, testFor } from '../../src/assets/js/term.js';
import { forStudents, loadBank } from '../../src/lib/bank.js';

export const DAY = 86_400_000;
export const bank = loadBank(undefined, { drafts: true }).weeks.map((w) => ({ ...w, questions: w.questions.map(forStudents) }));
export const questions = new Map(bank.flatMap((w) => w.questions).map((q) => [q.id, q]));
export const idsOf = (week) => bank.find((w) => w.week === week).questions.map((q) => q.id);
const other = (q) => q.options.find((o) => o.key !== q.answer).key;

// Go through a list of questions the way a page does, a minute for each. `missed` are
// the ids answered wrongly the first time, `left` how many are still to answer.
export function answerAll(doc, key, ids, { at, missed = [], mode, atEnd = false, mix = false, left = 0 }) {
  let [now, d] = [at, startSitting(doc, key, { ids, atEnd, mix }, at)];
  const say = (id, right, how) => {
    const q = questions.get(id);
    const pick = right ? q.answer : other(q);
    now += 60_000;
    d = recordAnswer(pickInSitting(d, key, id, pick, now), id, { correct: right, pick, mode: how, test: testFor(q.week, now) }, now);
    if (tally(sitting(d, key), questions).complete) d = fileSitting(d, key, now);
    d = moveOnInSitting(d, key, now);
  };
  for (const id of ids.slice(0, ids.length - left)) say(id, !missed.includes(id), mode);
  if (!atEnd && !left) for (const id of missed) say(id, true, 'retry');
  return { doc: d, at: sitting(d, key).filed, ...tally(sitting(d, key), questions) };
}

// A finished week; `missed` counts how many of its first questions went wrong.
export function finishWeek(doc, week, { at, missed = 0 }) {
  const ids = idsOf(week);
  const { doc: d, at: finished, right, total } = answerAll(doc, `week-${week}`, ids, { at, missed: ids.slice(0, missed), mode: 'week' });
  return addAttempt(d, week, { at: finished, score: right, total });
}

export const someone = () => emptyDoc(TERM.id);

// What a device has stored when the site opens on it for the first time.
export const onDevice = (page, doc) => page.addInitScript(([key, value]) => {
  if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
}, [DOC_KEY, JSON.stringify({ doc })]);
