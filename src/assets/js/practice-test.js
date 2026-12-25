// The practice test for one of the tests: before it starts, and its result. The
// questions in between are quiz.js.

import bank from './bank/all.js';
import { keepOpenWhile, openWeeks, ready, savedLine, started, store, sync } from './app.js';
import { addTest, sitting } from './doc.js';
import { $, fill, goTo, h } from './dom.js';
import { byWeek, draw, TEST_LENGTH, weakest, weeksFor } from './draw.js';
import { lookBackAt } from './question.js';
import { createQuiz } from './quiz.js';
import { sheet } from './sheet.js';
import { position, tally } from './sitting.js';
import { PRACTICE_TEST_DAYS, practiceTestDay, practiceTestOpen } from './status.js';
import { currentSet, longDate, SETS, testKey, weekRange, zoned } from './term.js';
import { count, moment, onDay } from './words.js';

const questions = new Map(bank.flatMap((w) => w.questions).map((q) => [q.id, q]));
const named = () => SETS.find((s) => `#${testKey(s)}` === location.hash);

await ready;
const set = named() ?? currentSet(store.now());
const key = testKey(set);
const root = $('#test');
const above = h('div');
root.before(above);
$('h1').textContent = `Practice test for ${set.test}`;

const newQuiz = () => createQuiz(root, {
  store,
  key,
  questions,
  mode: 'practice',
  back: { href: '/', text: 'All weeks' },
  complete(doc, s, now) {
    const { right, total } = tally(s, questions);
    return addTest(doc, { at: now, score: right, total, label: key });
  },
  finish: result,
});
let quiz = newQuiz();

const button = (text, onclick, kind = '') => h('button', { type: 'button', class: `btn ${kind}`, onclick }, text);

// ---------- before it starts ----------

let running = false; // from then on the page is the quiz's

// A test goes on wherever it was. A result comes back after a reload, or on the way back
// to it (this entry in the browser's history says so), but not on the next visit: that
// begins at the start, where the result is one of the earlier ones.
function open(how) {
  const s = sitting(store.doc, key);
  running = s !== null && (!s.filed || history.state?.result === true);
  if (running) {
    if (position(s, questions).phase !== 'done') fill(above, offerNewOne(s));
    quiz.show(how);
  } else {
    put(practiceTestOpen(set, openWeeks(), store.now()) ? start() : notYet(), earlier('h2', results(), s), others());
  }
}

// Only when it says something else: news from another device must not take the focus
// off the button.
function put(...content) {
  const next = h('div', {}, content);
  if (next.textContent !== root.textContent) fill(root, ...next.childNodes);
}

function start() {
  const weeks = weeksFor(set, openWeeks());
  const all = weeks.flatMap((w) => w.ids).length;
  const which = `${all > TEST_LENGTH ? TEST_LENGTH : `All ${all}`} questions from ${weekRange({ weeks: weeks.map((w) => w.week) })}`;
  return [
    h('p', {}, `${which}, mixed. You see the results at the end. You cannot go back to change an answer. It does not change your completion record.`),
    h('p', { class: 'actions' }, button('Start practice test', begin, 'primary')),
  ];
}

function begin() {
  running = true;
  history.replaceState(null, '');
  onlyTheQuiz();
  const last = Object.keys(sitting(store.doc, key)?.picks ?? {});
  quiz.begin({ ids: draw(weeksFor(set, openWeeks()), store.doc, { last }), atEnd: true, mix: true });
}

function onlyTheQuiz() {
  fill(above);
  root.hidden = false;
}

function notYet() {
  const day = practiceTestDay(set);
  return [
    h('p', {}, day && zoned(day) > store.now()
      ? `This practice test opens on ${longDate(day)}, ${PRACTICE_TEST_DAYS / 7} weeks before ${set.test}.`
      : `This practice test opens when all of its weeks are open: ${weekRange(set)}.`),
    h('p', { class: 'actions' }, h('a', { class: 'btn', href: '/' }, 'All weeks')),
  ];
}

function others() {
  const open = SETS.filter((s) => s !== set && practiceTestOpen(s, openWeeks(), store.now()));
  return open.map((s) => h('p', { class: 'tools' }, h('a', { href: `#${testKey(s)}` }, `Practice test for ${s.test}`)));
}

// ---------- one that was not finished ----------

