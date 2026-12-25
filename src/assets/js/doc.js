// The student's progress for one term, as one document, and the rules for
// combining two copies of it.
//
// Every device keeps a full copy and works offline; the server keeps another.
// Copies meet in merge(), which is commutative, associative and idempotent, so
// it doesn't matter who syncs first, twice, or after a week in a tunnel: every
// copy ends up the same, with everything that was in any of them.
//
// Nothing in here removes anything. A star taken off, a note deleted, the review
// list cleared: each is an entry like any other, about the questions it was done to,
// and never "forget what is older than this". Otherwise a slip on one device, or a
// clock set wrong, would take away what another device has and nobody saw. The one
// way to delete is to delete the whole record (sync.js, erase).
// tests/unit/doc.test.js holds these as properties.
//
// It says nothing about who the student is. The name on a completion record is
// kept separately, on the device only (store.js), and never sent.
//
// Shared by the browser, the API (server/) and the tests: pure functions, no
// DOM, no storage, no Node.

// Goes up with any change to what a document looks like. A page that is still open from
// before finds the number too high, and leaves the document alone (store.js).
export const DOC_VERSION = 3;
export const NOTE_MAX = 2000; // what can be typed. Two notes that were added up may be longer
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
const PAGE_RE = /^(week-[1-9]\d?|test-\d|review|practice)$/;
const TIME_KEY_RE = /^\d{1,16}$/;
const WEEK_RE = /^[1-9]\d?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PICK_RE = /^[A-D]$/;
const KEY_RE = /^[0-9a-f]{12}$/;
// Bounds on abuse, far past anything a student produces.
const MAX_ENTRIES = 2000;
const MAX_TEXT = 20_000;

export function emptyDoc(term) {
  return {
    v: DOC_VERSION,
    term,
    done: {}, //       week → [{ at, score, total }], every finished attempt
    tests: {}, //      finish time → { score, total, label }, practice tests
    review: {}, //     question id → { idx, due, t, off }; `off` if the student has cleared it from the list
    seen: {}, //       question id → { last, lastOk, wrong: [{ t, pick }] }, the latest two wrong answers
    days: {}, //       local date → { n, all }: due questions answered that day, and whether that was all of them
    stars: {}, //      question id → { on, t }
    notes: {}, //      question id → { gone, texts }: see noteOf()
    handed: {}, //     set → { mark, t }: what the record looked like when the student marked it handed in
    open: {}, //       page → { gone, starts }: its sittings (see "a sitting in progress")
    keys: {}, //       recovery key → { kept: true }: those the student has put somewhere (keepKey)
  };
}

export function isEmpty(doc) {
  return ['done', 'tests', 'review', 'seen', 'days', 'stars', 'notes', 'handed', 'keys'].every((k) => Object.keys(doc[k]).length === 0)
    && !Object.values(doc.open).some((o) => Object.keys(o.starts).length > 0);
}

// ---------- merge ----------

// Last write wins, by `t`. A tie (two devices, same millisecond) is settled by
// content, so both sides settle it the same way.
function later(a, b) {
  if (a.t !== b.t) return a.t > b.t ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

// Every key of both, in one order; `both` makes one entry out of two.
function mergeMap(a, b, both) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return Object.fromEntries(keys.map((key) => [key, a[key] && b[key] ? both(a[key], b[key]) : a[key] ?? b[key]]));
}

// Attempts only ever accumulate; which one counts is decided when reading.
function mergeAttempts(a, b) {
  const key = (r) => `${r.at}|${r.score}|${r.total}`;
  return [...new Map([...a, ...b].map((r) => [key(r), r])).values()].sort((x, y) => x.at - y.at || (key(x) < key(y) ? -1 : 1));
}

function mergeWrong(a, b) {
  const byKey = new Map([...a, ...b].map((w) => [`${w.t}|${w.pick}`, w]));
  return [...byKey.values()].sort((x, y) => y.t - x.t || (String(x.pick) < String(y.pick) ? -1 : 1)).slice(0, WRONG_KEPT);
}

