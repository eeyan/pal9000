#!/usr/bin/env node
// Checks the completion records that students submitted for a test, and works out the
// points.
//
//   npm run -s verify -- ~/Downloads/submissions.zip
//       the zip of an assignment's submissions, or a folder it was unzipped into.
//       Several are fine, and so are text files with records in them, typed from
//       screenshots or taken from an email: each goes to the student whose name it has.
//
//   --test 2              which set (src/assets/js/term.js). Without it, the one that
//                         most of the records are for
//   --csv report.csv      writes the whole report to a file as well
//   --grades export.csv --column "PAL 9000"
//                         fills in that column of a gradebook export, in a copy next to
//                         it. If the column has grades already, it needs --overwrite
//   --decisions file      instead of scripts/grading.local.json
//
// A week counts when a code confirms that it is complete, for the name of the student
// who submitted it, in any of their submissions. What it is worth is in
// scripts/grading.config.js.
//
// Some things no rule can settle: a record for another name, two students with the same
// weeks, times and scores, or text that can't be read. If that could change someone's
// points, they get none until the instructor decides (scripts/grading.config.js says
// how), and the report begins with it. It is never counted as zero in silence.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join, parse, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { readRecord } from '../src/assets/js/completion.js';
import { isComplete } from '../src/assets/js/status.js';
import { goalFor, SETS, TERM, testTitle, weekRange } from '../src/assets/js/term.js';
import { count, list } from '../src/assets/js/words.js';
import { DECISIONS, SECONDS_PER_QUESTION, SHARED_WEEKS, WORTH } from './grading.config.js';
import { openGradebook } from './lib/grades.js';
import { sameName, samePerson } from './lib/names.js';
import { Problem } from './lib/pal-api.js';
import { plain, readSubmissions } from './lib/submissions.js';

const ROOT = join(import.meta.dirname, '..');
const USAGE = 'usage: npm run -s verify -- <zip, folder or text file> [--test 1] [--csv report.csv] [--grades export.csv --column "PAL 9000" [--overwrite]]';

const inOrder = (weeks) => [...new Set(weeks)].sort((a, b) => a - b);
// "week 3", "weeks 1 and 3", "weeks 1 to 5"
function weekList(weeks) {
  const all = inOrder(weeks);
  const run = all.length > 2 && all.at(-1) - all[0] === all.length - 1;
  return `${all.length === 1 ? 'week' : 'weeks'} ${run ? `${all[0]} to ${all.at(-1)}` : list(all)}`;
}
const upper = (text) => text[0].toUpperCase() + text.slice(1);
const known = (student) => `${student.name}${student.id ? ` (${student.id})` : ''}`;
// What a decision about this student is listed under.
const keyOf = (student) => student.id ?? student.name;

// ---------- what was asked ----------

