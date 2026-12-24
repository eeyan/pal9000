#!/usr/bin/env node
// Verify pasted PAL 9000 completion logs in bulk.
//
//   node scripts/verify.js submissions.txt            # one or many logs, concatenated
//   node scripts/verify.js --set 1 submissions.txt    # only count weeks in set 1
//   node scripts/verify.js --csv submissions.txt      # CSV instead of a table
//   node scripts/verify.js --min-score 0.5 subs.txt   # score floor (default 0.7)
//   cat log.txt | node scripts/verify.js
//   node scripts/verify.js --set 2 submissions.zip [typed.txt]
//
// A .zip is the LMS's bulk download of the assignment's submissions. Each log
// in it is tied to the student who submitted it: the output gains a leading
// STUDENT column (enter points against that, not the typed NAME), logs merge
// per student, a typed NAME that isn't the submitting student is flagged,
// and submissions with no log in them (attachment only) are listed. Plain
// text passed alongside (screenshots typed out) joins the student whose name
// its NAME line matches.
//
// Input is plain text: every "PAL 9000 · COMPLETION LOG" header starts a new
// student's log. Paste Brightspace text submissions one after another (or
// export them and concatenate). Output: one row per student (logs with the
// same name are merged — phone + laptop) with the count of weeks whose codes
// verify under that name, per set; a separate OTHER count for records that
// verify only under a *different* name (SIGNED AS …) — those never count
// automatically, the instructor decides; and flags: invalid codes, unsigned
// records, codes that appear in more than one student's log (shared
// screenshots), two NAME lines in one chunk (header-less paste), and record
// lines that didn't parse (mangled separators).
import { readFileSync } from 'node:fs';
import { LOG_HEADER, normalizeName, parseLog, verifyCompletion } from '../src/assets/js/completion.js';
import { SETS } from '../src/assets/js/sets.js';
import { readSubmissions, sameStudent } from './lib/submissions.js';

const args = process.argv.slice(2);
let onlySet = null;
let csv = false;
let minScore = 0.7; // a week counts only if the on-file best score clears this
const files = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--set') onlySet = Number(args[++i]);
  else if (args[i] === '--csv') csv = true;
  else if (args[i] === '--min-score') minScore = Number(args[++i]);
  else if (args[i] === '--help' || args[i] === '-h') {
    console.log('usage: node scripts/verify.js [--set N] [--csv] [file ...]  (stdin if no file)');
    process.exit(0);
  } else files.push(args[i]);
}
if (!(minScore >= 0 && minScore <= 1)) {
  console.error('--min-score must be between 0 and 1 (fraction of questions right)');
  process.exit(2);
}
if (onlySet !== null && !SETS.some((s) => s.set === onlySet)) {
  console.error(`No such set: ${onlySet}. Sets: ${SETS.map((s) => s.set).join(', ')}`);
  process.exit(2);
}

// [{ student, text, attachments }] — student is null for plain text.
const inputs = files.length
  ? files.flatMap((f) => readSubmissions(f))
  : [{ student: null, text: readFileSync(0, 'utf8'), attachments: [] }];
const students = [...new Set(inputs.map((i) => i.student).filter(Boolean))];

// Students also paste the finish screen instead of the log: "PAL 9000 · WEEK 07
// · COMPLETE · Nov 3, 2026, 7:12 PM" and, on the next line, "8/10 · CODE ·
// Name". Read each as that week's record. The score is the pair right before
// the code; a date may have slashes in it too.
const STAMP_RE = /PAL 9000\s*·\s*WEEK\s*(\d{1,2})\s*·\s*COMPLETE\s*·[\s\S]{0,60}?(\d{1,2}\s*\/\s*\d{1,2})\s*·\s*([0-9A-Z]{6}-[0-9A-Z]{6}|UNSIGNED)\b(?:\s*·\s*([^\n]+))?/gu;
function readStamps(text) {
  let name = null;
  const out = text.replace(STAMP_RE, (_, week, score, code, who) => {
    name ??= who?.replace(/\s*PAL 9000 ·.*$/u, '').trim() || null;
    return `\nW${week} ✓ · ${score} · ${code}\n`;
  });
  return name && !/^\s*NAME\s*·/mu.test(out) ? `NAME · ${name}\n${out}` : out;
}

// Some boxes and phones paste the whole log as one line. Put each part back on
// a line of its own.
const unfold = (text) => text.replace(/[ \t\u00a0]*(?=\bW\d{1,2}\b\s|\bSET \d+ ·|\bNAME ·)/gu, '\n');