function mergeSeen(a, b) {
  const lastA = a.last > b.last || (a.last === b.last && !a.lastOk);
  return { last: lastA ? a.last : b.last, lastOk: lastA ? a.lastOk : b.lastOk, wrong: mergeWrong(a.wrong, b.wrong) };
}

// Two things are begun, and later give way to others: the sittings of a page, and the
// texts of a note. Each is known by the moment it was begun. All are kept, and read
// together, except those the student has put behind them, which are listed in `gone`.
const GONE_KEPT = 500; // more than anyone takes a week again
const NO_SITTINGS = { gone: [], starts: {} };
function mergeOpen(a, b) {
  const gone = [...new Set([...a.gone, ...b.gone])].sort((x, y) => x - y).slice(-GONE_KEPT);
  const left = Object.entries(mergeMap(a.starts, b.starts, mergeStart)).filter(([at]) => !gone.includes(Number(at)));
  return { gone, starts: Object.fromEntries(left) };
}
// A text is put behind in the state it was seen in, and `gone` has the time of that. If
// more has been written in it elsewhere since, it stays.
const NO_NOTE = { gone: {}, texts: {} };
function mergeNote(a, b) {
  const gone = Object.fromEntries(Object.entries(mergeMap(a.gone, b.gone, Math.max)).sort(([x], [y]) => x - y).slice(-GONE_KEPT));
  const left = Object.entries(mergeMap(a.texts, b.texts, later)).filter(([at, x]) => !(x.t <= gone[at]));
  return { gone, texts: Object.fromEntries(left) };
}

// Two tabs, or two devices, in the same sitting add up to whatever has been answered in
// either.
function mergeStart(a, b) {
  // (Two begun in the same millisecond with other questions are not the same one.)
  const setup = (x) => JSON.stringify([x.ids, x.atEnd, x.mix]);
  if (setup(a) !== setup(b)) return setup(a) > setup(b) ? a : b;
  const either = (x, y) => mergeMap(x, y, (p, q) => (p < q ? p : q));
  const on = a.t === b.t ? [a.on, b.on].sort((x, y) => (String(x) < String(y) ? 1 : -1))[0] : (a.t > b.t ? a : b).on;
  return { ...a, t: Math.max(a.t, b.t), picks: either(a.picks, b.picks), again: either(a.again, b.again), on, filed: Math.max(a.filed, b.filed) };
}

export function merge(a, b) {
  if (a.term !== b.term) throw new Error(`cannot merge ${a.term} with ${b.term}`);
  return {
    v: DOC_VERSION,
    term: a.term,
    done: mergeMap(a.done, b.done, mergeAttempts),
    tests: mergeMap(a.tests, b.tests, later),
    review: mergeMap(a.review, b.review, later),
    seen: mergeMap(a.seen, b.seen, mergeSeen),
    days: mergeMap(a.days, b.days, (x, y) => ({ n: Math.max(x.n, y.n), all: x.all || y.all })),
    stars: mergeMap(a.stars, b.stars, later),
    notes: mergeMap(a.notes, b.notes, mergeNote),
    handed: mergeMap(a.handed, b.handed, later),
    open: mergeMap(a.open, b.open, mergeOpen),
    keys: mergeMap(a.keys, b.keys, (x) => x),
  };
}

const normal = (doc) => merge(doc, emptyDoc(doc.term));

export function same(a, b) {
  return a.term === b.term && JSON.stringify(normal(a)) === JSON.stringify(normal(b));
}

// Does `a` have everything that is in `b`?
export const contains = (a, b) => same(merge(a, b), a);

// What `doc` has and `base` doesn't, as a document of its own: merged with base, or
// with anything that has grown from it, it makes the same as `doc` would.
export function since(doc, base) {
  const news = (map, old) => Object.fromEntries(Object.entries(map).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(old[k])));
  return Object.fromEntries(Object.entries(doc).map(([part, x]) => [part, ['v', 'term'].includes(part) ? x : news(x, base[part])]));
}

// ---------- changes ----------
// Each returns a new document. `now` is the caller's clock. A change must win over
// what it changes, also if this device's clock runs behind the one that wrote that.
const stamp = (now, prev) => (prev ? Math.max(now, prev.t + 1) : now);

