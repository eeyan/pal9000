// The student's progress for one term, as one document, and the rules for
// combining two copies of it.
//
// Every device keeps a full copy and works offline; the server keeps another.
// Copies meet in merge(), which is commutative, associative and idempotent, so
// it doesn't matter who syncs first, twice, or after a week in a tunnel: every
// copy ends up the same, and nothing a student finished is ever dropped. The
// only things that remove data are an explicit clear (doc.cleared) and erasing
// the server's copy. tests/unit/doc.test.js holds these as properties.
//
// It says nothing about who the student is. The name on a completion log is
// kept separately, on the device only (me.js), and never sent.
//
// Shared by the browser, the API (server/) and the tests: pure functions, no
// DOM, no storage, no Node.

export const DOC_VERSION = 3;
export const NOTE_MAX = 600;
// The spaced review ladder: a missed question comes due after 1 day, then 3,
// then 7. Clear the last rung and it's finished with.
export const INTERVALS_DAYS = [1, 3, 7];
// One rung past the end. A finished item stays in the document, because
// deleting it would let an older copy bring it back.
export const GRADUATED = INTERVALS_DAYS.length;
// A review day counts once this many due questions are answered in it, or all
// that were due.
export const REVIEW_DAY_MIN = 5;
const WRONG_KEPT = 2;

const QID_RE = /^w\d{2}-q\d{2,3}$/;
const TERM_RE = /^[A-Z]{2}\d{4}$/;
const OPEN_KEY_RE = /^[a-z0-9-]{1,40}$/;
const TIME_KEY_RE = /^\d{1,16}$/;
const WEEK_RE = /^[1-9]\d?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PICK_RE = /^[A-D]$/;
// Bounds on abuse, far past anything a student produces.
const MAX_ENTRIES = 2000;

export function emptyDoc(term) {
  return {
    v: DOC_VERSION,
    term,
    done: {}, //       week → [{ at, score, total, t }], every finished attempt
    tests: {}, //      finish time → { score, total, label, t }, practice tests
    review: {}, //     question id → { idx, due, t }
    seen: {}, //       question id → { last, lastOk, wrong: [{ t, pick }] }, the latest two wrong answers
    days: {}, //       local date → { n, all, t }: due questions answered that day, and whether that was all of them
    stars: {}, //      question id → { on, t }
    notes: {}, //      question id → { text, t }
    handed: {}, //     set → { mark, t }: what the record looked like when the student marked it handed in
    open: {}, //       page key → { at, t, s }: the latest sitting (s null once finished)
    cleared: { review: 0, all: 0 },
  };
}

export function isEmpty(doc) {
  return ['done', 'tests', 'review', 'seen', 'days', 'stars', 'notes', 'handed'].every((k) => Object.keys(doc[k]).length === 0)
    && !Object.values(doc.open).some((o) => o.s);
}

// ---------- merge ----------

// Last write wins. A tie (two devices, same millisecond) is settled by
// content, so both sides settle it the same way.
function later(a, b) {
  if (!a || !b) return a ?? b;
  if (a.t !== b.t) return a.t > b.t ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

function mergeMap(a, b, pick, keep) {
  const out = {};
  for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const v = pick(a[key], b[key]);
    if (keep(v)) out[key] = v;
  }
  return out;
}

// Attempts only ever accumulate; which one counts is decided when reading.
const attemptKey = (r) => `${r.at}|${r.score}|${r.total}`;
function mergeAttempts(a = [], b = []) {
  const byKey = new Map();
  for (const r of [...a, ...b]) {
    const was = byKey.get(attemptKey(r));
    if (!was || r.t > was.t) byKey.set(attemptKey(r), r);
  }
  return [...byKey.values()].sort((x, y) => x.at - y.at || (attemptKey(x) < attemptKey(y) ? -1 : 1));
}

