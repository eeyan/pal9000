// A student's own copy of their progress: as a file, as text, and read back again.
// A completion record will do too; it has the finished weeks and nothing else.
//
// Here is only what is in a copy and how to say it. Adding one to the progress is
// adopt() in doc.js, which never removes anything.

import { readRecord } from './completion.js';
import { addAttempt, adopt, bestAttempt, emptyDoc, parseDoc, queuedIds, sitting, starredIds } from './doc.js';
import { TERM, WEEKS } from './term.js';
import { count, date, list } from './words.js';

const FORMAT = 'PAL 9000 progress';
const FALL = 'Fall 2026'; // the first semester, whose copies and records look different
const SEASONS = { SP: 'Spring', SU: 'Summer', FA: 'Fall', WI: 'Winter' };

// ---------- making one ----------

// JSON that says at the top, for a person who opens it, what it is and whose. The
// progress follows with a line for each entry, so that a mail program has no long
// line to break in the middle of something.
export function makeCopy({ doc, name, now }) {
  const about = JSON.stringify({
    format: FORMAT,
    course: `${TERM.course}, ${TERM.label}`,
    saved: new Date(now).toISOString(),
    name,
    contains: contents(doc),
    'how to use it': 'On the PAL 9000 site, open Settings, go to A copy of your progress, and restore this copy there.',
  }, null, 1);
  return `${about.slice(0, -2)},\n "progress": ${JSON.stringify(doc).replaceAll('},"', '},\n"')}\n}\n`;
}

export const copyFileName = (now) => `PAL 9000 progress, ${date(now, now)}.json`;

// ---------- reading one ----------

const notOurs = 'This is not a PAL 9000 copy. Check that you chose the right file or copied all of the text.';
const incomplete = 'This copy is incomplete and cannot be used. Check that you copied all of the text, or try an earlier copy.';
const otherTerm = (what, label) => `This ${what} belongs to ${label} and cannot be used in ${TERM.label}.`;

// Mail programs break lines and quote them.
function parseJson(text) {
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1).replace(/\s*\n[>\s]*/g, ' ').replaceAll('\u00a0', ' ');
  try { return JSON.parse(body); } catch { return null; }
}

// → { kind: 'copy' or 'record', doc, name, saved } or { problem }, in words.
// `saved` is when a copy was made. `name` helps with a record that has lost its own.
export function readCopy(text, name = '') {
  if (/PAL 9000\W+(COMPLETION LOG|WEEK \d\d)\b|\bW\d\d\s*[✓□]/i.test(text)) return { problem: otherTerm('completion record', FALL) };
  if (text.includes('"format"')) return fromJson(parseJson(text));
  return fromRecord(text, name);
}

function fromJson(data) {
  if (!data) return { problem: incomplete };
  if (String(data.format).startsWith('pal9000-backup-')) return { problem: otherTerm('copy', FALL) };
  if (data.format !== FORMAT) return { problem: notOurs };
  let doc;
  try { doc = parseDoc(data.progress); } catch { return { problem: incomplete }; }
  if (doc.term !== TERM.id) return { problem: otherTerm('copy', `${SEASONS[doc.term.slice(0, 2)] ?? ''} ${doc.term.slice(2)}`.trim()) };
  const saved = Date.parse(data.saved);
  return { kind: 'copy', doc, name: typeof data.name === 'string' ? data.name : '', saved: Number.isFinite(saved) ? saved : null };
}

function fromRecord(text, ownName) {
  const label = /completion record,[^,\n]*,\s*((?:Spring|Summer|Fall|Winter)\s+\d{4})/i.exec(text)?.[1];
  if (label && label.toLowerCase() !== TERM.label.toLowerCase()) return { problem: otherTerm('completion record', label) };
  const record = readRecord(text, [ownName]);
  if (!record.weeks.length) {
    const looksLikeOne = record.unreadable.length || record.none.length;
    return { problem: looksLikeOne ? 'No finished weeks could be confirmed in this text. Paste the whole record, including the line with your name.' : notOurs };
  }
  // Two students' records in one text: only the first one's.
  const mine = record.weeks.filter((w) => w.name === record.weeks[0].name);
  const doc = mine.reduce((d, { week, at, score, total }) => addAttempt(d, week, { at, score, total }), emptyDoc(TERM.id));
  return { kind: 'record', doc, name: mine[0].name, saved: null };
}

// ---------- in words ----------

const phrase = (parts) => list(parts.filter(([n]) => n > 0).map(([n, one, many]) => count(n, one, many)));
const named = (weeks) => `${weeks.length === 1 ? 'week' : 'weeks'} ${list(weeks)}`;
const size = (x) => Object.keys(x).length;

// What there is: "3 finished weeks and 12 review questions"
export function contents(doc) {
  const weeks = size(doc.done);
  return phrase([
    [weeks, 'finished week'],
    [size(doc.tests), 'practice test'],
    weeks ? [queuedIds(doc).length, 'review question'] : [size(doc.seen), 'answered question'],
  ]) || 'nothing yet';
}

const bestShare = (doc, week) => { const best = bestAttempt(doc, week); return best ? best.score / best.total : -1; };
// How many questions of a week that isn't finished have an answer.
function answered(doc, week) {
  const s = sitting(doc, `week-${week}`);
  return s && !s.filed ? size(s.picks) : 0;
}

// What adding `incoming` would bring that isn't here: "week 2, a better score for week
// 3, your answers so far in week 4 and 12 review questions", or null for nothing.
export function brings(doc, incoming, now) {
  const next = adopt(doc, incoming, now);
  const better = WEEKS.filter((week) => bestShare(next, week) > bestShare(doc, week));
  const begun = WEEKS.filter((week) => answered(next, week) > answered(doc, week));
  const notes = (d) => Object.values(d.notes).flatMap((note) => Object.values(note.texts)).filter((x) => x.text).length;
  const more = (...kinds) => phrase(kinds.map(([of, ...words]) => [of(next) - of(doc), ...words]));
  const [again, added] = [better.filter((week) => doc.done[week]), better.filter((week) => !doc.done[week])];
  return list([
    added.length && named(added),
    again.length && `a better score for ${named(again)}`,
    begun.length && `your answers so far in ${named(begun)}`,
    more([(d) => size(d.tests), 'practice test'], [(d) => queuedIds(d).length, 'review question'], [notes, 'note'], [(d) => starredIds(d).length, 'starred question']),
  ].filter(Boolean)) || more([(d) => size(d.seen), 'answered question'], [(d) => size(d.days), 'review day']) || null;
}
