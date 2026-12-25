// Appends an EVAL-LOG row from a curated candidates file, so the eval artifact
// is a byproduct of curation instead of a manual chore.
//
// Usage: node scripts/eval-log.js <week-number>
// Reads: content/questions/week-NN.candidates.yaml (post-curation statuses)
// Writes: a row in docs/EVAL-LOG.md, in the table of the prompt version that wrote
//         the batch. The notes about the batch are yours to add, below the table.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as yaml from 'js-yaml';

const week = Number(process.argv[2]);
if (!Number.isInteger(week) || week < 1) {
  console.error('Usage: node scripts/eval-log.js <week-number>');
  process.exit(1);
}

const ww = String(week).padStart(2, '0');
const candidatesPath = join('content/questions', `week-${ww}.candidates.yaml`);
const logPath = 'docs/EVAL-LOG.md';

if (!existsSync(candidatesPath)) {
  console.error(`${candidatesPath} not found — run the generator and curate it first.`);
  process.exit(1);
}

const doc = yaml.load(readFileSync(candidatesPath, 'utf8'));
const questions = doc.questions ?? [];

const uncurated = questions.filter((q) => q.status === 'candidate').length;
if (uncurated > 0) {
  console.error(`${uncurated} question(s) still have status "candidate" — finish curating before logging.`);
  process.exit(1);
}

const accepted = questions.filter((q) => ['accepted', 'edited'].includes(q.status)).length;
const rejects = {};
for (const q of questions) {
  const m = /^rejected:\s*(.+)$/.exec(q.status ?? '');
  if (m) rejects[m[1]] = (rejects[m[1]] ?? 0) + 1;
}
const rejected = Object.values(rejects).reduce((a, b) => a + b, 0);
const generated = questions.length;
const rate = Math.round((accepted / generated) * 100);
const reasons = Object.entries(rejects).map(([r, n]) => `${r} ×${n}`).join(', ') || '—';
const date = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD
const title = (doc.title ?? '').replace(/^Week \d+ — /, '').replace(/ — CANDIDATES.*$/, '').replace(/CANDIDATES.*$/, '').trim();

const model = doc.model ?? '—';
const row = `| ${date} | ${doc.promptVersion} | ${model} | ${week}${title ? ` — ${title}` : ''} | ${generated} | ${accepted} | ${rejected} | ${rate}% | ${reasons} |`;

const lines = readFileSync(logPath, 'utf8').trimEnd().split('\n');
const heading = `## ${doc.promptVersion}`;
if (!lines.includes(heading)) {
  lines.push(
    '',
    heading,
    '',
    '| Date | promptVersion | Model | Week | Generated | Accepted | Rejected | Accept rate | Reject reasons |',
    '|---|---|---|---|---|---|---|---|---|',
  );
}
// The table's last row: what follows it are notes on earlier batches.
let last = lines.indexOf(heading);
for (let i = last + 1; i < lines.length && !lines[i].startsWith('## '); i += 1) {
  if (lines[i].startsWith('|')) last = i;
}
lines.splice(last + 1, 0, row);

writeFileSync(logPath, `${lines.join('\n')}\n`);
console.log(`Logged: ${row}`);
