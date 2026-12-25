// The Review page: what is due today, and the study guide, where every question the
// student has answered can be found again, practiced and printed. A session takes the
// place of both until it is over.

import bank from './bank/all.js';
import { dueNow, keepOpenWhile, openIds, openWeeks, ready, savedLine, started, store, sync } from './app.js';
import { clearedIds, nextDueAt, noteOf, queuedIds, sitting } from './doc.js';
import { $, $$, fill, goTo, h, say } from './dom.js';
import { draw, TEST_LENGTH } from './draw.js';
import { addressOf, inWords, listOf, readFilter } from './guide.js';
import { printout } from './printout.js';
import { lookBackAt } from './question.js';
import { createQuiz } from './quiz.js';
import { sheet } from './sheet.js';
import { position, tally } from './sitting.js';
import { practiceTestOpen } from './status.js';
import { currentSet, testKey } from './term.js';
import { count, onDay } from './words.js';

const SESSION = 8; // questions in one review

const all = bank.flatMap((w) => w.questions);
const questions = new Map(all.map((q) => [q.id, q]));
const start = $('#start');

const button = (text, onclick, kind = '') => h('button', { type: 'button', class: `btn ${kind}`, onclick }, text);

// Only when it says something else: news from another device must not take the focus
// off a button.
function put(box, ...content) {
  const next = h('div', {}, content);
  if (next.textContent !== box.textContent) fill(box, ...next.childNodes);
}

// ---------- where the reader is ----------
// The filters are in the address, so that a link can lead to them. What else is on
// screen goes with the entry in the browser's history, so that Back, Forward and a
// reload find it again: { session, result }, the session if there is one, and whether
// it has come to its result.

let filter = readFilter(location.search);
let session = null; // 'review', 'practice', or null for the start

function go(to) {
  if (session || addressOf(to) !== addressOf(filter)) history.pushState({ session: null }, '', addressOf(to));
  arrive();
}

function arrive() {
  filter = readFilter(location.search);
  if (stillThere(history.state)) { show(history.state.session); return; }
  const from = session;
  if (from) root.replaceWith(start);
  [session, quiz] = [null, null];
  drawStart({ afresh: true });
  if (from) goTo(from === 'practice' ? $('#study-guide-title') : $('h1'));
  else say(inWords(listed.size, wanted()));
}

addEventListener('popstate', () => {
  // An entry that isn't ours comes from "Skip to the content", which only moves down the page.
  if (history.state) arrive();
  else history.replaceState({ session }, '');
});

// Links to this page change what is on it, without loading it again.
document.addEventListener('click', (event) => {
  const a = event.target.closest('a');
  if (!a || a.origin !== location.origin || a.pathname !== '/review/' || a.hash) return;
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  go(readFilter(a.search));
});

// ---------- sessions ----------

let root = null;
let quiz = null;

// Is there something left to answer? (Not if only the last explanation was still on screen.)
const unfinished = (key) => { const s = sitting(store.doc, key); return s !== null && position({ ...s, on: null }, questions).phase !== 'done'; };

// Is what an entry in the history showed still there? A session is stored with its first
// answer: without one, all there is may be the result of the session before it.
function stillThere({ session: key, result }) {
  const s = key && sitting(store.doc, key);
  return Boolean(s) && (result === true || position(s, questions).phase !== 'done');
}

// Go on with the session there is, or with `setup` begin a new one.
function show(key, { setup = null, arriving = false } = {}) {
  const box = h('div');
  (session ? root : start).replaceWith(box);
  [session, root] = [key, box];
  quiz = createQuiz(box, {
    store, key, questions, mode: key, back: { text: 'Study guide', get href() { return addressOf(filter); } }, finish: (into, s, how) => finish(into, key, s, how),
  });
  if (setup) quiz.begin(setup, { arriving });
  else quiz.show({ arriving });
}

function resume(key) {
  history.pushState({ session: key }, '');
  show(key);
}

function begin(key) {
  const ids = key === 'review' ? dueNow().slice(0, SESSION) : fromList();
  if (!ids.length) { go(filter); return; } // answered on another device a moment ago
  if (session === key) history.replaceState({ session: key }, '');
  else history.pushState({ session: key }, '');
  show(key, { setup: { ids, mix: true } });
}

// Some of the questions in the list, others than the last time if there are enough.
function fromList() {
  const weeks = bank.map((w) => ({ week: w.week, ids: w.questions.map((q) => q.id).filter((id) => listed.has(id)) }));
  return draw(weeks, store.doc, { last: Object.keys(sitting(store.doc, 'practice')?.picks ?? {}) });
}