// Every completion code starts with its minute, and those start with 0.
const CODE_SHAPE_RE = /\b0[0-9A-Z]{5}-[0-9A-Z]{6}\b/g;

// Split on the log header. In pasted text anything before the first header
// is ignored; in a named submission it is kept, because students paste the
// record lines without the header (or with it at the bottom).
const chunks = inputs.flatMap((inp) => {
  const parts = unfold(readStamps(inp.text)).split(LOG_HEADER);
  return (inp.student ? parts : parts.slice(1)).map((chunk) => ({ chunk, student: inp.student }));
});
if (chunks.length === 0) {
  console.error(`No logs found — expected at least one "${LOG_HEADER}" header.`);
  process.exit(2);
}

const activeSets = onlySet === null ? SETS : SETS.filter((s) => s.set === onlySet);
const wanted = new Set(activeSets.flatMap((s) => s.weeks));
const setOfWeek = (w) => SETS.find((s) => s.weeks.includes(w))?.set ?? null;
const checkpointFor = (w) => SETS.find((s) => s.weeks.includes(w))?.checkpointDate ?? null;
const label = (w) => `W${String(w).padStart(2, '0')}`;

const logs = chunks.map(({ chunk, student }) => ({ student, codes: new Set(chunk.match(CODE_SHAPE_RE)).size, ...parseLog(chunk) }))
  .filter((l) => !l.student || l.name || l.records.length || l.unparsed.length || l.codes) // a submission's empty pieces
  .map((l, i) => ({ ...l, n: i + 1 }));
for (const log of logs) {
  // A paste that lost the line break after the name: "NAME · Jo LeeSET 1 · WEEKS 1–5 · …".
  log.name = log.name.replace(/\s*SET \d+ · WEEKS .*$/u, '');
}
// Typed-out logs (no student attached) join the student their NAME matches.
for (const log of logs) {
  if (log.student || !log.name) continue;
  const hits = students.filter((st) => sameStudent(log.name, st));
  if (hits.length === 1) [log.student] = hits;
}
const headerNames = new Set(logs.map((l) => normalizeName(l.name)).filter(Boolean));

// ---------- pass 1: verify each log ----------
const seenCodes = new Map(); // code → first log number
const sharedFrom = new Set(); // log numbers whose codes reappeared later
for (const log of logs) {
  log.flags = [];
  log.valid = new Map(); // week → code
  log.other = new Map(); // week → name it verifies under
  if (!log.name && log.student) {
    // Codes are bound to the name, so a log that verifies under the submitting
    // student's own name is theirs.
    log.name = log.student;
    log.flags.push('no NAME line: checked under the submitting student\'s name');
  } else if (!log.name) log.flags.push('no name');
  else if (log.student && !sameStudent(log.name, log.student)) log.flags.push(`NAME "${log.name}" is not the submitting student`);
  if (log.names.length > 1) log.flags.push(`${log.names.length} NAME lines in one paste (two logs merged?)`);
  for (const line of log.unparsed) log.flags.push(`unreadable line: "${line.slice(0, 40)}"`);
  // Never let a zero pass quietly: codes that didn't make it into a record mean
  // the text is in a shape this script doesn't know.
  const read = new Set(log.records.map((r) => r.code).filter(Boolean)).size;
  if (log.codes > read) log.flags.push(`${log.codes - read} more code${log.codes - read === 1 ? '' : 's'} in the text than could be read: CHECK BY HAND`);

  for (const rec of log.records) {
    if (!wanted.has(rec.week)) continue;
    const w = label(rec.week);
    if (!rec.code) { log.flags.push(`${w} unsigned`); continue; }
    if (log.valid.has(rec.week) || log.other.has(rec.week)) { log.flags.push(`${w} listed twice`); continue; }

    const under = rec.name ?? log.name;
    const { ok, at } = await verifyCompletion({ week: rec.week, code: rec.code, score: rec.score, total: rec.total, name: under });
    if (!ok) { log.flags.push(`${w} code invalid`); continue; }
    if (rec.total <= 0 || rec.score / rec.total < minScore) {
      log.flags.push(`${w} below ${Math.round(minScore * 100)}% (${rec.score}/${rec.total})`);
      continue;
    }

    const cp = checkpointFor(rec.week);
    if (at > Date.now()) log.flags.push(`${w} dated in the future`);
    else if (cp && at > Date.parse(`${cp}T23:59:59`)) log.flags.push(`${w} completed after checkpoint`);

    if (seenCodes.has(rec.code)) {
      log.flags.push(`${w} code also in log #${seenCodes.get(rec.code)}`);
      sharedFrom.add(seenCodes.get(rec.code));
    } else seenCodes.set(rec.code, log.n);

    if (rec.name !== null && normalizeName(rec.name) !== normalizeName(log.name)) {
      // Verifies, but under someone else's name. Never counted automatically.
      log.other.set(rec.week, rec.name);
      const clash = headerNames.has(normalizeName(rec.name));
      log.flags.push(`${w} signed as "${rec.name}"${clash ? ' — ANOTHER SUBMITTED LOG HAS THAT NAME' : ''}`);
      continue;
    }
    log.valid.set(rec.week, rec.code);
  }
}
for (const log of logs) if (sharedFrom.has(log.n)) log.flags.push('code shared with a later log');