export function addAttempt(doc, week, { at, score, total }) {
  return { ...doc, done: { ...doc.done, [week]: mergeAttempts(doc.done[week] ?? [], [{ at, score, total }]) } };
}

export function addTest(doc, { at, score, total, label = '' }) {
  return { ...doc, tests: { ...doc.tests, [at]: { score, total, label: String(label).slice(0, 80) } } };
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
  const rung = (idx) => ({ idx, due: dueAt(idx, now, test), t: stamp(now, prev) });
  const queued = prev !== undefined && isQueued(prev);
  const wasDue = queued && isDue(prev, now);
  let next = prev;
  if (!correct) next = rung(0);
  else if (mode === 'week' && (!prev || prev.off)) next = rung(INTERVALS_DAYS.length - 1);
  else if (queued && (mode === 'review' || (mode === 'practice' && wasDue))) next = rung(prev.idx + 1);

  const was = doc.seen[id];
  const last = was ? Math.max(now, was.last + 1) : now;
  const wrong = was?.wrong ?? [];
  const seen = { last, lastOk: correct, wrong: correct ? wrong : mergeWrong(wrong, [{ t: last, pick: PICK_RE.test(pick) ? pick : null }]) };

  const out = { ...doc, review: next ? { ...doc.review, [id]: next } : doc.review, seen: { ...doc.seen, [id]: seen } };
  if (!wasDue || mode === 'retry') return out;
  const day = studyDay(now);
  const { n = 0, all = false } = doc.days[day] ?? {};
  return { ...out, days: { ...doc.days, [day]: { n: n + 1, all: all || dueIds(out, now).length === 0 } } };
}

// "I guessed": right, but not known. Back to the bottom rung; the score stands.
export function recordGuess(doc, id, now, test = null) {
  return { ...doc, review: { ...doc.review, [id]: { idx: 0, due: dueAt(0, now, test), t: stamp(now, doc.review[id]) } } };
}

// Clear the review list, or bring back what was cleared. Each question keeps its place
// on the ladder.
export function clearReview(doc, now) {
  return { ...doc, review: Object.fromEntries(Object.entries(doc.review).map(([id, x]) => [id, isQueued(x) ? { ...x, t: stamp(now, x), off: true } : x])) };
}
export function unclearReview(doc, now) {
  return { ...doc, review: Object.fromEntries(Object.entries(doc.review).map(([id, x]) => [id, x.off ? { idx: x.idx, due: x.due, t: stamp(now, x) } : x])) };
}

export function setStar(doc, id, on, now) {
  return { ...doc, stars: { ...doc.stars, [id]: { on: Boolean(on), t: stamp(now, doc.stars[id]) } } };
}

// `mark` describes the record as it stood when handed in (null undoes it), so
// the app can tell when a set has improved since.
export function setHanded(doc, set, mark, now) {
  return { ...doc, handed: { ...doc.handed, [set]: { mark: mark ? String(mark).slice(0, 400) : null, t: stamp(now, doc.handed[set]) } } };
}

// The student has put their recovery key somewhere outside of this browser. `key` is only
// what the server calls it (api.js). Another key, made since on any device, has another
// name, and so counts as not kept yet.
export const keepKey = (doc, key) => ({ ...doc, keys: { ...doc.keys, [key]: { kept: true } } });

// ---------- notes ----------
// What a student has written about a question. That is one text, as a rule. But a note
// can be written on two devices before they hear of each other, or in a page that was
// left open. Then neither takes the place of the other: both are there, one below the
// other, until the student changes what they see.

const textsOf = (doc, id) => Object.entries(doc.notes[id]?.texts ?? {}).map(([at, x]) => ({ at: Number(at), ...x })).sort((a, b) => a.at - b.at);
const together = (texts) => [...new Set(texts.map((x) => x.text).filter(Boolean))].join('\n\n');

export const noteOf = (doc, id) => together(textsOf(doc, id));
export const noteIds = (doc) => Object.keys(doc.notes).filter((id) => noteOf(doc, id));
// Which texts that is made of, and in what state each is: { when it was begun: its time }.
export const noteParts = (doc, id) => Object.fromEntries(textsOf(doc, id).map((x) => [x.at, x.t]));

