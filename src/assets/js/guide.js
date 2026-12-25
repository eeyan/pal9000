// The study guide, without the page: which questions are in the list, and what to
// call them. It only ever has questions that the student has answered at least once,
// so that no week's answers are given away before the week is done.
//
// A filter is { show, week, words }: one of SHOW, a week or null for all, and what the
// student is searching for.

import { noteOf } from './doc.js';
import { WEEKS } from './term.js';
import { count } from './words.js';

const SHOW = {
  all: () => true,
  missed: (doc, id) => doc.seen[id].wrong.length > 0,
  starred: (doc, id) => doc.stars[id]?.on === true,
  notes: (doc, id) => noteOf(doc, id) !== '',
};

// '?show=missed&week=3' → { show: 'missed', week: 3 }. What makes no sense is passed over.
export function readFilter(search) {
  const asked = new URLSearchParams(search);
  const [show, week] = [asked.get('show'), Number(asked.get('week'))];
  return { show: Object.hasOwn(SHOW, show) ? show : 'all', week: WEEKS.includes(week) ? week : null };
}

export function addressOf({ show, week }) {
  const asked = String(new URLSearchParams({ ...(show !== 'all' && { show }), ...(week && { week }) }));
  return asked ? `/review/?${asked}` : '/review/';
}

// `questions` is the whole bank, in order. → those in the list, in the same order
export function listOf(questions, doc, { show, week, words = '' }) {
  const wanted = plain(words).split(/\s+/).filter(Boolean);
  return questions.filter((q) => {
    if (!doc.seen[q.id] || (week && q.week !== week) || !SHOW[show](doc, q.id)) return false;
    if (!wanted.length) return true;
    const text = `${textOf(q)} ${plain(noteOf(doc, q.id))}`;
    return wanted.every((word) => text.includes(word));
  });
}

// The way people type: capitals, accents and curly quotes make no difference.
const plain = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[‘’]/g, '\'').toLowerCase();

const texts = new WeakMap(); // worked out once: the list is searched again with every letter typed
function textOf(q) {
  if (!texts.has(q)) texts.set(q, plain([q.stem, ...q.options.map((o) => o.text), ...Object.values(q.feedback), q.reflect].join(' ')));
  return texts.get(q);
}

// "12 missed questions from week 3", "No starred questions"
export function inWords(n, { show, week, words = '' }) {
  const what = { all: 'question', missed: 'missed question', starred: 'starred question', notes: 'question' }[show];
  return [
    count(n || 'No', what),
    show === 'notes' && (n === 1 ? 'with a note' : 'with notes'),
    week && `from week ${week}`,
    words.trim() && `containing “${words.trim()}”`,
  ].filter(Boolean).join(' ');
}