function options(args) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        test: { type: 'string' },
        csv: { type: 'string' },
        grades: { type: 'string' },
        column: { type: 'string' },
        overwrite: { type: 'boolean', default: false },
        decisions: { type: 'string' },
      },
    });
  } catch (err) {
    throw new Problem(`${err.message}\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  if (!positionals.length) throw new Problem(USAGE);
  if (Boolean(values.grades) !== Boolean(values.column)) throw new Problem(`--grades and --column go together: the export, and the name of the column to fill in.\n${USAGE}`);

  // npm runs this in the repository, whatever folder it was called from.
  const path = (p) => p && resolve(process.env.INIT_CWD ?? '.', p);
  const files = positionals.map(path);
  const [csv, grades, decisions] = [values.csv, values.grades, values.decisions].map(path);
  const { dir, name, ext } = parse(grades ?? '');
  const filled = grades && join(dir, `${name}-filled${ext}`);
  for (const file of [...files, csv, grades, decisions]) if (file) keepPrivate(file);
  if (csv && [...files, grades, filled].includes(csv)) throw new Problem(`${csv} is in use for something else. Give the report another name.`);
  return { ...values, files, csv, grades, filled, decisions };
}

// Everything here is about students, and this repository is public. So none of it may
// be where git would pick it up.
function keepPrivate(file) {
  if (relative(ROOT, file).startsWith(`..${sep}`)) return;
  const { status } = spawnSync('git', ['check-ignore', '--quiet', file], { cwd: ROOT });
  if (status !== 0) throw new Problem(`${file} is about students, and this repository is public. Keep it somewhere else, or have git ignore it.`);
}

function readDecisions(given, set) {
  const file = given ?? DECISIONS;
  const wrong = (what) => new Problem(`${file}: ${what}`);
  let all;
  try {
    all = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT' && !given) return {};
    throw wrong(err.message);
  }
  keepPrivate(file);
  const strange = Object.keys(all).find((key) => !SETS.some((s) => String(s.set) === key));
  if (strange) throw wrong(`there is no set "${strange}". There is ${list(SETS.map((s) => `"${s.set}" for ${s.test}`))}.`);
  const decisions = all[set.set] ?? {};
  for (const [who, { weeks, why, ...more }] of Object.entries(decisions)) {
    if (!Array.isArray(weeks) || !weeks.every((week) => set.weeks.includes(week))) throw wrong(`${who} needs "weeks", a list with any of ${set.weeks.join(', ')} in it.`);
    if (typeof why !== 'string' || !why.trim()) throw wrong(`${who} needs a "why".`);
    if (Object.keys(more).length) throw wrong(`${who} has "${Object.keys(more)[0]}", which means nothing here. There is "weeks" and "why".`);
  }
  return decisions;
}

// The set in question: the one given, or the one that most records are for.
function chooseSet(given, students) {
  const records = students.flatMap((s) => s.submissions.map((x) => x.record));
  const votes = (set) => records.filter((r) => r.test === set.set).length;
  const set = given === undefined ? SETS.toSorted((a, b) => votes(b) - votes(a))[0] : SETS.find((s) => String(s.set) === given);
  if (!set) throw new Problem(`--test has to be ${SETS.map((s) => `${s.set} (${testTitle(s)})`).join(' or ')}.`);
  if (given === undefined && !votes(set)) throw new Problem(`There is no record here that can be read. To see what there is, say which test it is for: --test ${SETS[0].set}`);
  return set;
}

// ---------- who submitted what ----------

const isBlank = ({ record }) => !record.weeks.length && !record.none.length && !record.unreadable.length;

// → { students, loose }
//   students  [{ id, name, submissions: [{ from, typed, text, files, record }] }], one
//             for each id, and one for each other name in the text files
//   loose     what belongs to nobody, in words
function collect(files) {
  const byId = new Map();
  const typed = [];
  const loose = [];
  for (const file of files) {
    const { submissions, others } = readSubmissions(file);
    loose.push(...others.map((other) => `${other} in ${basename(file)} is not in a student's folder.`));
    for (const { id, student, date, text, files: attached } of submissions) {
      if (id === null) {
        const parts = text.split(/(?=\bname\s*:)/i);
        typed.push(...parts.map((part) => ({ from: basename(file), typed: true, text: part, files: [] })));
      } else {
        if (!byId.has(id)) byId.set(id, { id, name: student, submissions: [] });
        byId.get(id).submissions.push({ from: date, typed: false, text, files: attached });
      }
    }
  }

  // Codes that don't fit the student who submitted them may fit a classmate.
  const students = [...byId.values()];
  const names = students.map((s) => s.name);
  for (const { name, submissions } of students) {
    for (const submission of submissions) submission.record = readRecord(submission.text, [name, ...names]);
  }
  for (const part of typed) {
    part.record = readRecord(part.text, names);
    const name = part.record.weeks[0]?.name ?? part.record.name;
    const [same, close] = [sameName, samePerson].map((fits) => students.filter((s) => fits(s.name, name)));
    const [first, ...more] = same.length ? same : close;
    if (!name) loose.push(...part.record.unreadable.map((u) => `“${u.line}” in ${part.from} has no name to go with it.`));
    else if (more.length) loose.push(`The record for ${name} in ${part.from} fits ${list([first, ...more].map(known))}. Decide who gets it, as below.`);
    else if (first) first.submissions.push(part);
    else students.push({ id: null, name, submissions: [part] });
  }
  return { students: students.toSorted((a, b) => a.name.localeCompare(b.name)), loose };
}

