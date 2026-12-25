// The study guide on paper: every question of the list in full, with nothing to press.

import { h } from './dom.js';
import { noteOf, sitting } from './doc.js';
import { arrange, splitStem } from './sitting.js';
import { TERM } from './term.js';

// `listed` is the set of ids to print, `what` says in words what they are.
export function printout(bank, listed, doc, what) {
  return [
    h('h1', {}, 'Study guide'),
    h('p', {}, `${TERM.course}: ${TERM.courseTitle}, ${TERM.label}. ${what}.`),
    bank.map((w) => {
      const s = sitting(doc, `week-${w.week}`);
      const mine = w.questions.map((q, i) => listed.has(q.id) && onPaper(q, i + 1, s, noteOf(doc, q.id))).filter(Boolean);
      return mine.length > 0 && [h('h2', {}, `Week ${w.week}: ${w.title}`), mine];
    }),
  ];
}

function onPaper(q, number, s, note) {
  const { scenario, ask } = splitStem(q.stem);
  const pick = s?.picks[q.id];
  const answer = (o) => {
    const right = o.key === q.answer;
    const tag = right ? (o.key === pick ? ' (your answer, correct)' : ' (correct answer)') : o.key === pick ? ' (your answer)' : '';
    return h('li', {},
      h('p', { class: right && 'right' }, `${o.letter}. ${o.text}${tag}`),
      h('p', { class: 'because' }, q.feedback[right ? 'correct' : o.key]));
  };
  return h('section', {},
    h('p', {}, `${number}. ${scenario} `, h('strong', {}, ask)),
    h('ul', {}, arrange(q, s ?? { mix: false }).map(answer)),
    note && h('p', { class: 'mine' }, h('strong', {}, 'Your note: '), note),
    q.source && h('p', { class: 'because' }, `Source: ${q.source}`));
}