function finish(box, key, s, { arriving }) {
  if (box.isConnected) history.replaceState({ session: key, result: true }, '');
  const { ids, right, total } = tally(s, questions);
  const due = dueNow().length;
  const title = h('h2', { class: 'finish-title' }, key === 'review' ? 'Review complete' : 'Practice complete');
  fill(box, h('section', { class: 'finish' },
    h('div', { class: arriving ? 'report' : 'report just-done' },
      title,
      h('p', { class: 'score' }, h('strong', {}, `${right} of ${total}`), ' correct on the first try'),
      sheet(s, questions),
      savedLine()),
    h('p', {}, comingBack(ids)),
    h('p', { class: 'actions' },
      key === 'practice' ? button('Practice again', () => begin('practice'), 'primary')
        : due ? button(`Review ${Math.min(due, SESSION)} more`, () => begin('review'), 'primary')
          : h('a', { class: 'btn primary', href: '/' }, 'Go to Practice'),
      h('a', { class: 'btn', href: addressOf(filter) }, 'Study guide')),
    h('section', { class: 'look-back', 'aria-labelledby': 'look-back' },
      h('h3', { id: 'look-back' }, 'Look back'),
      ids.map((id, i) => lookBackAt(questions.get(id), { store, s, number: i + 1 })))));
  if (arriving) return;
  goTo(title);
  sync.run(); // now, not after the usual wait for more
}

function comingBack(ids) {
  const now = store.now();
  const soon = ids.map((id) => store.doc.review[id]).filter((x) => x?.idx === 0);
  if (soon.length) return `${count(soon.length, 'question')} will come back ${onDay(soon[0].due, now)}.`;
  const at = nextDueAt(store.doc, openIds());
  return at > now ? `All correct. Your next review is ${onDay(at, now)}.` : 'All correct.';
}

// ---------- what is due ----------

function drawDue() {
  const due = dueNow().length;
  const [text, action] = unfinished('review') ? ['Your last review is not finished.', button('Continue review', () => resume('review'), 'primary')]
    : due ? [`${count(due, 'question')} due today${due > SESSION ? `, ${SESSION} at a time` : ''}.`, button('Start review', () => begin('review'), 'primary')]
      : [nothingDue(), otherwise()];
  put($('#due'), h('p', {}, text), action && h('p', { class: 'actions' }, action));
}

function nothingDue() {
  const waiting = queuedIds(store.doc, openIds()).length;
  if (waiting) {
    const when = onDay(nextDueAt(store.doc, openIds()), store.now());
    return `Nothing to review today. ${waiting === 1 ? `1 question is scheduled. It is due ${when}.` : `${waiting} questions are scheduled. The next is due ${when}.`}`;
  }
  if (clearedIds(store.doc).length) return 'Nothing to review. You cleared your review questions. In Settings you can bring them back.';
  if (Object.keys(store.doc.review).length) return 'Nothing left to review. You answered every question correctly the last time it came back.';
  return 'Nothing to review yet. Finish a week, and its questions will appear here when they are due.';
}

// The night before a test there may be nothing due, and still every reason to practice.
function otherwise() {
  const set = currentSet(store.now());
  if (!Object.keys(store.doc.seen).length) return h('a', { class: 'btn primary', href: '/' }, 'Go to Practice');
  return practiceTestOpen(set, openWeeks(), store.now()) && h('a', { class: 'btn primary', href: `/practice-test/#${testKey(set)}` }, `Practice test for ${set.test}`);
}

// ---------- the study guide ----------

const words = $('#find-words');
const weekField = $('#find-week');
const wanted = () => ({ ...filter, words: words.value });
const cards = new Map(); // question id → its card; kept, so that what is open or being typed stays
let listed = new Set(); // the ids in the list

// `afresh` when the filters have changed. Otherwise nothing leaves the list: a question
// whose star is taken off must not disappear from under the finger.
function drawStart({ afresh = false } = {}) {
  const found = listOf(all, store.doc, wanted()).map((q) => q.id);
  listed = new Set(afresh ? found : [...listed, ...found]);
  drawDue();
  $('#guide').hidden = !Object.keys(store.doc.seen).length;
  drawFilters();
  drawActions();
  bank.forEach(drawWeek);
}