function mergeWrong(a, b) {
  const byKey = new Map([...a, ...b].map((w) => [`${w.t}|${w.pick}`, w]));
  return [...byKey.values()].sort((x, y) => y.t - x.t || (String(x.pick) < String(y.pick) ? -1 : 1)).slice(0, WRONG_KEPT);
}

function mergeSeen(a, b) {
  if (!a || !b) return a ?? b;
  const lastA = a.last > b.last || (a.last === b.last && !a.lastOk);
  return { last: lastA ? a.last : b.last, lastOk: lastA ? a.lastOk : b.lastOk, wrong: mergeWrong(a.wrong, b.wrong) };
}

// A sitting is known by when it was started. A newer one replaces an older one;
// a finished one stays finished, whatever an old tab still shows; and two tabs
// in the same one add up to whatever has been answered in either.
function mergeSitting(a, b) {
  if (!a || !b) return a ?? b;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  const t = Math.max(a.t, b.t);
  if (!a.s || !b.s) return { at: a.at, t, s: null };
  const setup = (x) => JSON.stringify([x.s.ids, x.s.label, x.s.atEnd, x.s.mix]);
  const { ids, label, atEnd, mix } = (setup(a) >= setup(b) ? a : b).s;
  const either = (x, y) => mergeMap(x, y, (p, q) => (p && q ? (p < q ? p : q) : p ?? q), Boolean);
  const on = a.t === b.t ? [a.s.on, b.s.on].sort((x, y) => (String(x) < String(y) ? 1 : -1))[0] : (a.t > b.t ? a : b).s.on;
  return { at: a.at, t, s: { ids, picks: either(a.s.picks, b.s.picks), again: either(a.s.again, b.s.again), on, label, atEnd, mix } };
}

export function merge(a, b) {
  if (a.term !== b.term) throw new Error(`cannot merge ${a.term} with ${b.term}`);
  const cleared = {
    review: Math.max(a.cleared.review, b.cleared.review),
    all: Math.max(a.cleared.all, b.cleared.all),
  };
  const live = (x) => x.t > cleared.all;
  const done = {};
  for (const week of [...new Set([...Object.keys(a.done), ...Object.keys(b.done)])].sort((x, y) => x - y)) {
    const list = mergeAttempts(a.done[week], b.done[week]).filter(live);
    if (list.length) done[week] = list;
  }
  const seen = mergeMap(a.seen, b.seen, (x, y) => ({ ...mergeSeen(x, y) }), (x) => x.last > cleared.all);
  for (const x of Object.values(seen)) if (x.wrong.some((w) => !live(w))) x.wrong = x.wrong.filter(live);
  return {
    v: DOC_VERSION,
    term: a.term,
    done,
    tests: mergeMap(a.tests, b.tests, later, live),
    review: mergeMap(a.review, b.review, later, (x) => live(x) && x.t > cleared.review),
    seen,
    days: mergeMap(a.days, b.days, later, live),
    stars: mergeMap(a.stars, b.stars, later, live),
    notes: mergeMap(a.notes, b.notes, later, live),
    handed: mergeMap(a.handed, b.handed, later, live),
    open: mergeMap(a.open, b.open, mergeSitting, (x) => x.at > cleared.all),
    cleared,
  };
}

const normal = (doc) => merge(doc, emptyDoc(doc.term));

export function same(a, b) {
  return a.term === b.term && JSON.stringify(normal(a)) === JSON.stringify(normal(b));
}

// ---------- changes ----------
// Each returns a new document. `now` is the caller's clock; stamp() keeps a
// change from being ignored because this device's clock runs behind the one
// that wrote the previous value, or behind a clear made on a fast clock.

function stamp(doc, now, prev) {
  return Math.max(now, doc.cleared.all + 1, doc.cleared.review + 1, prev ? prev.t + 1 : 0);
}

export function addAttempt(doc, week, { at, score, total }, now) {
  return { ...doc, done: { ...doc.done, [week]: mergeAttempts(doc.done[week], [{ at, score, total, t: stamp(doc, now) }]) } };
}