// ---------- what counts ----------

// Adds to each student what their records come to for one set:
//   best       week → their best result that a code confirms
//   complete   the weeks that are complete
//   questions  what no rule can settle: [{ text, weeks, blank, evenAtMost }]. The weeks
//              are those it would add. `evenAtMost`: it matters even to someone who has
//              the most points already
//   notes      what is worth a look, and counts
//   decision   the instructor's, or null
//   counted    the weeks that count, and `points` for them; null until it is decided
function assess(students, set, decisions) {
  const { perWeek, max } = WORTH[set.set];
  const worth = (weeks) => Math.min(max, perWeek * weeks.length);
  const canGain = ({ complete }) => worth(complete) < Math.min(max, perWeek * set.weeks.length);
  const here = ({ week }) => set.weeks.includes(week);
  // A name that is spelled a little differently is fine, unless it is a classmate's.
  const isName = (name, student) => sameName(name, student.name)
    || (samePerson(name, student.name) && !students.some((s) => s !== student && sameName(name, s.name)));

  for (const student of students) {
    const weeks = student.submissions.flatMap((s) => s.record.weeks).filter(here);
    student.own = weeks.filter((w) => isName(w.name, student));
    student.foreign = weeks.filter((w) => !student.own.includes(w));
    student.best = new Map();
    for (const w of student.own) if (isBetter(w, student.best.get(w.week))) student.best.set(w.week, w);
    student.complete = set.weeks.filter((week) => isComplete(student.best.get(week)));
    student.broken = student.submissions.flatMap(({ record }) => record.unreadable
      .filter((u) => (u.week === null ? record.test === null || speaksOf(record, set) : here(u))))
      .filter((u) => !student.complete.includes(u.week) && (u.score === null || isComplete(u)));
    student.questions = [];
    student.notes = [];
  }
  compare(students);
  for (const student of students) {
    askAboutNames(student, students);
    askAboutText(student, set);
    const attached = student.submissions.filter((s) => !isBlank(s)).flatMap((s) => s.files);
    if (attached.length && canGain(student)) student.notes.push(`Attached to the record: ${list(attached)}.`);
    student.notes.push(...hurried(student), ...rewritten(student));

    const open = student.questions.some((q) => q.evenAtMost || canGain(student));
    student.decision = decisions[keyOf(student)] ?? null;
    student.counted = student.decision ? inOrder(student.decision.weeks) : open ? null : student.complete;
    student.points = student.counted && worth(student.counted);
  }
}

const isBetter = (a, b) => !b || a.score * b.total > b.score * a.total || (a.score * b.total === b.score * a.total && a.at < b.at);

const speaksOf = (record, set) => [...record.weeks, ...record.unreadable].map((x) => x.week).concat(record.none).some((week) => set.weeks.includes(week));

// Two students with the same weeks finished in the same minutes with the same scores.
function compare(students) {
  const finished = new Map(); // a result → who has it
  for (const student of students) {
    for (const { week, at, score, total } of student.own) {
      const result = [week, at, score, total].join();
      if (!finished.has(result)) finished.set(result, { week, who: new Set() });
      finished.get(result).who.add(student);
    }
  }
  for (const student of students) {
    const shared = new Map();
    for (const { week, who } of finished.values()) {
      if (!who.has(student)) continue;
      for (const other of who) if (other !== student) shared.set(other, [...shared.get(other) ?? [], week]);
    }
    for (const [other, weeks] of shared) {
      const [them, s] = weeks.length === 1 ? ['it', ''] : ['them', 's'];
      const text = `${upper(weekList(weeks))}: ${known(other)} finished ${them} in the same minute${s} with the same score${s}.`;
      if (weeks.length >= SHARED_WEEKS) student.questions.push({ text, weeks: [], evenAtMost: true });
      else student.notes.push(text);
    }
  }
}