// `over` are the texts that this one takes the place of: those the student had before
// their eyes, as they were then (noteParts). `at` is the one they are still writing, if
// it's not the first time that it is stored.
export function setNote(doc, id, text, now, { at = null, over = noteParts(doc, id) } = {}) {
  const note = doc.notes[id] ?? NO_NOTE;
  const clean = String(text ?? '').trim().slice(0, MAX_TEXT);
  const old = note.texts[at];
  if (clean === (old ? old.text : together(textsOf(doc, id).filter((x) => x.t <= over[x.at])))) return doc;
  let begun = old ? at : now;
  while (!old && (note.gone[begun] || note.texts[begun])) begun += 1;
  const next = mergeNote(note, { gone: old ? {} : over, texts: { [begun]: { text: clean, t: stamp(now, old) } } });
  return { ...doc, notes: { ...doc.notes, [id]: next } };
}

// ---------- a sitting in progress ----------
// One pass through a list of questions on one page: what was picked for each on
// the first try and, after a miss, the second. Kept by question id, not
// position, so fixing or dropping a question mid-week loses nothing else.
//
//   atEnd  right and wrong are shown at the end only, as in a test
//   mix    the answers are shown in another order than the bank's
//   filed  when its result was put on record, 0 until then
//
// A sitting is known by the moment it was started, and a page can have several:
// a week begun on the phone, and again on a laptop that hadn't heard of that
// yet; or begun anew because the browser had forgotten the first, and the server
// couldn't be reached. Answers given in any of them count.

const startsOf = (doc, key) => Object.entries(doc.open[key]?.starts ?? {}).map(([at, s]) => ({ at: Number(at), ...s })).sort((a, b) => a.at - b.at);
const sameQuestions = (a, b) => a.ids.length === b.ids.length && a.ids.every((id) => b.ids.includes(id));

// The sitting a student is in on this page, or else the last one they finished:
// → { at, t, ids, picks, again, on, atEnd, mix, filed } or null
//
// `mine` is the one on screen: it stays, whatever else turns up. Without that, it is
// the one used last. Those with the same questions and no result yet are read as one,
// which adds up their answers. One with other questions comes after it; what was
// answered there counts here too, except in a test, which has a score of its own.
export function sitting(doc, key, mine = null) {
  const all = startsOf(doc, key);
  const own = all.find((s) => s.at === mine);
  const going = all.filter((s) => !s.filed);
  if (own?.filed) return own;
  if (!going.length) return lastFinished(doc, key);
  const lastUsed = (list) => list.reduce((a, b) => (b.t > a.t ? b : a));
  const lead = own ?? lastUsed(going);
  // The first of them, so that devices that know of the same ones write to the same one.
  const group = going.filter((s) => sameQuestions(s, lead));
  const [base] = group;
  const find = (what, id) => base[what][id] ?? (base.atEnd ? group : going).find((s) => s[what][id])?.[what][id];
  const both = (what) => Object.fromEntries([...base.ids].sort().map((id) => [id, find(what, id)]).filter(([, pick]) => pick));
  // (An explanation that is open on another device needn't come up here.)
  return { ...base, t: lastUsed(going).t, picks: both('picks'), again: both('again'), on: lastUsed(group) === base ? base.on : null };
}

// The one whose result was put on record last, or null.
export function lastFinished(doc, key) {
  return startsOf(doc, key).filter((s) => s.filed).sort((a, b) => a.filed - b.filed).at(-1) ?? null;
}

export const newSitting = ({ ids, atEnd = false, mix = false }, at) => (
  { at, t: at, ids: [...ids], picks: {}, again: {}, on: null, atEnd, mix, filed: 0 });

