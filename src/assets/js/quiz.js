// One engine for every page that asks questions: a week, a review session, a
// practice test.
//
// It keeps no state of its own. What was asked and answered is a sitting in the
// student's progress (doc.js), written with every answer. So a reload, a dead
// battery or picking up the phone after the laptop all continue at the same
// question.

import { lampText } from './app.js';
import { fileSitting, moveOnInSitting, pickInSitting, recordAnswer, recordGuess, sitting, startSitting } from './doc.js';
import { $, fill, goTo, h, say } from './dom.js';
import { answersOf, explanation, mark, reflection, sourceOf, starButton, stemOf } from './question.js';
import { reportProblem } from './report.js';
import { smallSheet } from './sheet.js';
import { arrange, position, tally } from './sitting.js';
import { testFor } from './term.js';

const DOUBLE_TAP_MS = 400;

// createQuiz(root, {
//   store,
//   key,        which sitting: 'week-4', 'review', 'test-1'
//   questions,  Map: question id → question
//   mode,       'week' | 'review' | 'practice', for the review schedule (doc.js)
//   back,       { href, text }: the way out
//   complete,   (doc, sitting, now) → doc: what to record, in the same write,
//               once every question has a first answer. `now` is when the last
//               was given
//   finish,     (root, sitting, { arriving }) draws the end
//   note,       () → something to say above the first question, or nothing
// })
// → { show, begin, busy }
//   show()       go on with the sitting there is
//   begin(setup) start a new one: { ids, label, atEnd, mix } (startSitting)
// Both move the focus to what they show, except with `{ arriving: true }`, for a
// page that has just been opened.
export function createQuiz(root, { store, key, questions, mode, back, complete = (doc) => doc, finish, note = () => null }) {
  let shown = { name: null, phase: null, answered: 0 }; // what is on screen
  let drawnAt = 0;
  let mine = null; //    the sitting on screen, by its start
  let planned = null; // { setup, s, after }: begun on this page, but nothing answered yet
  let open = false; //   until the page asks for it, the root is the page's own
  let acting = false; // the change being made is this page's own

  // (A sitting that shows its answers in the bank's order looks the same as any
  // other at that question; one with an order of its own doesn't.)
  const nameOf = (s, at) => `${at.phase} ${at.id} ${at.again} ${s.mix || at.again ? s.at : ''}`;
  // A double tap must not go through to the button that takes the first one's place.
  const tooSoon = () => performance.now() - drawnAt < DOUBLE_TAP_MS;

  // A new sitting is stored with its first answer: someone who only looks at a
  // week hasn't started it. And should an earlier one still turn up, from another
  // device or from before the browser was cleared, then that is the one to go on
  // with, and the one planned here is dropped.
  const stored = (doc = store.doc) => sitting(doc, key, mine);
  const stillPlanned = (doc) => planned !== null && (stored(doc)?.at ?? 0) === planned.after;
  const current = () => (stillPlanned() ? planned.s : stored());

  function change(fn) {
    acting = true;
    try { store.update(fn); } finally { acting = false; }
  }

  // Every question has a first answer: the result goes on record. That is usually
  // when the last one is given. But it can also turn out when a page opens: two
  // devices had half each, or the one question left has been taken out of the bank.
  const unrecorded = (s) => s && !s.filed && tally(s, questions).complete;
  function recorded(doc) {
    const s = stored(doc);
    return unrecorded(s) ? complete(fileSitting(doc, key, mine), s, s.t) : doc;
  }

  function begin(setup, how) {
    open = true;
    planned = { setup, s: sitting(startSitting(store.doc, key, setup, store.now()), key), after: stored()?.at ?? 0 };
    draw(how);
  }

  function draw({ arriving = false } = {}) {
    if (!stillPlanned()) {
      if (unrecorded(stored())) change(recorded);
      mine = stored()?.at ?? null;
    }
    const s = current();
    if (!s) return;
    const at = position(s, questions);
    const name = nameOf(s, at);
    if (name === shown.name) return;
    // More answers than were given here? Then the place has moved because of them.
    const { answered } = tally(s, questions);
    const added = !arriving && shown.name !== null && answered > shown.answered;
    shown = { name, phase: at.phase, answered };
    drawnAt = performance.now();
    if (at.phase === 'done') { finish(root, s, { arriving }); return; }
    const q = questions.get(at.id);
    const options = arrange(q, s, at.again);
    if (at.phase === 'result') { result(s, at, q, options); return; }
    ask(s, at, q, options, added ? 'Your earlier answers have been added.' : (arriving || !answered) && note());
    if (arriving) return;
    goTo($('.quiz-n', root), { scroll: false });
    $('.quiz', root).scrollIntoView({ block: 'start' });
  }

  // Answers have come in from another tab or another device. A question that has
  // been answered there gives way to the next one; but an explanation or a result
  // stays until the student has read it.
  store.subscribe(() => {
    if (open && !acting && (shown.phase === 'ask' || shown.phase === null)) draw();
  });

  function drawBar(s, at) {
    return h('div', { class: 'quiz-bar' },
      h('a', { href: back.href }, back.text),
      h('h2', { class: 'quiz-n' }, at.again ? `Second try, ${at.n} of ${at.of}` : `Question ${at.n} of ${at.of}`),
      lampText(),
      smallSheet(s, questions));
  }

  // The question and its answers; with `answer`, how it turned out.
  function choices(q, options, { picked = null, answer = null } = {}) {
    const stem = stemOf(q).filter(Boolean);
    return h('fieldset', { 'aria-labelledby': stem.at(-1).id, 'aria-describedby': stem.length > 1 && stem[0].id }, stem, options.map((o) => {
      const state = answer === null ? null : o.key === answer ? 'right' : o.key === picked ? 'wrong' : null;
      const tag = state && (state === 'wrong' ? 'Your answer' : o.key === picked ? 'Your answer, correct' : 'Correct answer');
      return h('label', { class: state ? `option ${state}` : 'option' },
        h('input', { type: 'radio', name: 'answer', value: o.key, checked: o.key === picked, disabled: answer !== null }),
        h('span', { class: 'bubble', 'aria-hidden': 'true' }, o.letter),
        h('span', { class: 'option-text' }, h('span', { class: 'sr-only' }, `${o.letter}. `), o.text),
        tag && h('span', { class: 'tag' }, tag));
    }));
  }

  function ask(s, at, q, options, words) {
    const label = !s.atEnd ? 'Check answer' : at.n === at.of ? 'Finish' : 'Next question';
    const problem = h('p', { class: 'problem', role: 'alert' });
    const form = h('form', { novalidate: true },
      choices(q, options),
      h('div', { class: 'dock' }, h('button', { class: 'btn primary', type: 'submit' }, label), problem));
    form.addEventListener('change', () => { problem.textContent = ''; });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (tooSoon()) return;
      const pick = new FormData(form).get('answer');
      if (!pick) { problem.textContent = 'Choose an answer first.'; return; }
      answer(s, at, q, pick);
    });
    fill(root, h('section', { class: 'quiz' }, drawBar(s, at), words && h('p', { class: 'quiz-note' }, words), form));
  }

  function answer(s, at, q, pick) {
    change((was, now) => {
      const doc = stillPlanned(was) ? startSitting(was, key, planned.setup, s.at) : was;
      // Answered a moment ago in another tab or on another device? Then that
      // counts, and this page catches up.
      const here = stored(doc);
      if (!here || nameOf(here, position(here, questions)) !== nameOf(s, at)) return was;
      shown.answered = tally(here, questions).answered + (at.again ? 0 : 1);
      return recorded(recordAnswer(pickInSitting(doc, key, q.id, pick, now, mine), q.id, {
        correct: pick === q.answer, pick, mode: at.again ? 'retry' : mode, test: testFor(q.week, now),
      }, now));
    });
    draw();
  }

  function result(s, at, q, options) {
    const pick = at.again ? s.again[q.id] : s.picks[q.id];
    const right = pick === q.answer;
    const { complete: allAnswered, total, right: score, missed } = tally(s, questions);
    const missedBefore = !right && !at.again && (store.doc.seen[q.id]?.wrong.length ?? 0) > 1;

    const verdict = h('h3', { class: right ? 'verdict right' : 'verdict wrong' }, mark(right), right ? 'Correct' : 'Not correct');
    const goOn = () => {
      if (tooSoon()) return;
      change((doc, now) => moveOnInSitting(doc, key, now, mine));
      draw();
    };
    // The heading has the focus now, so Enter there goes on.
    verdict.addEventListener('keydown', (event) => { if (event.key === 'Enter') goOn(); });

    fill(root, h('section', { class: 'quiz answered' },
      drawBar(s, at),
      choices(q, options, { picked: pick, answer: q.answer }),
      h('div', { class: 'result' },
        verdict,
        !right && answersOf(q, { options, pick }),
        missedBefore && h('p', {}, `You have missed this question before.${q.source ? ` To read about it again: ${q.source}.` : ''}`),
        explanation(q, { options, pick }),
        reflection(q, store),
        sourceOf(q),
        h('p', { class: 'tools' }, right && !at.again && guessed(q), starButton(q, store), reportProblem(q, { pick, options })),
        allAnswered && !at.again && missed.length > 0 && h('p', { class: 'panel' },
          `That was the last question. You answered ${score} of ${total} correctly. Next, a second try at ${missed.length === 1 ? 'the one' : `the ${missed.length}`} you missed.`)),
      h('div', { class: 'dock' }, h('button', { class: 'btn primary', type: 'button', onclick: goOn }, nextLabel(s, at)))));

    // Bring the result up unless it is in full view already.
    const box = verdict.getBoundingClientRect();
    goTo(verdict, { scroll: box.top < 0 || box.bottom > innerHeight * 0.45 });
  }

  function nextLabel(s, at) {
    const next = position({ ...s, on: null }, questions);
    if (next.phase === 'done') return 'See results';
    return next.again && !at.again ? 'Second try' : 'Next question';
  }

  // Right, but by luck: back to tomorrow's review. The score stays.
  function guessed(q) {
    const button = h('button', { type: 'button', class: 'link' }, 'I guessed');
    button.addEventListener('click', () => {
      store.update((doc, now) => recordGuess(doc, q.id, now, testFor(q.week, now)));
      button.replaceWith(h('span', {}, 'This question will come back tomorrow.'));
      say('This question will come back tomorrow.');
    });
    return button;
  }

  return {
    show(how) {
      open = true;
      draw(how);
    },
    begin,
    // Would reloading the page now take something away, or move it under someone's eyes?
    busy: () => !document.hidden || Boolean($('input[name="answer"]:checked:enabled, .feedback-form:not([hidden])', root)),
  };
}