// Weeks that belong to another name.
function askAboutNames(student, students) {
  for (const [name, all] of Map.groupBy(student.foreign, (w) => w.name)) {
    const namesakes = students.filter((s) => s !== student && sameName(s.name, name));
    const owner = namesakes.find((s) => s.own.some((w) => all.some((x) => x.code === w.code))) ?? namesakes[0];
    owner?.notes.push(`${known(student)} submitted a record for this name too.`);
    const weeks = all.filter(isComplete).map((w) => w.week).filter((week) => !student.complete.includes(week));
    if (!weeks.length) continue;
    const who = `${name}, ${owner ? `who submitted one too${owner.id ? ` (${owner.id})` : ''}` : 'and no other student here has that name'}`;
    const printed = student.submissions.some((s) => readRecord(s.text).weeks.some((w) => w.name === name));
    const text = printed ? `The record is for ${who}.` : `The codes are for ${who}. But the record has another name on it, or none.`;
    student.questions.push({ text: `${text} It has ${weekList(weeks)}.`, weeks });
  }
}

const UNREADABLE = {
  'no code': (n) => `${count(n, 'line')} without a code`,
  'wrong code': (n) => `${count(n, 'line')} with a code that fits neither the line nor any name here`,
  'lines missing': () => 'The record says that more weeks are complete than it lists',
};

// Text that says less than it should, or nothing.
function askAboutText(student, set) {
  for (const [why, broken] of Map.groupBy(student.broken, (u) => u.why)) {
    const [first, ...more] = new Set(broken.map((u) => u.line));
    const weeks = broken.map((u) => u.week).filter((week) => week !== null);
    student.questions.push({ text: `${UNREADABLE[why](more.length + 1)}: “${first}”${more.length ? ` and ${more.length} more` : ''}`, weeks });
  }

  // A record typed from a picture stands for the picture.
  const blank = student.submissions.some((s) => s.typed && !isBlank(s)) ? [] : student.submissions.filter(isBlank);
  for (const { from, text, files } of blank) {
    const words = plain(text);
    const said = words && `it says “${words.length > 120 ? `${words.slice(0, 120)}…` : words}”`;
    student.questions.push({ text: `${from}: ${[files.length && `only ${list(files)}`, said].filter(Boolean).join(', and ') || 'it is empty'}`, weeks: [], blank: true });
  }

  const records = student.submissions.map((s) => s.record);
  const other = SETS.find((s) => s !== set && records.some((r) => speaksOf(r, s)));
  if (other && !records.some((r) => speaksOf(r, set))) student.questions.push({ text: `The record is for ${other.test}, ${weekRange(other)}.`, weeks: [] });
}

// Weeks finished so soon after the one before that nobody could have read them.
function hurried(student) {
  const runs = [];
  for (const w of [...student.best.values()].sort((a, b) => a.at - b.at)) {
    const before = runs.at(-1)?.at(-1);
    if (before && w.at - before.at < w.total * SECONDS_PER_QUESTION * 1000) runs.at(-1).push(w);
    else runs.push([w]);
  }
  return runs.filter((run) => run.length > 1).map(([first, ...rest]) => {
    const minutes = Math.round((rest.at(-1).at - first.at) / 60_000);
    const questions = rest.reduce((n, w) => n + w.total, 0);
    return `${upper(weekList(rest.map((w) => w.week)))}, ${count(questions, 'question')}: finished ${minutes ? `within ${count(minutes, 'minute')} of` : 'in the same minute as'} week ${first.week}.`;
  });
}

// Lines that say something else than their code.
const rewritten = (student) => new Set(student.own.filter((w) => w.changed)
  .map((w) => `“${w.line}” The code is for week ${w.week}, ${w.score} of ${w.total}, and that is what counts.`));

