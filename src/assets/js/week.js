// A week's page: its questions, one at a time, and how it went.

import { dueNow, keepOpenWhile, openWeeks, outbox, ready, savedLine, started, store, sync } from './app.js';
import { addAttempt, bestAttempt, isQueued, lastFinished, sitting } from './doc.js';
import { $, fill, goTo, h } from './dom.js';
import { keyCard } from './key-card.js';
import { lookBackAt } from './question.js';
import { createQuiz } from './quiz.js';
import { sheet } from './sheet.js';
import { tally } from './sitting.js';
import { countWeek } from './stats.js';
import { isComplete, setStatus, weekStatus } from './status.js';
import { goalFor, isOpen, longDate, opensAt, setForWeek, testKey, testTitle, TERM } from './term.js';
import { count, date, onDay } from './words.js';

const data = JSON.parse($('#week-data').textContent);
const { week } = data;
const questions = new Map(data.questions.map((q) => [q.id, q]));
const key = `week-${week}`;
const root = $('#quiz');

const quiz = createQuiz(root, {
  store,
  key,
  questions,
  mode: 'week',
  back: { href: '/', text: 'All weeks' },
  complete(doc, s, now) {
    countWeek(outbox, { week, doc, sitting: s, questions });
    const { right, total } = tally(s, questions);
    return addAttempt(doc, week, { at: now, score: right, total });
  },
  finish,
  note() {
    const best = bestAttempt(store.doc, week);
    return best && `You have finished this week before, with ${best.score} of ${best.total}. Your best score is kept.`;
  },
});

// The first time in the bank's order, the same for everyone; after that mixed.
const begin = (how) => quiz.begin({ ids: [...questions.keys()], mix: Boolean(bestAttempt(store.doc, week)) }, how);

function finish(box, s, { arriving }) {
  const { right, total, missed } = tally(s, questions);
  results(box, { right, total, missed, s, arriving });
  if (!arriving) sync.run(); // now, not after the usual wait for more
}

// `s` is null for a week whose answers aren't kept, only its result (restored
// from a completion record).
function results(box, { right, total, missed = [], s = null, arriving = false }) {
  const best = bestAttempt(store.doc, week);
  const complete = isComplete(best);
  const better = best && best.score / best.total > right / total;
  const title = h('h2', { class: 'finish-title' }, complete ? `Week ${week} complete` : `Week ${week} is not complete yet`);
  fill(box, h('section', { class: 'finish' },
    h('div', { class: arriving ? 'report' : 'report just-done' },
      title,
      h('p', { class: 'score' }, h('strong', {}, `${right} of ${total}`), ' correct on the first try'),
      s && sheet(s, questions),
      savedLine()),
    !complete && h('p', {}, `You need ${goalFor(total)} of ${total} to complete this week. Your best score is kept.`),
    better && h('p', {}, `Your best score, ${best.score} of ${best.total}, is kept.`),
    s && h('p', {}, comingBack(missed)),
    onward(complete),
    setLine(),
    complete && !arriving && keyCard(),
    s && h('section', { class: 'look-back', 'aria-labelledby': 'look-back' },
      h('h3', { id: 'look-back' }, 'Look back'),
      [...questions.values()].map((q, i) => lookBackAt(q, { store, s, number: i + 1 })))));
  if (!arriving) goTo(title);
}

// (Not those that are finished with, when the student looks at an old result.)
function comingBack(missed) {
  const waiting = (missed.length ? missed : [...questions.keys()]).map((id) => store.doc.review[id]).filter((x) => x && isQueued(x));
  const when = waiting.length > 0 && onDay(Math.min(...waiting.map((x) => x.due)), store.now());
  if (!missed.length) return when ? `All correct. These questions will come back for review ${when}.` : 'All correct.';
  if (!when) return null;
  const which = waiting.length < missed.length ? count(waiting.length, 'question') : missed.length === 1 ? 'The question you missed' : `The ${missed.length} questions you missed`;
  return `${which} will come back for review ${when}.`;
}

// What to do next: one button for that, and the way to try again.
function onward(complete) {
  const set = setForWeek(week);
  const status = setStatus(store.doc, set, store.now());
  const next = openWeeks().find((w) => set.weeks.includes(w.week) && w.week !== week && ['new', 'started'].includes(weekStatus(store.doc, w, store.now()).state));
  const due = dueNow().length;
  const go = (href, text) => h('a', { class: 'btn primary', href }, text);
  const again = (kind) => h('button', { type: 'button', class: `btn ${kind}`, onclick: () => begin() }, `Take week ${week} again`);
  if (!complete) return h('p', { class: 'actions' }, again('primary'), h('a', { class: 'btn', href: '/' }, 'All weeks'));
  return h('p', { class: 'actions' },
    status.complete === status.of && status.submitted !== 'yes' && !status.over ? go(`/progress/#${testKey(set)}`, `Submit for ${set.test}`)
      : next ? go(`/week-${next.week}/`, `Go to week ${next.week}`)
        : due ? go('/review/', `Review ${count(due, 'question')}`)
          : go('/', 'All weeks'),
    again('secondary'));
}

function setLine() {
  const set = setForWeek(week);
  const { complete, of, over } = setStatus(store.doc, set, store.now());
  const by = set.due ?? set.testDate;
  const when = by && !over ? ` Submit your completion record on ${TERM.lms} by ${longDate(by)}.` : '';
  return h('p', {}, `${testTitle(set)}: ${complete} of ${of} weeks done.${when}`);
}

function open() {
  const best = bestAttempt(store.doc, week);
  const s = sitting(store.doc, key);
  const done = lastFinished(store.doc, key);
  // A complete week shows its result, even if a few answers from before that have come
  // in from another device. (They are there when the student takes the week again.)
  if (s) quiz.show({ arriving: true, at: isComplete(best) && done?.filed >= s.t ? done.at : null });
  else if (best) results(root, { right: best.score, total: best.total, arriving: true });
  else begin({ arriving: true });
}

await ready;
if (isOpen(week, store.now())) {
  open();
} else {
  fill(root, h('p', {}, `This week opens on ${date(opensAt(week), store.now())}.`), h('p', {}, h('a', { class: 'btn', href: '/' }, 'All weeks')));
}
keepOpenWhile(quiz.busy);
started();
