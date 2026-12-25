// A class that submits its completion records for the first test. Everyone in it is
// invented, and is there for something that the checker has to get right. The records
// come from the real recordFor(), so this holds for any semester.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { recordFor } from '../../src/assets/js/completion.js';
import { addAttempt, emptyDoc } from '../../src/assets/js/doc.js';
import { goalFor, SETS, TERM } from '../../src/assets/js/term.js';
import { WORTH } from '../../scripts/grading.config.js';

export const ROOT = join(import.meta.dirname, '../..');
export const [TEST, FINAL] = SETS;
export const WEEKS = TEST.weeks;

// The points for so many complete weeks before the first test.
export const worth = (weeks) => Math.min(WORTH[TEST.set].max, WORTH[TEST.set].perWeek * weeks);

// Runs the checker as npm does when it is called from the folder `from`.
// → { status, out, err }
export const runChecker = (from, args) => new Promise((done) => {
  execFile('node', ['scripts/verify.js', ...args], { cwd: ROOT, env: { ...process.env, INIT_CWD: from } }, (failed, out, err) => done({ status: failed ? failed.code : 0, out, err }));
});

const DAY = 86_400_000;
const START = Date.parse('2027-02-01T14:00:00Z');

// → a progress document. `scores` is a list with a score for each of the weeks in
// `set`, or null: [9, null, 4] of 12 questions. Every student is a few hours apart
// from the others, given by `hour`, and does a week every five days.
export function progress(scores, { set = TEST, total = 12, hour = 0, at = (i) => START + i * 5 * DAY + hour * 3_600_000 } = {}) {
  return scores.reduce((doc, score, i) => (score === null ? doc : addAttempt(doc, set.weeks[i], { at: at(i), score, total })), emptyDoc(TERM.id));
}

// The text such a student copies, and scores for a student who did every week.
export const record = (name, scores, options) => recordFor(options?.set ?? TEST, progress(scores, options), name).text;
export const every = (score, set = TEST) => set.weeks.map(() => score);
// The first of the weeks have these scores, and the rest are not done.
const some = (...scores) => WEEKS.map((_, i) => scores[i] ?? null);
const BELOW = goalFor(12) - 1;

// How a text box, an email or a word processor hands a text on.
const paragraphs = (text) => `<html><head><title>Submission</title></head><body>${text.split('\n').map((line) => `<p>${line}</p>`).join('\n')}</body></html>`;
const breaks = (text) => `<div>${text.split('\n').join('<br>')}</div>`;
const oneLine = (text) => `<p>${text.split('\n').join(' ').replaceAll(' of ', '&nbsp;of&nbsp;')}</p>`;

const jordan = record('Jordan Rivera', every(11), { hour: 3 });
const mei = record('Mei-Ling Vasquez', some(9, 12, 10, BELOW), { hour: 2 });
const shared = every(10);

// [id, name in the course site, …submissions], a submission being HTML or { files }.
const CLASS = [
  // every week complete, and the accent left out of the name
  [101, 'Ana Beltrán', paragraphs(record('Ana Beltran', every(12), { hour: 1 }))],
  // three weeks complete, one with too few right, the rest not done
  [102, 'Mei-Ling Vasquez', breaks(mei)],
  // two students with the same name
  [103, 'Jordan Rivera', paragraphs(jordan)],
  [104, 'Jordan Rivera', paragraphs(record('Jordan Rivera', some(9, 10), { hour: 4 }))],
  // submits the first Jordan's record
  [105, 'Casey Lin', breaks(jordan)],
  // one connected her phone to the other's progress
  [106, 'Devon Ortiz', paragraphs(record('Devon Ortiz', shared, { hour: 6 }))],
  [107, 'Sam Park', paragraphs(record('Samuel Park', shared, { hour: 6 }))],
  // two submissions: a new phone in between, without the first weeks
  [108, 'Priya Raman', paragraphs(record('Priya Raman', some(9, 12, BELOW), { hour: 8 })), paragraphs(record('Priya Raman', WEEKS.map((_, i) => (i < 2 ? null : 11)), { hour: 9 }))],
  // everything on one line, and a typing mistake in the name
  [109, 'Riley Novak', oneLine(record('Riley Novack', every(9), { hour: 10 }))],
  // a screenshot, typed out by the instructor (typedRecords)
  [110, 'Tomasz Łukasik', { files: ['Screenshot 2027-03-08 at 9.12.03\u202fPM.png'] }],
  // a message without a record
  [111, 'Grace Okafor', paragraphs('Hi Professor, I finished all of the weeks but I can\'t find where to copy it. Thank you!')],
  // all weeks within a few minutes, long after midnight
  [112, 'Hana Kim', paragraphs(record('Hana Kim', every(12), { at: (i) => START + 30 * DAY + i * 60_000 }))],
  // one line lost its code
  [113, 'Omar Haddad', breaks(record('Omar Haddad', every(10), { hour: 13 }).replace(new RegExp(`(Week ${WEEKS[1]}: .*?)\\. Code \\S+`), '$1.'))],
  // the same name the other way around, with accents
  [114, 'Anh Tran', paragraphs(record('Trần Ánh', every(11), { hour: 14 }))],
  // a better score typed over the real one
  [115, 'Benjamin Whitfield', paragraphs(record('Ben Whitfield', some(12, BELOW, 11), { hour: 15 }).replace(`not complete, best ${BELOW} of 12, ${goalFor(12)} needed`, 'complete, 12 of 12'))],
  // the record for the other test
  [116, 'Nia Brooks', paragraphs(record('Nia Brooks', every(10, FINAL), { set: FINAL, hour: 16 }))],
  // his own name typed over the one on a classmate's record
  [117, 'Ivan Petrov', breaks(mei.replace('Mei-Ling Vasquez', 'Ivan Petrov'))],
  // lost her phone; the instructor decided what counts
  [118, 'Zoe Adler', paragraphs(record('Zoe Adler', some(null, null, 10), { hour: 18 }))],
  // one week in the same minute with the same score, by chance
  [119, 'Leo Marchetti', paragraphs(record('Leo Marchetti', every(11), { at: (i) => START + i * 5 * DAY + (i ? 19 : 20) * 3_600_000 }))],
  [120, 'Inês Duarte', breaks(record('Inês Duarte', every(11), { hour: 20 }))],
  // a screenshot that nobody typed out
  [121, 'Kofi Mensah', { files: ['IMG_0412.HEIC'] }],
  // a name that nobody in the class has
  [122, 'Lucia Ferrari', paragraphs(record('Lulu F', every(9), { hour: 22 }))],
  // finished a week, but with too few right
  [123, 'Eli Stone', paragraphs(record('Eli Stone', some(BELOW), { hour: 23 }))],
];
export const CLASS_SIZE = CLASS.length;

