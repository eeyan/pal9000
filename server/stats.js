// Class totals: how the class answered each question the first time, so that the
// instructor can see before class what was hard, and notice when it is the
// question that is wrong.
//
// The first time a student finishes a week, the page sends their answers. They
// are added to the counts below and not kept. Nothing with them says whose they
// are, and nothing tells that two weeks came from the same student.
//
//   stats/<term>/week-4/<0 to 3>  { counts, nonces }  what has come in
//   stats/<term>/week-4/shown     counts              as the instructor last saw them
//
//   counts: { n, questions: { 'w04-q01': { picked, rest, squares } } }
//     n        how many finished the week
//     picked   { A: 3, B: 31, … }  how many chose each answer
//     rest     { A: 14, B: 290, … }  how those students did on the week's other
//              questions: the number each got right, added up
//     squares  the same numbers squared, added up over everyone
//
// The counts say what was chosen, not what is right: whoever reads them applies
// the key. So once a wrong key is corrected, the question's numbers are right,
// for those who answered before the correction too.

import { WEEKS } from '../src/assets/js/term.js';
import { HttpError, json } from './api.js';

// No number may rest on fewer students than this, or it could give one away.
export const FEWEST = 10;

const SHARDS = 4; // rows a week's counts are spread over, so that a class finishing together doesn't queue for one
const NONCES_KEPT = 1000; // of the latest requests: one that is sent again comes within a month
const QUESTIONS_MAX = 40;
const LETTERS = ['A', 'B', 'C', 'D'];

const folder = (term, week) => `stats/${term}/week-${week}`;
const total = (numbers) => Object.values(numbers).reduce((a, b) => a + b, 0);

// Two sets of counts, added up.
function plus(a, b) {
  if (a === undefined || b === undefined) return a ?? b;
  if (typeof a === 'number') return a + b;
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, plus(a[k], b[k])]));
}

// ---------- from the page ----------

// { week, nonce, answers: { 'w04-q01': 'B', … }, missed: ['w04-q03', …] }
// `missed` is what the page marked as not correct. `nonce` is a random number
// made up for this one request.
function check({ week, nonce, answers, missed }) {
  const ids = Object.keys(answers ?? {});
  const ours = (id) => Number(/^w(\d{2})-q\d{2,3}$/.exec(id)?.[1]) === week;
  if (!WEEKS.includes(week) || typeof nonce !== 'string' || !/^[\w-]{16,40}$/.test(nonce)
    || ids.length === 0 || ids.length > QUESTIONS_MAX || !ids.every((id) => ours(id) && LETTERS.includes(answers[id]))
    || !Array.isArray(missed) || !missed.every((id) => ids.includes(id))) throw new HttpError(400, 'bad-stats');
  return { week, nonce, answers, missed: new Set(missed) };
}

// One student's week, written as counts.
function countsOf(answers, missed) {
  const right = Object.keys(answers).length - missed.size;
  return {
    n: 1,
    questions: Object.fromEntries(Object.entries(answers).map(([id, pick]) => {
      const rest = right - (missed.has(id) ? 0 : 1);
      return [id, { picked: { [pick]: 1 }, rest: { [pick]: rest }, squares: rest ** 2 }];
    })),
  };
}

async function add({ body, ip, now, swap, limit, term }) {
  limit('stats', ip, 300, now);
  const { week, nonce, answers, missed } = check(body);
  // A page that never heard back sends the same again. It arrives at the same
  // row, which knows that it has counted this one.
  const shard = [...nonce].reduce((sum, c) => sum + c.charCodeAt(0), 0) % SHARDS;
  await swap(`${folder(term, week)}/${shard}`, (row) => (row?.nonces.includes(nonce) ? undefined : {
    counts: plus(row?.counts, countsOf(answers, missed)),
    nonces: [...(row?.nonces ?? []), nonce].slice(-NONCES_KEPT),
  }));
  return json(200, { ok: true });
}

// ---------- for the instructor ----------

// How choosing an answer goes together with doing well on the rest of the week:
// from -1 to 1. For the right answer it is what test makers call the corrected
// item-total correlation, and close to zero or below it means that the question
// doesn't tell those who know the material from those who don't. For a wrong
// answer, above zero is the bad sign.
//
// It compares those who chose the answer with those who didn't, so there have to
// be enough of both.
function separation({ picked, rest, squares }, pick) {
  const n = total(picked);
  const chose = picked[pick] ?? 0;
  if (chose < FEWEST || n - chose < FEWEST) return null;
  const all = total(rest);
  const spread = chose * (n - chose) * (n * squares - all ** 2);
  return spread > 0 ? Math.round((100 * (n * rest[pick] - chose * all)) / Math.sqrt(spread)) / 100 : null;
}

// { week } or {} for all of them →
// { weeks: [{ week, finished, questions: { 'w04-q01': { n, picked, separation } } }] }
// `finished` is null, and there are no questions, while there are too few students.
//
// Asking twice must not give more away than asking once: with one more student in
// between, the difference would be that student's answers. So the totals move on
// only when at least ten more have finished.
async function totals({ body, read, swap, term }) {
  const wanted = body.week === undefined ? WEEKS : WEEKS.filter((w) => w === body.week);
  if (!wanted.length) throw new HttpError(400, 'bad-week');
  const weeks = await Promise.all(wanted.map(async (week) => {
    const rows = await Promise.all(Array.from({ length: SHARDS }, (_, shard) => read(`${folder(term, week)}/${shard}`)));
    const counts = rows.reduce((sum, row) => plus(sum, row?.counts), { n: 0, questions: {} });
    const shown = await swap(`${folder(term, week)}/shown`, (was) => (counts.n - (was?.n ?? 0) >= FEWEST ? counts : undefined));
    const enough = Object.entries(shown?.questions ?? {}).filter(([, q]) => total(q.picked) >= FEWEST);
    return {
      week,
      finished: shown?.n ?? null,
      questions: Object.fromEntries(enough.map(([id, q]) => [id, {
        n: total(q.picked),
        picked: Object.fromEntries(LETTERS.map((k) => [k, q.picked[k] ?? 0])),
        separation: Object.fromEntries(LETTERS.map((k) => [k, separation(q, k)])),
      }])),
    };
  }));
  return json(200, { ok: true, weeks });
}

export const statsRoutes = {
  'POST stats': add,
  'POST admin/stats': totals,
};
