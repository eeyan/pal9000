// The parts a question is drawn from, wherever it appears: while answering it, in
// the results of a week or a practice test, and in the study guide.

import { h, svg } from './dom.js';
import { NOTE_MAX, noteOf, noteParts, setNote, setStar } from './doc.js';
import { reportProblem } from './report.js';
import { arrange, gist, splitStem } from './sitting.js';

export function mark(right) {
  return svg('svg', { class: 'tick', viewBox: '0 0 20 20', 'aria-hidden': 'true' }, svg('path', { d: right ? 'M3 11l4.5 4.5L17 5' : 'M4.5 4.5l11 11M15.5 4.5l-11 11' }));
}

export function stemOf(q, { id = q.id } = {}) {
  const { scenario, ask } = splitStem(q.stem);
  return [
    scenario && h('p', { class: 'scenario', id: `${id}-scenario` }, scenario),
    h('p', { class: 'ask', id: `${id}-ask` }, ask),
  ];
}

// Why it's right, and why the others aren't. `options` as shown (arrange());
// `pick` is what the student chose, null if nothing.
export function explanation(q, { options, pick = null }) {
  const of = (key) => options.find((o) => o.key === key);
  const right = of(q.answer);
  const chosen = of(pick);
  const others = options.filter((o) => o.key !== q.answer && o.key !== pick && q.feedback[o.key]);
  return [
    h('p', { class: 'why' }, q.feedback.correct),
    chosen && chosen !== right && q.feedback[chosen.key] && [h('h4', {}, `Why ${chosen.letter} is not correct`), h('p', {}, q.feedback[chosen.key])],
    others.length > 0 && h('details', { class: 'more' },
      h('summary', {}, 'Why the other answers are not correct'),
      h('dl', {}, others.map((o) => h('div', {}, h('dt', {}, `${o.letter}. ${o.text}`), h('dd', {}, q.feedback[o.key]))))),
  ];
}

// "Your answer" and "Correct answer", in full.
export function answersOf(q, { options, pick }) {
  const row = (label, o, kind) => o && h('div', { class: kind }, h('dt', {}, label), h('dd', {}, h('span', { class: 'letter' }, `${o.letter}. `), o.text));
  const [chosen, right] = [options.find((o) => o.key === pick), options.find((o) => o.key === q.answer)];
  return h('dl', { class: 'answers' }, chosen !== right && row('Your answer', chosen, 'wrong'), row('Correct answer', right, 'right'));
}

// Notes are saved while typing, and at the latest when the page goes away: before
// app.js sends what is left, hence `true`.
const unsaved = new Set();
const saveNotes = () => { for (const save of unsaved) save(); };
addEventListener('visibilitychange', saveNotes, true);
addEventListener('pagehide', saveNotes, true);

// A question to think about, and a place to write the answer down. The note comes
// back wherever the question does.
export function reflection(q, store) {
  const field = h('textarea', { rows: 3, maxlength: NOTE_MAX, id: `${q.id}-note`, 'aria-describedby': `${q.id}-note-hint` });
  // What the field shows, and which of the stored texts that is, as they were then
  // (setNote). What another tab or device writes meanwhile is something else, so it stays.
  let shown;
  let place;
  const show = () => {
    shown = noteOf(store.doc, q.id);
    place = { over: noteParts(store.doc, q.id) };
    field.value = shown;
  };
  show();
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    unsaved.delete(save);
    if (field.value === shown) return;
    store.update((d, now) => {
      const next = setNote(d, q.id, field.value, now, place);
      const begun = Object.keys(noteParts(next, q.id)).find((at) => !(at in noteParts(d, q.id)));
      if (begun) place = { at: begun, over: {} };
      return next;
    });
    shown = field.value;
  };
  // Before anything is typed: the latest there is.
  field.addEventListener('focus', () => { if (field.value === shown && shown !== noteOf(store.doc, q.id)) show(); });
  field.addEventListener('input', () => { unsaved.add(save); clearTimeout(timer); timer = setTimeout(save, 800); });
  field.addEventListener('change', save);
  return [
    q.reflect && [h('h4', {}, 'Reflection question'), h('p', {}, q.reflect)],
    h('details', { class: 'more note', open: shown !== '' },
      h('summary', {}, shown ? 'Your note' : 'Write a note'),
      h('label', { class: 'sr-only', for: field.id }, 'Your note on this question'),
      field,
      h('p', { class: 'small', id: `${q.id}-note-hint` }, 'Saved with your progress. Only you can see it.')),
  ];
}

export function starButton(q, store) {
  const text = (on) => (on ? 'Starred' : 'Star this question');
  const starred = () => store.doc.stars[q.id]?.on === true;
  const button = h('button', { type: 'button', class: 'link', 'aria-pressed': String(starred()) }, text(starred()));
  button.addEventListener('click', () => {
    store.update((d, now) => setStar(d, q.id, !starred(), now));
    button.setAttribute('aria-pressed', String(starred()));
    button.textContent = text(starred());
  });
  return button;
}

export function sourceOf(q) {
  return q.source && h('p', { class: 'small source' }, `Source: ${q.source}`);
}

// One question to look back at, folded up: what was asked, what the student
// answered, and why. `s` is the sitting it was answered in, or null.
export function lookBackAt(q, { store, s = null, number = null, open = false }) {
  const pick = s?.picks[q.id] ?? null;
  const options = arrange(q, s ?? { mix: false });
  const state = pick === null ? null : pick === q.answer ? 'right' : 'wrong';
  const body = () => [
    stemOf(q, { id: `back-${q.id}` }),
    h('ol', { class: 'choices' }, options.map((o) => h('li', { class: o.key === q.answer ? 'right' : o.key === pick ? 'wrong' : null },
      h('span', { class: 'bubble', 'aria-hidden': 'true' }, o.letter),
      h('span', {}, h('span', { class: 'sr-only' }, `${o.letter}. `), o.text),
      (o.key === q.answer || o.key === pick) && h('span', { class: 'tag' }, o.key === q.answer ? (o.key === pick ? 'Your answer, correct' : 'Correct answer') : 'Your answer')))),
    explanation(q, { options, pick }),
    reflection(q, store),
    sourceOf(q),
    h('p', { class: 'tools' }, starButton(q, store), reportProblem(q, { pick, options })),
  ];
  const card = h('details', { class: 'look', id: `look-${q.id}`, open },
    h('summary', {},
      number !== null && h('span', { class: 'look-n' }, String(number)),
      h('span', { class: 'look-ask' }, gist(q.stem)),
      state && h('span', { class: `look-state ${state}` }, mark(state === 'right'), state === 'right' ? 'Correct' : 'Not correct')));
  // Drawn when it's first opened: a study guide has a hundred of these.
  const draw = () => { if (card.children.length === 1) card.append(h('div', { class: 'look-body' }, body())); };
  if (open) draw();
  card.addEventListener('toggle', () => { if (card.open) draw(); });
  return card;
}