// What the instructor typed from Tomasz's screenshot, and the record that a student
// who never submitted sent by email.
export const typedRecords = `Typed from screenshots:\n\n${record('Tomasz Lukasik', some(12, 10), { hour: 11 })
  .replace(/Code 0(\S+)/g, 'code O$1').replace('PAL 9000 completion record', 'completion record')}\n\n${record('Wen Zhao', every(12), { hour: 12 })}\n`;

export const decisions = { [TEST.set]: { 118: { weeks: WEEKS, why: 'Showed me the finished weeks in class before her phone was stolen.' } } };

// The zip as the course site makes it: a folder for each submission, and a page that
// lists them.
export function classZip() {
  const entries = [['index.html', '<html><body><h1>Submissions</h1></body></html>']];
  for (const [id, name, ...submissions] of CLASS) {
    submissions.forEach((submission, i) => {
      const folder = `${id}-88210 - ${name} - Mar ${8 + i}, 2027 545 PM/`;
      if (typeof submission === 'string') entries.push([`${folder}TextSubmission-${id}${i}.html`, submission]);
      else entries.push(...submission.files.map((file) => [folder + file, 'not text']));
    });
  }
  return zipOf(entries);
}

export function zipOf(entries) {
  const files = [];
  const directory = [];
  let at = 0;
  for (const [name, text] of entries) {
    const [label, bytes] = [Buffer.from(name), Buffer.from(text)];
    const packed = deflateRawSync(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version
    local.writeUInt16LE(0x800, 6); // names are in UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(label.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(at, 42);
    files.push(local, label, packed);
    directory.push(central, label);
    at += local.length + label.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...files, ...directory, end]);
}

// The gradebook as the course site exports it. Leo Marchetti isn't in it, and Paul
// Dubois submitted nothing. `ids` makes OrgDefinedId the same number as in the zip.
export const COLUMN = 'PAL 9000 Test 1';
export function gradebook({ ids = false, grades = {} } = {}) {
  const { max } = WORTH[TEST.set];
  const header = ['OrgDefinedId', 'Username', 'Last Name', 'First Name', 'Midterm, part A Points Grade <Numeric MaxPoints:100 Weight:25>',
    `${COLUMN} Points Grade <Numeric MaxPoints:${max}>`, `PAL 9000 Final Points Grade <Numeric MaxPoints:${max}>`, 'Participation Text Grade <Text>', 'End-of-Line Indicator'];
  const people = [...CLASS.filter(([, name]) => name !== 'Leo Marchetti'), [124, 'Paul Dubois'], [125, 'Wen Zhao']];
  const rows = people.map(([id, name]) => {
    const [first, last] = name.split(/ (?=[^ ]+$)/);
    return [`#${ids ? id : 90_000_000 + id}`, `#${first[0]}${last}${id}`.toLowerCase(), id === 113 ? `${last}, Jr.` : last, first, id % 40 + 60, grades[id] ?? '', '', id === 111 ? 'Said "great" things' : '', '#'];
  });
  const cell = (value) => (/[",]/.test(value) ? `"${String(value).replaceAll('"', '""')}"` : value);
  return Buffer.from(`\ufeff${[header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`);
}
