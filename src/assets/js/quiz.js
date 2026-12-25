// One engine for every page that asks questions: a week, a review session, a
// practice test.
//
// It keeps no state of its own. What was asked and answered is a sitting in the
// student's progress (doc.js), written with every answer. So a reload, a dead
// battery or picking up the phone after the laptop all continue at the same
// question.

import { lampText } from './app.js';
import { fileSitting, moveOnInSitting, newSitting, pickInSitting, recordAnswer, recordGuess, sitting, startSitting } from './doc.js';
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
//   show()       go on with the sitting there is; with `{ at }`, the one started then
//   begin(setup) start a new one: { ids, atEnd, mix } (newSitting)
// Both move the focus to what they show, except with `{ arriving: true }`, for a
// page that has just been opened.
export function createQuiz(root, { store, key, questions, mode, back, complete = (doc) => doc, finish, note = () => null }) {
  let shown = { phase: null }; // what is on screen: { phase, id, again, options }
  let last = { at: null, answered: 0 }; // when it last asked something: which sitting, and the first answers in it that this page knows of
  let drawnAt = 0;
  let mine = null; //    the sitting on screen, by its start
  let planned = null; // { s, instead, after }: begun on this page, but nothing answered yet
  let open = false; //   until the page asks for it, the root is the page's own
  let acting = false; // the change being made is this page's own

  // A double tap must not go through to the button that takes the first one's place.
  const tooSoon = () => performance.now() - drawnAt < DOUBLE_TAP_MS;

  // A new sitting is stored with its first answer: someone who only looks at a
  // week hasn't started it. And should an earlier one still turn up, from another
  // device or from before the browser was cleared, then that is the one to go on
  // with, and the one planned here is dropped.
  const stored = (doc = store.doc) => sitting(doc, key, mine);
  const stillPlanned = (doc = store.doc) => planned !== null && (sitting(doc, key, planned.instead)?.at ?? 0) === planned.after;
  const current = (doc) => (stillPlanned(doc) ? planned.s : stored(doc));

  // Does the question on screen still have to be answered in this sitting?
  const waits = (s) => s !== null && s.ids.includes(shown.id)
    && (shown.again ? Boolean(s.picks[shown.id]) && !s.again[shown.id] : !s.picks[shown.id]);

  function change(fn) {
    acting = true;
    try { store.update(fn); } finally { acting = false; }
  }

  // Every question has a first answer: the result goes on record. That is usually
  // when the last one is given. But it can also turn out when a page opens: two
  // devices had half each, or the one question left has been taken out of the bank.
  const unrecorded = (s) => s && !s.filed && tally(s, questions).complete;
  function recorded(doc, now) {
    const s = stored(doc);
    if (!unrecorded(s)) return doc;
    mine = s.at; // of those that were read as one, the one that stays
    const filed = fileSitting(doc, key, now, mine);
    return complete(filed, s, sitting(filed, key, mine).filed);
  }

  function begin(setup, how) {
    open = true;
    const instead = shown.phase === 'done' ? null : mine;
    const there = sitting(store.doc, key, instead);
    // After a result, one that was begun on another device may still wait to be
    // finished. Then that is the next.
    const waiting = shown.phase === 'done' && there !== null && !there.filed;
    planned = waiting ? null : { s: newSitting(setup, store.now()), instead, after: there?.at ?? 0 };
    mine = null;
    last.answered = 0;
    draw(how);
  }

  function draw({ arriving = false } = {}) {
    if (!stillPlanned()) {
      planned = null;
      if (unrecorded(stored())) change(recorded);
      mine = stored()?.at ?? null;
    }
    const s = current();
    if (!s) return;
    const at = position(s, questions);
    // The answers stay where they were while the same question is on screen.
    const options = at.phase === 'done' ? null
      : shown.id === at.id && shown.again === at.again && shown.phase === 'ask' ? shown.options : arrange(questions.get(at.id), s, at.again);
    const before = shown.phase;
    shown = { phase: at.phase, id: at.id, again: at.again, options };
    drawnAt = performance.now();
    if (at.phase === 'done') { finish(root, s, { arriving }); return; }
    const q = questions.get(at.id);
    if (at.phase === 'result') { result(s, at, q, options); return; }

    // Has the place moved because of answers that weren't given here?
    const { answered } = tally(s, questions);
    const added = !arriving && before !== null && answered > last.answered;
    ask(s, at, q, options, added ? 'Your earlier answers have been added.' : (arriving || !answered || s.at !== last.at) && note());
    last = { at: s.at, answered };
    if (arriving) return;
    goTo($('.quiz-n', root), { scroll: false });
    $('.quiz', root).scrollIntoView({ block: 'start' });
  }

  // Answers have come in from another tab or another device. A question that has
  // been answered there gives way to the next one. But as long as it hasn't, it stays,
  // with what is chosen; and so does an explanation or a result, until it has been read.
  store.subscribe(() => {
    if (!open || acting || !root.isConnected) return;
    if (shown.phase === null || (shown.phase === 'ask' && !waits(current()))) draw();
    else if (shown.phase === 'ask') $('.quiz-bar .sheet', root).replaceWith(smallSheet(current(), questions, shown.id));
  });

  function drawBar(s, at) {
    return h('div', { class: 'quiz-bar' },
      h('a', { href: back.href }, back.text),
      h('h2', { class: 'quiz-n' }, at.again ? `Second try, ${at.n} of ${at.of}` : `Question ${at.n} of ${at.of}`),
      lampText(),
      smallSheet(s, questions, at.id));
  }

  // The question and its answers; with `answer`, how it turned out.
  function choices(q, options, { picked = null, answer = null } = {}) {
    const stem = stemOf(q).filter(Boolean);
    return h('fieldset', { 'aria-labelledby': stem.at(-1).id, 'aria-describedby': stem.length > 1 && stem[0].id }, stem, options.map((o) => {
      const state = answer === null ? null : o.key === answer ? 'right' : o.key === picked ? 'wrong' : null;
      const tag = state && (state === 'wrong' ? 'Your answer' : o.key === picked ? 'Your answer, correct' : 'Correct answer');
      return h('label', { class: state ? `option ${state}` : 'option' },
        h('input', { type: 'radio', name: 'answer', value: o.key, checked: o.key === picked, disabled: answer !== null }),
        h('span', { class: 'keycap', 'aria-hidden': 'true' }, o.letter),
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
      let doc = was;
      if (stillPlanned(was)) {
        doc = startSitting(was, key, s, s.at, planned.instead);
        mine = Number(Object.keys(doc.open[key].starts).find((start) => !was.open[key]?.starts[start]));
        planned = null;
      }
      // Answered a moment ago in another tab or on another device? Then that
      // counts, and this page catches up.
      if (!waits(stored(doc))) return was;
      if (!at.again) last.answered += 1;
      return recorded(recordAnswer(pickInSitting(doc, key, q.id, pick, now, mine), q.id, {
        correct: pick === q.answer, pick, mode: at.again ? 'retry' : mode, test: testFor(q.week, now),
      }, now), now);
    });
    draw();
  }

  function result(s, at, q, options) {
    const pick = at.again ? s.again[q.id] : s.picks[q.id];
    const right = pick === q.answer;
    const { complete: allAnswered, total, right: score, missed } = tally(s, questions);
    const missedBefore = !right && !at.again && (store.doc.seen[q.id]?.wrong.length ?? 0) > 1;

    const verdict = h('h3', { class: right ? 'verdict right' : 'verdict wrong' }, mark(right), right ? 'Affirmative. That’s right.' : 'I’m sorry. That’s not it.');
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
    show({ at = null, ...how } = {}) {
      open = true;
      mine = at;
      draw(how);
    },
    begin,
    // Would reloading the page now take something away, or move it under someone's eyes?
    busy: () => !document.hidden || Boolean($('input[name="answer"]:checked:enabled, .feedback-form:not([hidden])', root)),
  };
}
