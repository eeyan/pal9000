// The row of lamps, one for each question, that come on as they are answered. And the top
// of a result, where they stand.

import { h } from './dom.js';
import { tally } from './sitting.js';

const stateOf = (s, q, reveal) => {
  const pick = s.picks[q.id];
  if (!pick) return 'blank';
  return !reveal ? 'filled' : pick === q.answer ? 'right' : 'wrong';
};

// Along the top of a quiz, where the text next to it says the same. `now` is the id of
// the question on screen.
export function smallSheet(s, questions, now) {
  return h('ol', { class: 'sheet small', 'aria-hidden': 'true' }, tally(s, questions).ids.map((id) => h('li', {
    class: `dot ${stateOf(s, questions.get(id), !s.atEnd)}${id === now ? ' now' : ''}`,
  })));
}

// With the results: every number leads to its question below.
export function sheet(s, questions) {
  return h('ol', { class: 'sheet' }, tally(s, questions).ids.map((id, i) => {
    const state = stateOf(s, questions.get(id), true);
    const open = (event) => {
      const card = document.getElementById(`look-${id}`);
      if (!card) return;
      event.preventDefault();
      card.open = true;
      card.scrollIntoView({ block: 'start' });
      card.querySelector('summary').focus({ preventScroll: true });
    };
    const lamp = h('a', { class: `dot ${state}`, href: `#look-${id}`, onclick: open },
      h('span', { class: 'sr-only' }, 'Question '), String(i + 1), h('span', { class: 'sr-only' }, `, ${{ right: 'correct', wrong: 'not correct', blank: 'not answered' }[state]}`));
    lamp.style.setProperty('--i', i); // for .just-done in quiz.css: they come on one after the other
    return h('li', {}, lamp);
  }));
}

// The top of every result: what was done, the score, the lamps, and whether it is saved.
// `arriving`: the student has come back to it, so nothing needs to light up.
export const report = (arriving, ...content) => h('div', { class: arriving ? 'report' : 'report just-done' }, content);