// ---------- the report ----------

// How a week stands, in a few words.
function standing(student, week) {
  const best = student.best.get(week);
  if (isComplete(best)) return `${best.score} of ${best.total}`;
  const line = student.submissions.flatMap((s) => s.record.unreadable).find((u) => u.week === week);
  if (line) return line.why === 'no code' ? 'line without a code' : 'code does not fit';
  const other = student.foreign.find((w) => w.week === week);
  if (other) return `on a record for ${other.name}`;
  if (best) return `${best.score} of ${best.total}, ${goalFor(best.total)} needed`;
  if (student.submissions.every(isBlank)) return 'nothing to read';
  return student.submissions.some((s) => s.record.none.includes(week)) ? 'not done' : 'not in the record';
}

const heading = (text) => `\n${text}\n${'-'.repeat(text.length)}`;

function report(students, set, loose, decisions) {
  const open = students.filter((s) => s.points === null);
  const zero = students.filter((s) => s.points === 0);
  const submissions = students.flatMap((s) => s.submissions);
  const typed = submissions.filter((s) => s.typed).length;
  const out = [
    `${testTitle(set)}, ${weekRange(set)}, ${TERM.label}`,
    `${count(students.length, 'student')}, ${count(submissions.length - typed, 'submission')}${typed ? ` and ${count(typed, 'record')} from text files` : ''}.`,
    open.length ? `${open.length} NEED YOUR DECISION and have no points until then. The other ${students.length - open.length} are done.` : 'Nothing needs your decision.',
  ];
  if (zero.length) out.push(`0 points: ${list(zero.map(known))}.`);

  const about = (title, whose, linesOf) => {
    const some = whose.filter((s) => linesOf(s).length);
    if (some.length) out.push(heading(title(some.length)), ...some.flatMap((s) => [known(s), ...linesOf(s).map((line) => `    ${line}`)]));
  };
  about((n) => `NOTHING TO READ from ${count(n, 'student')}`, open, (s) => s.questions.filter((q) => q.blank).map((q) => q.text));
  if (open.some((s) => s.questions.some((q) => q.blank))) out.push('Ask for the text of the record, or type it into a text file and add that file to the command.');
  if (loose.length) out.push(heading('LEFT OVER, and counted for nobody'), ...loose);
  about((n) => `YOUR DECISION about ${count(n, 'student')}`, open, (s) => [...s.questions.filter((q) => !q.blank).map((q) => q.text), ...s.notes]);
  if (open.length) out.push(heading('HOW TO DECIDE'), howTo(open, set, decisions));
  about(() => 'WORTH A LOOK, and counted', students.filter((s) => s.points !== null && !s.decision), (s) => [...s.questions.map((q) => q.text), ...s.notes]);
  about(() => 'DECIDED BY YOU', students.filter((s) => s.decision), (s) => {
    const more = s.complete.filter((week) => !s.counted.includes(week));
    return [`${s.counted.length ? upper(weekList(s.counted)) : 'No week'}. ${s.decision.why}`, more.length && `The record has ${weekList(more)} too.`].filter(Boolean);
  });

  const rows = students.map((s) => {
    const weeks = s.counted ?? s.complete;
    const rest = Map.groupBy(set.weeks.filter((week) => !weeks.includes(week)), (week) => standing(s, week));
    return [s.name, s.id ?? '', s.points === null ? '?' : String(s.points), weeks.join(' ') || '-', [...rest].map(([how, which]) => `${weekList(which)}: ${how}`).join('; ')];
  });
  const table = [['Student', 'Id', 'Points', 'Weeks', 'The other weeks'], ...rows];
  const widths = table[0].map((_, i) => Math.max(...table.map((row) => row[i].length)));
  out.push(heading('EVERYONE'), ...table.map((row) => row.map((cell, i) => cell.padEnd(i < 4 ? widths[i] : 0)).join('  ').trimEnd()));
  return out.join('\n');
}