// Begin a new one. What the student was in here, or has finished here, is behind them
// then. Two others are not: one with other questions that still waits to be finished,
// and one that another device has and this one hasn't heard of yet.
export function startSitting(doc, key, setup, now, mine = null) {
  const page = doc.open[key] ?? NO_SITTINGS;
  const last = sitting(doc, key, mine);
  const gone = [...page.gone, ...startsOf(doc, key).filter((s) => s.filed || sameQuestions(s, last)).map((s) => s.at)];
  let when = now;
  while (gone.includes(when) || page.starts[when]) when += 1;
  const { at, ...s } = newSitting(setup, when);
  return { ...doc, open: { ...doc.open, [key]: mergeOpen(page, { gone, starts: { [at]: s } }) } };
}

function withSitting(doc, key, mine, change) {
  const s = sitting(doc, key, mine);
  if (!s) return doc;
  const { at, ...next } = { ...s, ...change(s) };
  const page = doc.open[key];
  return { ...doc, open: { ...doc.open, [key]: { ...page, starts: { ...page.starts, [at]: next } } } };
}

// `on` is the question whose explanation is on screen, so that a reload brings
// it back; null once the student has moved on.
export function pickInSitting(doc, key, id, pick, now, mine = null) {
  const add = (x) => Object.fromEntries(Object.entries({ ...x, [id]: pick }).sort(([p], [q]) => (p < q ? -1 : 1)));
  return withSitting(doc, key, mine, (s) => ({ t: Math.max(now, s.t + 1), on: id, ...(s.picks[id] ? { again: add(s.again) } : { picks: add(s.picks) }) }));
}
export function moveOnInSitting(doc, key, now, mine = null) {
  return withSitting(doc, key, mine, (s) => ({ t: Math.max(now, s.t + 1), on: null }));
}
// Its result is on record, dated to the last answer. So two devices that find it
// complete at different times write the same. (`t` can be ahead of the clock, if the
// clock was wrong when it began.) Others that have nothing more to add to it are done
// with, too.
export function fileSitting(doc, key, now, mine = null) {
  const s = sitting(doc, key, mine);
  if (!s || s.filed) return doc;
  const used = startsOf(doc, key).filter((x) => !x.filed && x.at !== s.at
    && (s.atEnd ? sameQuestions(x, s) : Object.keys(x.picks).every((id) => s.ids.includes(id))));
  const filed = withSitting(doc, key, mine, () => ({ filed: Math.min(s.t, now) }));
  return { ...filed, open: { ...filed.open, [key]: mergeOpen(filed.open[key], { ...NO_SITTINGS, gone: used.map((x) => x.at) }) } };
}

// ---------- adding a copy ----------

// Bring in a file, or an earlier copy, that the student has chosen. That is a merge, and
// more: what one of the two still has comes back, though the other has it as taken away
// (a star, a note, the review list).
export function adopt(doc, incoming, now) {
  const both = merge(doc, incoming);
  const back = (part, isAway) => Object.fromEntries(Object.entries(both[part]).map(([id, x]) => {
    const there = isAway(x) && [incoming, doc].map((d) => d[part][id]).find((y) => y && !isAway(y));
    return [id, there ? { ...there, t: stamp(now, x) } : x];
  }));
  const next = { ...both, stars: back('stars', (x) => !x.on), review: back('review', (x) => x.off) };
  const emptied = Object.keys(both.notes).filter((id) => !noteOf(both, id));
  return emptied.reduce((d, id) => setNote(d, id, noteOf(incoming, id) || noteOf(doc, id), now), next);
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

// Is there another review to come?
export const isQueued = (x) => x.idx < GRADUATED && !x.off;

export function queuedIds(doc, validIds) {
  const ok = validIds ? new Set(validIds) : null;
  return Object.entries(doc.review)
    .filter(([id, x]) => isQueued(x) && (!ok || ok.has(id)))
    .sort(([ia, a], [ib, b]) => a.due - b.due || (ia < ib ? -1 : 1))
    .map(([id]) => id);
}

export const clearedIds = (doc) => Object.keys(doc.review).filter((id) => doc.review[id].off);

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
  return { at: r.at, score: r.score, total: r.total };
}

