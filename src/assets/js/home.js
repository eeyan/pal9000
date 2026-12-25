// The Practice page: what to do next, and how every week stands. The page itself
// lists the weeks; this fills in the student's part.

import weeks from './bank/index.js';
import { notice, onlyHere, ready, started, store, sync } from './app.js';
import { isEmpty } from './doc.js';
import { $, $$, fill, h } from './dom.js';
import { installHint } from './install.js';
import { nextStep, practiceTestOpen, setStatus, weekStatus } from './status.js';
import { isOpen, longDate, SETS, TERM, testKey, testTitle } from './term.js';
import { count, date, onDay } from './words.js';

// PAL says hello, by the clock of the student's device.
function hello(now) {
  const hour = new Date(now).getHours();
  return hour < 4 || hour >= 17 ? 'Good evening.' : hour < 12 ? 'Good morning.' : 'Good afternoon.';
}

const titleOf = (week) => weeks.find((w) => w.week === week)?.title;
const button = (href, text) => h('p', { class: 'actions' }, h('a', { class: 'btn primary', href }, text));

function drawNext() {
  const now = store.now();
  const step = nextStep(store.doc, weeks, now);
  const set = step.set && testTitle(step.set);
  const reviews = step.due > 0 && step.kind !== 'review'
    && h('p', { class: 'next-review' }, h('a', { href: '/review/' }, `Review ${count(step.due, 'question')} due today`));
  const parts = {
    submit: () => [`Your record for ${step.set.test} is ready.`, `Submit it on ${TERM.lms}.`, button(`/progress/#${testKey(step.set)}`, 'Open your record')],
    resume: () => [`Shall we finish week ${step.week}?`,
      [titleOf(step.week), h('br'), !step.left ? 'Every question is answered. Open it to see your result.'
        : step.best ? `${count(step.left, 'question')} to go in your new try. Your best score, ${step.best.score} of ${step.best.total}, is kept.`
          : `${count(step.left, 'question')} to go.`],
      button(`/week-${step.week}/`, `Continue week ${step.week}`)],
    start: () => [`Week ${step.week} is next.`, titleOf(step.week), button(`/week-${step.week}/`, `Start week ${step.week}`)],
    again: () => [`Shall we try week ${step.week} again?`, [titleOf(step.week), h('br'), 'It is not complete yet. Your best score is kept.'], button(`/week-${step.week}/`, `Open week ${step.week}`)],
    practice: () => [`Shall we practice for ${step.set.test}?`, `All ${count(step.set.weeks.length, 'week')} done. A practice test shows what to go over again.`, button(`/practice-test/#${testKey(step.set)}`, `Practice test for ${set}`)],
    review: () => ['Shall we review?', `${count(step.due, 'question')} due today.`, button('/review/', 'Open review')],
    clear: () => ['Nothing is due.', step.next ? `You are up to date. Your next review is ${onDay(step.next, now)}.` : 'You are up to date.', null],
  };
  const [title, text, action] = parts[step.kind]();
  // Someone new gets the page's own introduction, with the same button.
  const known = !isEmpty(store.doc);
  const welcome = weeks.some((w) => isOpen(w.week, now)) ? 'Ready to practice?' : 'No week is open yet.';
  fill($('#next h1'), h('span', { class: 'hello' }, hello(now)), ` ${known ? title : welcome}`);
  $('#next').classList.toggle('known', known);
  if (!known) { fill($('#next-action'), action); return; }
  fill($('#next-text'), text);
  fill($('#next-action'), action, reviews);
}

const WEEK = {
  soon: ({ opens }, now) => [opens ? `Opens ${date(opens, now)}` : 'Not open yet', 'soon'],
  new: ({ total }) => [count(total, 'question'), 'new'],
  started: ({ answered, total, best }) => [`${best ? `${best.score} of ${best.total}. New try: ` : ''}${answered} of ${total} answered`, 'started'],
  below: ({ best }) => [`${best.score} of ${best.total}, take it again`, 'below'],
  complete: ({ best }) => [`Done, ${best.score} of ${best.total}`, 'complete'],
};

function drawWeeks() {
  const now = store.now();
  for (const row of $$('[data-week]')) {
    const w = weeks.find((x) => x.week === Number(row.dataset.week));
    const status = weekStatus(store.doc, w, now);
    const [text, state] = WEEK[status.state](status, now);
    row.dataset.state = state;
    if (state === 'soon') row.removeAttribute('href');
    else row.setAttribute('href', `/week-${w.week}/`);
    $('.week-state', row).textContent = text;
  }
}

function drawSets() {
  const now = store.now();
  const open = weeks.filter((w) => isOpen(w.week, now));
  for (const set of SETS) {
    const box = $(`[data-set="${set.set}"]`);
    if (!box) continue;
    const { complete, of, over, submitted } = setStatus(store.doc, set, now);
    const by = set.due ?? set.testDate;
    $('.set-count', box).textContent = isEmpty(store.doc) ? '' : `${complete} of ${of} done`;
    $('.set-due', box).textContent = submitted === 'yes' ? 'Submitted'
      : submitted === 'changed' && !over ? `Your record has changed since you submitted it. Submit it again${by ? ` by ${longDate(by)}` : ''}.`
        : !by ? 'Date to be announced' : over ? `Closed ${longDate(by)}` : `Submit by ${longDate(by)}`;
    $('.set-test', box).hidden = !practiceTestOpen(set, open, now);
  }
}

// (Not before a week is finished: until then there is little to lose.)
function drawKey() {
  notice('key', onlyHere() && store.kept && Object.keys(store.doc.done).length > 0
    && ['Your progress is saved online, but only this browser can open it. ', h('a', { href: '/settings/#key' }, 'Save your recovery key')]);
}

function draw() {
  drawNext();
  drawWeeks();
  drawSets();
  drawKey();
  $('#connect-hint').hidden = !isEmpty(store.doc);
}

// With nothing on this device, the server may still have something: until it has
// answered, the page says nothing about what was done.
if (!isEmpty(store.doc)) draw();
await ready;
draw();
store.subscribe(draw);
sync.subscribe(drawKey);
document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
installHint($('#install'));
started();