// ---------- pass 2: merge logs by submitting student, else by name ----------
const byName = new Map();
for (const log of logs) {
  const key = log.student ? `student:${log.student}` : (normalizeName(log.name) || `#${log.n}`);
  if (!byName.has(key)) byName.set(key, { student: log.student ?? '', name: log.name || '(no name)', logs: [], valid: new Map(), other: new Map(), flags: [] });
  const row = byName.get(key);
  if (row.name === '(no name)' && log.name) row.name = log.name;
  row.logs.push(log.n);
  for (const [w, c] of log.valid) row.valid.set(w, c);
  for (const [w, nm] of log.other) if (!row.valid.has(w)) row.other.set(w, nm);
  row.flags.push(...log.flags);
}
const rows = [...byName.values()].map((r) => {
  const bySet = {};
  for (const w of r.valid.keys()) bySet[setOfWeek(w)] = (bySet[setOfWeek(w)] ?? 0) + 1;
  if (r.logs.length > 1) r.flags.unshift(`${r.logs.length} logs merged (#${r.logs.join(', #')})`);
  return {
    student: r.student,
    name: r.name,
    logs: r.logs,
    bySet,
    weeks: [...r.valid.keys()].sort((a, b) => a - b),
    other: [...r.other.keys()].sort((a, b) => a - b),
    flags: r.flags,
  };
});

// Students who submitted something with no log in it: listed, never dropped.
for (const st of students) {
  if (rows.some((r) => r.student === st)) continue;
  const files_ = inputs.filter((i) => i.student === st).flatMap((i) => i.attachments);
  rows.push({ student: st, name: '—', logs: [], bySet: {}, weeks: [], other: [],
    flags: [files_.length ? `attachment only (${files_.join(', ')})` : 'no log in the submission'] });
}
rows.sort((a, b) => (a.student && b.student ? a.student.localeCompare(b.student) : 0));

// ---------- output ----------
const withStudents = students.length > 0;
const setCols = activeSets.map((s) => s.set);
if (csv) {
  const q = (v) => `"${String(v).replaceAll('"', '""')}"`;
  console.log([...(withStudents ? ['student'] : []), 'logs', 'name', ...setCols.map((s) => `set${s}`), 'weeks', 'other', 'flags'].join(','));
  for (const r of rows) {
    console.log([...(withStudents ? [q(r.student)] : []), q(r.logs.join(' ')), q(r.name), ...setCols.map((s) => r.bySet[s] ?? 0),
      q(r.weeks.join(' ')), q(r.other.join(' ')), q(r.flags.join('; '))].join(','));
  }
} else {
  const w = Math.max(4, ...rows.map((r) => r.name.length));
  const sw = Math.max(7, ...rows.map((r) => r.student.length));
  const lead = (v) => (withStudents ? [v.padEnd(sw)] : []);
  console.log([...lead('STUDENT'), 'LOGS'.padEnd(6), 'NAME'.padEnd(w), ...setCols.map((s) => `SET${s}`), 'WEEKS'.padEnd(20), 'OTHER'.padEnd(8), 'FLAGS'].join('  '));
  for (const r of rows) {
    console.log([
      ...lead(r.student || '—'),
      r.logs.map((n) => `#${n}`).join(',').padEnd(6), r.name.padEnd(w),
      ...setCols.map((s) => String(r.bySet[s] ?? 0).padStart(4)),
      r.weeks.map(label).join(' ').padEnd(20),
      (r.other.length ? r.other.map(label).join(' ') : '—').padEnd(8),
      r.flags.join('; ') || '—',
    ].join('  '));
  }
  console.log(`\n${logs.length} log${logs.length === 1 ? '' : 's'} checked, ${rows.length} student${rows.length === 1 ? '' : 's'}.`);
  if (withStudents) console.log(`${students.length} submitted.`);
}