function parseStart(s) {
  if (!isTime(s.t) || !Array.isArray(s.ids)) return null;
  const ids = [...new Set(s.ids)].filter((x) => QID_RE.test(x)).slice(0, MAX_ENTRIES);
  if (!ids.length) return null;
  const picks = (raw) => Object.fromEntries([...ids].sort().filter((id) => PICK_RE.test(raw?.[id])).map((id) => [id, raw[id]]));
  return {
    t: s.t,
    ids,
    picks: picks(s.picks),
    again: picks(s.again),
    on: ids.includes(s.on) ? s.on : null,
    atEnd: s.atEnd === true,
    mix: s.mix === true,
    filed: isTime(s.filed) ? s.filed : 0,
  };
}

export function parseDoc(raw, expectedTerm) {
  if (!isObj(raw) || raw.v !== DOC_VERSION) throw new Error('not a progress document');
  if (typeof raw.term !== 'string' || !TERM_RE.test(raw.term)) throw new Error('progress document has no term');
  if (expectedTerm && raw.term !== expectedTerm) throw new Error(`progress document is for ${raw.term}`);
  const stamped = (parse) => (x) => (isTime(x.t) ? parse(x) : null);
  const times = (list) => (Array.isArray(list) ? list : []).filter(isTime).slice(0, MAX_ENTRIES);
  const versions = (x) => Object.fromEntries(Object.entries(isObj(x) ? x : {}).filter(([at, t]) => TIME_KEY_RE.test(at) && isTime(t) && t > 0).slice(0, MAX_ENTRIES));

  const done = {};
  for (const [week, list] of Object.entries(isObj(raw.done) ? raw.done : {})) {
    if (!WEEK_RE.test(week) || !Array.isArray(list)) continue;
    const attempts = mergeAttempts(list.slice(0, MAX_ENTRIES).map(parseAttempt).filter(Boolean), []);
    if (attempts.length) done[week] = attempts;
  }
  return normal({
    v: DOC_VERSION,
    term: raw.term,
    done,
    tests: parseMap(raw.tests, TIME_KEY_RE, (x) => (isCount(x.score) && isCount(x.total) && x.score <= x.total
      ? { score: x.score, total: x.total, label: String(x.label ?? '').slice(0, 80) } : null)),
    review: parseMap(raw.review, QID_RE, stamped((x) => (Number.isInteger(x.idx) && x.idx >= 0 && x.idx <= GRADUATED && isTime(x.due)
      ? { idx: x.idx, due: x.due, t: x.t, ...(x.off === true && { off: true }) } : null))),
    seen: parseMap(raw.seen, QID_RE, (x) => (isTime(x.last) && typeof x.lastOk === 'boolean' ? {
      last: x.last,
      lastOk: x.lastOk,
      wrong: mergeWrong([], (Array.isArray(x.wrong) ? x.wrong : []).filter((w) => isTime(w?.t) && w.t <= x.last)
        .map((w) => ({ t: w.t, pick: PICK_RE.test(w.pick) ? w.pick : null }))),
    } : null)),
    days: parseMap(raw.days, DATE_RE, (x) => (isCount(x.n) ? { n: x.n, all: x.all === true } : null)),
    stars: parseMap(raw.stars, QID_RE, stamped((x) => (typeof x.on === 'boolean' ? { on: x.on, t: x.t } : null))),
    notes: parseMap(raw.notes, QID_RE, (x) => {
      const texts = parseMap(x.texts, TIME_KEY_RE, stamped((y) => (typeof y.text === 'string' ? { text: y.text.slice(0, MAX_TEXT), t: y.t } : null)));
      const gone = versions(x.gone);
      return Object.keys({ ...texts, ...gone }).length ? mergeNote(NO_NOTE, { gone, texts }) : null;
    }),
    handed: parseMap(raw.handed, WEEK_RE, stamped((x) => ({ mark: typeof x.mark === 'string' ? x.mark.slice(0, 400) : null, t: x.t }))),
    open: parseMap(raw.open, PAGE_RE, (x) => mergeOpen(NO_SITTINGS, { gone: times(x.gone), starts: parseMap(x.starts, TIME_KEY_RE, parseStart) })),
    keys: parseMap(raw.keys, KEY_RE, (x) => (x.kept === true ? { kept: true } : null)),
  });
}