export function addTest(doc, rec, now) {
  const entry = { score: rec.score, total: rec.total, label: String(rec.label ?? '').slice(0, 80), t: stamp(doc, now) };
  return { ...doc, tests: { ...doc.tests, [String(rec.at)]: entry } };
}

// ---------- the review schedule ----------

const DAY_MS = 86_400_000;
const DAY_START_HOUR = 4;

// The study day a moment belongs to, as a local date. It turns over at 4 AM,
// so a session that runs past midnight is still the same evening.
export function studyDay(now) {
  const d = new Date(now - DAY_START_HOUR * 3_600_000);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

function startOfStudyDay(now, plusDays) {
  const d = new Date(now - DAY_START_HOUR * 3_600_000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, DAY_START_HOUR).getTime();
}

// When a rung comes due: the morning of the day it falls on, not the minute.
// A question missed at 9 PM is ready for tomorrow's train, not tomorrow night.
// `test` is when the questions' test happens. A review that would land after
// it is worth nothing for it, so it moves into the two days before.
export function dueAt(idx, now, test = null) {
  if (idx >= GRADUATED) return 0;
  const due = startOfStudyDay(now, INTERVALS_DAYS[idx]);
  const tomorrow = startOfStudyDay(now, 1);
  if (!test || due < test || tomorrow >= test) return due;
  return Math.max(tomorrow, startOfStudyDay(test, -2));
}

// One answer, anywhere in the app. `pick` is the option chosen (its letter in
// the bank, not on screen). `mode`:
//   'week'     a weekly set. A miss goes to the bottom of the ladder; a first-try
//              success joins at the top rung (one good recall a week later and
//              it's done), unless the item is already on the ladder.
//   'review'   the review queue. A success climbs one rung, a miss drops to the bottom.
//   'practice' a practice test. A miss drops to the bottom. A success climbs only if
//              the item was due: getting it right twice in one evening is not two
//              spaced recalls.
//   'retry'    the second try within one sitting. Never moves an item up.
export function recordAnswer(doc, id, { correct, pick = null, mode, test = null }, now) {
  const prev = doc.review[id];
  const t = stamp(doc, now, prev);
  const rung = (idx) => ({ idx, due: dueAt(idx, now, test), t });
  const queued = prev && prev.idx < GRADUATED;
  const wasDue = Boolean(queued && isDue(prev, now));
  let next = prev;
  if (!correct) next = rung(0);
  else if (mode === 'week' && !prev) next = rung(INTERVALS_DAYS.length - 1);
  else if (queued && (mode === 'review' || (mode === 'practice' && wasDue))) next = rung(prev.idx + 1);

  const was = doc.seen[id];
  const last = Math.max(now, doc.cleared.all + 1, was ? was.last + 1 : 0);
  const wrong = was?.wrong ?? [];
  const seen = { last, lastOk: correct, wrong: correct ? wrong : mergeWrong(wrong, [{ t: last, pick: PICK_RE.test(pick) ? pick : null }]) };

  const out = { ...doc, review: next ? { ...doc.review, [id]: next } : doc.review, seen: { ...doc.seen, [id]: seen } };
  if (!wasDue || mode === 'retry') return out;
  const day = studyDay(now);
  const today = doc.days[day];
  const entry = { n: (today?.n ?? 0) + 1, all: dueIds(out, now).length === 0, t: stamp(doc, now, today) };
  return { ...out, days: { ...doc.days, [day]: entry } };
}

// "I guessed": right, but not known. Back to the bottom rung; the score stands.
export function recordGuess(doc, id, now, test = null) {
  return { ...doc, review: { ...doc.review, [id]: { idx: 0, due: dueAt(0, now, test), t: stamp(doc, now, doc.review[id]) } } };
}

export function setStar(doc, id, on, now) {
  return { ...doc, stars: { ...doc.stars, [id]: { on: Boolean(on), t: stamp(doc, now, doc.stars[id]) } } };
}

export function setNote(doc, id, text, now) {
  const clean = String(text ?? '').trim().slice(0, NOTE_MAX);
  if (clean === (doc.notes[id]?.text ?? '')) return doc;
  return { ...doc, notes: { ...doc.notes, [id]: { text: clean, t: stamp(doc, now, doc.notes[id]) } } };
}

// `mark` describes the record as it stood when handed in (null undoes it), so
// the app can tell when a set has improved since.
export function setHanded(doc, set, mark, now) {
  return { ...doc, handed: { ...doc.handed, [set]: { mark: mark ? String(mark).slice(0, 400) : null, t: stamp(doc, now, doc.handed[set]) } } };
}

// ---------- a sitting in progress ----------
// One pass through a list of questions on one page: what was picked for each on
// the first try and, after a miss, the second. Kept by question id, not
// position, so fixing or dropping a question mid-week loses nothing else.
//
//   atEnd  right and wrong are shown at the end only, as in a test
//   mix    the answers are shown in another order than the bank's

export function startSitting(doc, key, { ids, label = '', atEnd = false, mix = false }, now) {
  const at = Math.max(now, doc.cleared.all + 1, (doc.open[key]?.at ?? 0) + 1);
  const s = { ids: [...ids], picks: {}, again: {}, on: null, label, atEnd, mix };
  return { ...doc, open: { ...doc.open, [key]: { at, t: at, s } } };
}

function withSitting(doc, key, change, now) {
  const o = doc.open[key];
  if (!o?.s) return doc;
  return { ...doc, open: { ...doc.open, [key]: { at: o.at, t: Math.max(now, o.t + 1), s: change(o.s) } } };
}

// `on` is the question whose explanation is on screen, so that a reload brings
// it back; null once the student has moved on.
export function pickInSitting(doc, key, id, pick, now) {
  const add = (x) => Object.fromEntries(Object.entries({ ...x, [id]: pick }).sort(([p], [q]) => (p < q ? -1 : 1)));
  return withSitting(doc, key, (s) => ({ ...s, on: id, ...(s.picks[id] ? { again: add(s.again) } : { picks: add(s.picks) }) }), now);
}
export function moveOnInSitting(doc, key, now) {
  return withSitting(doc, key, (s) => ({ ...s, on: null }), now);
}
export function endSitting(doc, key, now) {
  return withSitting(doc, key, () => null, now);
}

// → { at, ids, picks, again, on, label, atEnd, mix } or null
export function sitting(doc, key) {
  const o = doc.open[key];
  return o?.s ? { at: o.at, ...o.s } : null;
}

export function clearReview(doc, now) {
  const newest = Math.max(0, ...Object.values(doc.review).map((x) => x.t));
  return normal({ ...doc, cleared: { ...doc.cleared, review: Math.max(now, newest) } });
}

export function clearAll(doc, now) {
  const stamped = [doc.done, doc.tests, doc.review, doc.days, doc.stars, doc.notes, doc.handed]
    .flatMap((x) => Object.values(x).flat()).map((x) => x.t);
  const answered = Object.values(doc.seen).map((x) => x.last);
  const started = Object.values(doc.open).map((x) => x.at);
  return normal({ ...doc, cleared: { ...doc.cleared, all: Math.max(now, 0, ...stamped, ...answered, ...started) } });
}

// Bring in a file or saved log the student chose to restore. It adds and never
// removes: finished weeks are unioned; everything else only fills gaps. Entries
// are re-stamped so that restoring after a clear works (the clear is older than
// the decision to restore).
export function adopt(doc, incoming, now) {
  if (doc.term !== incoming.term) throw new Error(`cannot add ${incoming.term} to ${doc.term}`);
  const t = stamp(doc, now);
  const after = doc.cleared.all + 1;
  const fill = (mine, theirs, restamp) => ({ ...Object.fromEntries(Object.entries(theirs).map(([k, v]) => [k, restamp(v)])), ...mine });
  const fresh = (v) => ({ ...v, t });
  const done = { ...doc.done };
  for (const [week, list] of Object.entries(incoming.done)) done[week] = mergeAttempts(doc.done[week], list.map(fresh));
  return normal({
    ...doc,
    done,
    tests: fill(doc.tests, incoming.tests, fresh),
    review: fill(doc.review, incoming.review, fresh),
    seen: fill(doc.seen, incoming.seen, (v) => ({
      last: Math.max(v.last, after + v.wrong.length),
      lastOk: v.lastOk,
      wrong: v.wrong.map((w, i) => ({ ...w, t: Math.max(w.t, after + v.wrong.length - 1 - i) })),
    })),
    days: fill(doc.days, incoming.days, fresh),
    stars: fill(doc.stars, incoming.stars, fresh),
    notes: fill(doc.notes, incoming.notes, fresh),
    handed: fill(doc.handed, incoming.handed, fresh),
  });
}

// ---------- reading ----------

const ratio = (r) => (r.total > 0 ? r.score / r.total : 0);

// The attempt on record for a week: the best score, then the EARLIEST. Matching
// your best score again months later must not move the date you first earned it.
export function bestAttempt(doc, week) {
  const list = doc.done[week];
  if (!list?.length) return null;
  return [...list].sort((a, b) => ratio(b) - ratio(a) || a.at - b.at)[0];
}

// { week: attempt on record } for every finished week.
export function progressOf(doc) {
  return Object.fromEntries(Object.keys(doc.done).map((w) => [w, bestAttempt(doc, w)]));
}

// No interval is longer than a week. Anything due later than that was scheduled
// by a clock set wrong, and is due now rather than next year.
const TOO_FAR_MS = 9 * DAY_MS;
const isDue = (x, now) => x.due <= now || x.due > now + TOO_FAR_MS;

export function queuedIds(doc, validIds) {
  const ok = validIds ? new Set(validIds) : null;
  return Object.entries(doc.review)
    .filter(([id, x]) => x.idx < GRADUATED && (!ok || ok.has(id)))
    .sort(([ia, a], [ib, b]) => a.due - b.due || (ia < ib ? -1 : 1))
    .map(([id]) => id);
}

export function dueIds(doc, now, validIds) {
  return queuedIds(doc, validIds).filter((id) => isDue(doc.review[id], now));
}

export function nextDueAt(doc, validIds) {
  const [first] = queuedIds(doc, validIds);
  return first ? doc.review[first].due : null;
}

export function missedIds(doc) {
  return Object.keys(doc.seen).filter((id) => doc.seen[id].wrong.length > 0);
}

// Days with a real review session in them.
export function reviewDays(doc) {
  return Object.keys(doc.days).filter((d) => doc.days[d].n >= REVIEW_DAY_MIN || doc.days[d].all).sort();
}

export function starredIds(doc) {
  return Object.keys(doc.stars).filter((id) => doc.stars[id].on);
}

// ---------- parsing ----------
// Everything that arrives from outside (storage, the network, a file) goes
// through parseDoc once. It rebuilds the document from known fields. A single
// damaged entry is left out rather than failing the rest: refusing a whole
// semester over one bad line would be the data loss this file exists to stop.
// It throws only when the thing isn't a progress document for this term.

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isTime = (x) => Number.isFinite(x) && x >= 0 && x < 8.64e15;
const isCount = (x) => Number.isInteger(x) && x >= 0 && x <= 1000;

function parseMap(raw, keyRe, parse) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const key of Object.keys(raw).sort().slice(0, MAX_ENTRIES)) {
    const v = keyRe.test(key) && isObj(raw[key]) ? parse(raw[key]) : null;
    if (v) out[key] = v;
  }
  return out;
}