function drawFilters() {
  for (const a of $$('[data-show]')) {
    const like = { ...wanted(), show: a.dataset.show };
    a.href = addressOf(like);
    if (like.show === filter.show) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
    $('.n', a).textContent = listOf(all, store.doc, like).length;
  }
  const weeks = bank.filter((w) => w.week === filter.week || w.questions.some((q) => store.doc.seen[q.id]));
  put(weekField, h('option', { value: '' }, 'All weeks'), weeks.map((w) => h('option', { value: w.week }, `Week ${w.week}`)));
  weekField.value = filter.week ?? '';
}

function drawActions() {
  const n = listed.size;
  const searching = words.value.trim() !== '';
  const hint = { starred: ' Open a question and choose “Star this question” to find it here.', notes: ' Open a question to write one.' }[filter.show];
  $('#with-these').hidden = n === 0;
  $('#practice').textContent = n > TEST_LENGTH ? `Practice ${TEST_LENGTH} of these ${n} questions` : n === 1 ? 'Practice this question' : `Practice these ${n} questions`;
  put($('#nothing'), n === 0 && [
    h('p', {}, `${inWords(0, wanted())}.`, !searching && hint),
    searching && h('p', {}, button('Clear the search', () => { words.value = ''; search(); words.focus(); })),
  ]);
  put($('#unfinished'), unfinished('practice') && h('p', { class: 'tools' },
    h('span', {}, 'Your last practice is not finished.'), h('button', { type: 'button', class: 'link', onclick: () => resume('practice') }, 'Continue')));
}

function drawWeek(w) {
  const box = $(`.guide-week[data-week="${w.week}"]`);
  const s = sitting(store.doc, `week-${w.week}`);
  let below = null;
  for (let i = w.questions.length - 1; i >= 0; i -= 1) {
    const { id } = w.questions[i];
    if (!listed.has(id) && !cards.has(id)) continue;
    const card = cardFor(w.questions[i], s, i + 1);
    card.hidden = !listed.has(id);
    if (!card.isConnected) box.insertBefore(card, below);
    below = card;
  }
  box.hidden = !w.questions.some((q) => listed.has(q.id));
}

function cardFor(q, s, number) {
  const old = cards.get(q.id);
  if (old && (upToDate(old, q, s) || inUse(old))) return old;
  const card = lookBackAt(q, { store, s, number, open: old?.open });
  card.dataset.answer = `${s?.at} ${s?.picks[q.id]}`;
  old?.replaceWith(card);
  cards.set(q.id, card);
  return card;
}

const inUse = (card) => card.contains(document.activeElement) || $('.feedback-form:not([hidden])', card) !== null;

// What the student does in a card, it shows at once. This is about what was done
// elsewhere since it was drawn: in a session, in another tab, on another device.
function upToDate(card, q, s) {
  const [note, star] = [$('textarea', card), $('[aria-pressed]', card)];
  return card.dataset.answer === `${s?.at} ${s?.picks[q.id]}`
    && (!note || note.value.trim() === noteOf(store.doc, q.id))
    && (!star || star.getAttribute('aria-pressed') === String(store.doc.stars[q.id]?.on === true));
}

weekField.addEventListener('change', () => go({ ...filter, week: Number(weekField.value) || null }));

let quiet = null;
function search() {
  drawStart({ afresh: true });
  clearTimeout(quiet);
  quiet = setTimeout(() => say(inWords(listed.size, wanted())), 700);
}
words.addEventListener('input', search);
$('#find').addEventListener('submit', (event) => { event.preventDefault(); words.blur(); }); // puts the phone's keyboard away

$('#practice').addEventListener('click', () => begin('practice'));

function preparePrintout() {
  if (start.isConnected && listed.size) fill($('#printout'), printout(bank, listed, store.doc, inWords(listed.size, wanted())));
}
addEventListener('beforeprint', preparePrintout);
$('#print').addEventListener('click', () => { preparePrintout(); print(); });

// ---------- the page opens ----------

await ready;
drawStart({ afresh: true });
// A review that was left unfinished goes on, unless a link asks for the study guide.
if (!history.state) history.replaceState({ session: !location.search && unfinished('review') ? 'review' : null }, '');
if (stillThere(history.state)) show(history.state.session, { arriving: true });

const redraw = () => { if (start.isConnected) drawStart(); };
store.subscribe(() => queueMicrotask(redraw)); // once the click that caused it has done its part
document.addEventListener('visibilitychange', redraw);
keepOpenWhile(() => (quiz?.busy() ?? !document.hidden) || $('.feedback-form:not([hidden])') !== null);
started();