function offerNewOne(s) {
  const line = h('p', { class: 'tools' }, h('span', {}, `Started: ${moment(s.at, store.now())}`), h('button', { type: 'button', class: 'link', onclick: ask }, 'Start over'));
  function ask() {
    const { answered, total } = tally(sitting(store.doc, key), questions);
    const panel = h('div', { class: 'panel' },
      h('p', {}, `You have answered ${answered} of ${count(total, 'question')}. If you start over, you get a new test and cannot come back to this one.`),
      h('p', { class: 'actions' }, button('Start over', begin, 'danger'), button('Go on with this one', goOn)));
    fill(above, panel);
    root.hidden = true;
    goTo(panel);
  }
  function goOn() {
    fill(above, line);
    root.hidden = false;
    $('button', line).focus();
  }
  return line;
}

// ---------- the result ----------

function result(box, s, { arriving }) {
  history.replaceState({ result: true }, '');
  onlyTheQuiz();
  const { ids, right, total, missed } = tally(s, questions);
  const rows = byWeek(s, questions);
  const first = weakest(rows);
  const title = h('h2', { class: 'finish-title' }, 'Your result');
  fill(box, h('section', { class: 'finish' },
    h('div', { class: arriving ? 'report' : 'report just-done' },
      title,
      h('p', { class: 'score' }, h('strong', {}, `${right} of ${total}`), ' correct'),
      sheet(s, questions),
      arriving ? h('p', { class: 'saved-line' }, `Finished: ${moment(s.filed, store.now())}`) : savedLine()),
    h('div', { class: 'by-week' }, h('table', {},
      h('caption', { class: 'sr-only' }, 'Your result by week'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Week'), h('th', { scope: 'col' }, 'Correct'))),
      h('tbody', {}, rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, `Week ${r.week}`), h('td', {}, `${r.right} of ${r.total}`)))))),
    first && h('p', {}, `Go over week ${first.week} (${bank.find((w) => w.week === first.week).title}) first.`),
    h('p', {}, comingBack(missed)),
    h('p', { class: 'actions' }, first && h('a', { class: 'btn primary', href: `/week-${first.week}/` }, `Go to week ${first.week}`), another(first ? '' : 'primary')),
    earlier('h3', results().filter((r) => r.at < s.filed)),
    h('section', { class: 'look-back', 'aria-labelledby': 'look-back' },
      h('h3', { id: 'look-back' }, 'Look back'),
      ids.map((id, i) => lookBackAt(questions.get(id), { store, s, number: i + 1 })))));
  if (arriving) return;
  goTo(title);
  sync.run(); // now, not after the usual wait for more
}

// A second one can be waiting already: begun on another device, before this one was finished.
function another(kind) {
  const waiting = () => !sitting(store.doc, key).filed;
  const next = () => {
    if (!waiting()) { begin(); return; }
    quiz = newQuiz();
    open();
  };
  return button(waiting() ? 'Go on with your other practice test' : 'Take another practice test', next, kind);
}

function comingBack(missed) {
  if (!missed.length) return 'All correct.';
  const waiting = missed.map((id) => store.doc.review[id]).filter((x) => x?.idx === 0);
  if (waiting.length < missed.length) return null; // looking back at it later: some have been reviewed since
  const which = missed.length === 1 ? 'The question you missed' : `The ${missed.length} questions you missed`;
  const [{ due }] = waiting;
  if (due <= store.now()) return `${which} ${missed.length === 1 ? 'is' : 'are'} due for review.`;
  return `${which} will come back for review ${onDay(due, store.now())}.`;
}

// → [{ at, score, total }] for this test, the latest first
function results() {
  return Object.entries(store.doc.tests).filter(([, r]) => r.label === key).map(([at, r]) => ({ at: Number(at), ...r })).sort((a, b) => b.at - a.at);
}

// One line each. The questions of the last one, `s`, are still there to look back at.
function earlier(heading, list, s = null) {
  const lookBack = () => {
    history.replaceState({ result: true }, '');
    open({ arriving: true });
    goTo($('.finish-title'));
  };
  return list.length > 0 && [
    h(heading, {}, 'Earlier results'),
    h('ul', { class: 'rows' }, list.map((r) => h('li', { class: 'tools' },
      h('span', {}, `${moment(r.at, store.now())}: ${r.score} of ${r.total}`),
      r.at === s?.filed && h('button', { type: 'button', class: 'link', onclick: lookBack }, 'Look back')))),
  ];
}

open({ arriving: true });
const redraw = () => { if (!running) open(); };
store.subscribe(redraw);
document.addEventListener('visibilitychange', redraw);
addEventListener('hashchange', () => {
  const asked = location.hash ? named() : currentSet(store.now());
  // "Skip to the content" only moves down the page: the address goes on naming the test.
  if (!asked) history.replaceState(null, '', `#${key}`);
  else if (asked !== set) location.reload();
});
keepOpenWhile(() => quiz.busy());
started();