function parseAttempt(r) {
  if (!isObj(r) || !isTime(r.at) || !isCount(r.score) || !isCount(r.total) || r.total === 0 || r.score > r.total) return null;
  return { at: r.at, score: r.score, total: r.total, t: isTime(r.t) ? r.t : r.at };
}

function parseSitting(o) {
  if (!isTime(o.at) || !isTime(o.t)) return null;
  if (!isObj(o.s) || !Array.isArray(o.s.ids)) return { at: o.at, t: o.t, s: null };
  const ids = [...new Set(o.s.ids)].filter((x) => QID_RE.test(x)).slice(0, MAX_ENTRIES);
  if (!ids.length) return { at: o.at, t: o.t, s: null };
  const picks = (raw) => Object.fromEntries([...ids].sort().filter((id) => PICK_RE.test(raw?.[id])).map((id) => [id, raw[id]]));
  return {
    at: o.at,
    t: o.t,
    s: {
      ids,
      picks: picks(o.s.picks),
      again: picks(o.s.again),
      on: ids.includes(o.s.on) ? o.s.on : null,
      label: String(o.s.label ?? '').slice(0, 80),
      atEnd: o.s.atEnd === true,
      mix: o.s.mix === true,
    },
  };
}

export function parseDoc(raw, expectedTerm) {
  if (!isObj(raw) || raw.v !== DOC_VERSION) throw new Error('not a progress document');
  if (typeof raw.term !== 'string' || !TERM_RE.test(raw.term)) throw new Error('progress document has no term');
  if (expectedTerm && raw.term !== expectedTerm) throw new Error(`progress document is for ${raw.term}`);
  const stamped = (parse) => (x) => (isTime(x.t) ? parse(x) : null);

  const done = {};
  for (const [week, list] of Object.entries(isObj(raw.done) ? raw.done : {})) {
    if (!WEEK_RE.test(week) || !Array.isArray(list)) continue;
    const attempts = mergeAttempts(list.slice(0, MAX_ENTRIES).map(parseAttempt).filter(Boolean));
    if (attempts.length) done[week] = attempts;
  }
  return normal({
    v: DOC_VERSION,
    term: raw.term,
    done,
    tests: parseMap(raw.tests, TIME_KEY_RE, stamped((x) => (isCount(x.score) && isCount(x.total) && x.score <= x.total
      ? { score: x.score, total: x.total, label: String(x.label ?? '').slice(0, 80), t: x.t } : null))),
    review: parseMap(raw.review, QID_RE, stamped((x) => (Number.isInteger(x.idx) && x.idx >= 0 && x.idx <= GRADUATED && isTime(x.due)
      ? { idx: x.idx, due: x.due, t: x.t } : null))),
    seen: parseMap(raw.seen, QID_RE, (x) => (isTime(x.last) && typeof x.lastOk === 'boolean' ? {
      last: x.last,
      lastOk: x.lastOk,
      wrong: mergeWrong([], (Array.isArray(x.wrong) ? x.wrong : []).filter((w) => isTime(w?.t) && w.t <= x.last)
        .map((w) => ({ t: w.t, pick: PICK_RE.test(w.pick) ? w.pick : null }))),
    } : null)),
    days: parseMap(raw.days, DATE_RE, stamped((x) => (isCount(x.n) ? { n: x.n, all: x.all === true, t: x.t } : null))),
    stars: parseMap(raw.stars, QID_RE, stamped((x) => (typeof x.on === 'boolean' ? { on: x.on, t: x.t } : null))),
    notes: parseMap(raw.notes, QID_RE, stamped((x) => (typeof x.text === 'string' ? { text: x.text.slice(0, NOTE_MAX), t: x.t } : null))),
    handed: parseMap(raw.handed, WEEK_RE, stamped((x) => ({ mark: typeof x.mark === 'string' ? x.mark.slice(0, 400) : null, t: x.t }))),
    open: parseMap(raw.open, OPEN_KEY_RE, parseSitting),
    cleared: { review: isTime(raw.cleared?.review) ? raw.cleared.review : 0, all: isTime(raw.cleared?.all) ? raw.cleared.all : 0 },
  });
}
