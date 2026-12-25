// Practice tests, without the page: which questions one asks, and how each week went
// in it. Practicing from the study guide draws its questions here too.
//
// `weeks` is [{ week, ids }], `questions` a Map from question id to question.

import { studyDay } from './doc.js';
import { tally } from './sitting.js';
import { CUMULATIVE, SETS } from './term.js';

export const TEST_LENGTH = 20;

// The weeks a test is about, of those that are open.
export function weeksFor(set, openWeeks) {
  const sets = CUMULATIVE ? SETS.filter((s) => s.set <= set.set) : [set];
  return openWeeks.filter((w) => sets.some((s) => s.weeks.includes(w.week)));
}

// → at most TEST_LENGTH question ids, in the order to ask them.
//
// Every week gets places in proportion to its size. Within a week the questions that
// need it most come first: missed twice, missed, never answered, then those answered
// longest ago. `last` is what was answered the time before. That comes only when there
// is nothing else, or a student who missed a lot would get the same test again.
export function draw(weeks, doc, { last = [], random = Math.random } = {}) {
  const turn = (id) => {
    const seen = doc.seen[id];
    const need = !seen ? 2 : [3, 1, 0][Math.min(seen.wrong.length, 2)];
    return [last.includes(id) ? 1 : 0, need, need === 3 ? studyDay(seen.last) : ''].join(' ');
  };
  const compare = (a, b) => (turn(a) < turn(b) ? -1 : turn(a) > turn(b) ? 1 : 0);
  const places = share(weeks.map((w) => w.ids.length), random);
  // Mixed before sorting, which leaves equals as they are: so chance decides between them.
  const picked = weeks.flatMap((w, i) => shuffled(w.ids, random).sort(compare).slice(0, places[i]));
  return shuffled(picked, random);
}

// How many questions each week gets: its exact share rounded down, and the places
// left over to the weeks that lost the most by that.
function share(sizes, random) {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const places = Math.min(TEST_LENGTH, total);
  const exact = sizes.map((size) => (size * places) / total);
  const out = exact.map(Math.floor);
  const left = places - out.reduce((sum, n) => sum + n, 0);
  const next = shuffled([...sizes.keys()], random).sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]));
  for (const i of next.slice(0, left)) out[i] += 1;
  return out;
}

function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// → [{ week, right, total }], in the order of the weeks
export function byWeek(s, questions) {
  const { ids, missed } = tally(s, questions);
  const weekOf = (id) => questions.get(id).week;
  return [...new Set(ids.map(weekOf))].sort((a, b) => a - b).map((week) => {
    const total = ids.filter((id) => weekOf(id) === week).length;
    return { week, right: total - missed.filter((id) => weekOf(id) === week).length, total };
  });
}

// The week to go over first: the one with the smallest share right, and of two alike
// the one with more missed. null when nothing was missed.
export function weakest(rows) {
  const portion = (r) => r.right / r.total;
  return rows.filter((r) => r.right < r.total).sort((a, b) => portion(a) - portion(b) || b.total - a.total)[0] ?? null;
}