function howTo(open, set, decisions) {
  const lines = open.map((s) => {
    const weeks = inOrder([...s.complete, ...s.questions.flatMap((q) => q.weeks)]);
    return `    ${JSON.stringify(keyOf(s))}: { "weeks": [${weeks.join(', ')}], "why": "" }`;
  });
  return [
    `Add these lines to ${decisions ?? DECISIONS}`,
    'and run this again. The weeks listed for a student count, and no others. Here they are',
    'all that the records show: take out what you don\'t accept, and write down why.',
    '',
    `{\n  "${set.set}": {\n${lines.join(',\n')}\n  }\n}`,
  ].join('\n');
}

// The same for a spreadsheet, with a line for each student.
function asCsv(students, set) {
  const cell = (value) => {
    const text = String(value ?? '').replace(/^[=+\-@]/, '\'$&'); // or a spreadsheet would take it for a formula
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const header = ['Student', 'Id', 'Name on the record', 'Submissions', 'Status', 'Points', 'Weeks that count', ...set.weeks.map((week) => `Week ${week}`), 'Notes'];
  const rows = students.map((s) => [
    s.name, s.id, list([...new Set(s.submissions.map((x) => x.record.name).filter(Boolean))]), s.submissions.length,
    s.decision ? 'decided' : s.points === null ? 'needs a decision' : 'counted', s.points, s.counted?.join(' '),
    ...set.weeks.map((week) => standing(s, week)),
    [s.decision?.why, ...s.questions.map((q) => q.text), ...s.notes].filter(Boolean).join(' '),
  ]);
  // The first character tells Excel that this is UTF-8.
  return `\ufeff${[header, ...rows].map((row) => `${row.map(cell).join(',')}\r\n`).join('')}`;
}

function gradesReport({ item, others }, { filled, waiting, absent, unmatched }, file) {
  const named = (name, before) => `${name}${before ? ` (still has ${before})` : ''}`;
  const out = [heading('GRADEBOOK'), `“${item}” is filled in for ${count(filled.length, 'student')}, in ${file}`];
  if (unmatched.length) out.push('NOT FOUND there, so type these in yourself:', ...unmatched.map(({ student, why }) => `    ${known(student)}: ${student.points ?? 'undecided'}. ${upper(why)}.`));
  if (waiting.length) out.push(`Left as they were, until you decide: ${list(waiting.map(({ student, before }) => named(student.name, before)))}.`);
  if (absent.length) out.push(`Left as they were, with nothing submitted: ${list(absent.map(({ name, before }) => named(name, before)))}.`);
  if (others.length) out.push(`The file also has ${list(others.map((name) => `“${name}”`))}. Importing it sets those back to what they were when you exported it.`);
  return out.join('\n');
}

// ---------- main ----------

function main() {
  const { files, test, csv, grades, column, overwrite, filled, decisions } = options(process.argv.slice(2));
  const { students, loose } = collect(files);
  const set = chooseSet(test, students);
  const decided = readDecisions(decisions, set);
  const book = grades && openGradebook(readFileSync(grades), { column, max: WORTH[set.set].max, overwrite });

  assess(students, set, decided);
  const unknown = Object.keys(decided).filter((key) => !students.some((s) => keyOf(s) === key));
  loose.push(...unknown.map((key) => `Your decision about ${key}: nobody with that id has submitted anything.`));
  console.log(report(students, set, loose, decisions));
  if (csv) {
    writeFileSync(csv, asCsv(students, set));
    console.log(`\nThe report is also in ${csv}`);
  }
  if (book) {
    const result = book.fill(students);
    writeFileSync(filled, result.bytes);
    console.log(gradesReport(book, result, filled));
  }
}

try {
  main();
} catch (err) {
  // The message of a file that can't be opened says all there is to say.
  console.error(err instanceof Problem || err.syscall ? err.message : err);
  process.exitCode = 1;
}
