// Moves the questions that the curator kept into the week's file, which is what
// the site is built from.
//
// Usage:  node scripts/promote.js <week-number> [options]
//   --ids w01-c02,w01-c30,…   only these, in this order (default: every accepted/edited)
//   --add                     put them after the questions the week already has
//   --force                   replace the questions the week already has
//   --title "…"               week title, in sentence case (needed for a new week)
//   --publish                 write published: true (default: false)
//                             with --add, the title and the published line stay as they are
// Reads:  content/questions/week-NN.candidates.yaml
// Writes: content/questions/week-NN.yaml with ids wNN-q01…, without the curator's
//         notes, and with the right answers spread over the letters (each answer
//         keeps its feedback); stamps every promoted candidate with promotedAs:
//         wNN-qNN, so the candidates file records what shipped.
// Stops when the lint finds an error: an edit made after the review may have one.
// Then:   npx vitest run tests/unit/bank.test.js
//         node scripts/eval-log.js <week>

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as yaml from 'js-yaml';
import { lintLines, notRejected, spreadLetters } from '../src/lib/candidates.js';

function die(msg) {
  console.error(msg);
  process.exit(1);
}

const args = process.argv.slice(2);
const week = Number(args[0]);
if (!Number.isInteger(week) || week < 1) die('Usage: node scripts/promote.js <week-number> [--ids a,b,c] [--add | --force] [--title "…"] [--publish]');

const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const ww = String(week).padStart(2, '0');
const candidatesPath = join('content/questions', `week-${ww}.candidates.yaml`);
const weekPath = join('content/questions', `week-${ww}.yaml`);
if (!existsSync(candidatesPath)) die(`${candidatesPath} not found.`);

const cand = yaml.load(readFileSync(candidatesPath, 'utf8'));
const stillOpen = (cand.questions ?? []).filter((q) => q.status === 'candidate').map((q) => q.id);
if (stillOpen.length) die(`${stillOpen.length} question(s) still "candidate" (${stillOpen.join(', ')}) — finish curating first.`);

const promotable = (q) => ['accepted', 'edited'].includes(q.status);
let chosen;
const idsArg = value('--ids');
if (idsArg) {
  const byId = new Map((cand.questions ?? []).map((q) => [q.id, q]));
  chosen = idsArg.split(',').map((s) => s.trim()).filter(Boolean).map((id) => {
    const q = byId.get(id);
    if (!q) die(`${id} is not in ${candidatesPath}.`);
    if (!promotable(q)) die(`${id} has status "${q.status}" — only accepted/edited questions can be promoted.`);
    return q;
  });
} else {
  chosen = (cand.questions ?? []).filter(promotable);
}
if (!chosen.length) die('Nothing to promote.');
const errors = lintLines(chosen, 'errors');
if (errors.length) die(`Fix these in ${candidatesPath} first:\n${errors.join('\n')}`);

const oldText = existsSync(weekPath) ? readFileSync(weekPath, 'utf8') : '';
const old = oldText ? yaml.load(oldText) : null;
const add = old && flag('--add');
if (old && !add && !flag('--force')) {
  die(`${weekPath} already has ${old.questions.length} questions. --add puts the new ones after them, --force replaces them.`);
}
const title = (!add && value('--title')) || old?.title;
if (!title) die('No title: pass --title "…" (the week file does not exist yet).');
const published = add ? old.published : flag('--publish');

const kept = add ? old.questions : [];
const twice = chosen.filter((q) => kept.some((k) => k.id === q.promotedAs)).map((q) => `${q.id} (${q.promotedAs})`);
if (twice.length) die(`Already in ${weekPath}: ${twice.join(', ')}. Name the others with --ids.`);

// What a student did is kept under the question's id, so a new question never
// gets the id of an old one, retired or not.
const lastNumber = Math.max(0, ...kept.map((q) => Number(q.id.split('-q')[1])));
const questions = spreadLetters(chosen, notRejected(kept)).map((q, i) => {
  const { note, rejectNote, promotedAs, ...rest } = q;
  return { ...rest, id: `w${ww}-q${String(lastNumber + i + 1).padStart(2, '0')}` };
});

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD
const accepted = (cand.questions ?? []).filter(promotable).length;
const provenance = `promptVersion ${cand.promptVersion ?? '?'} · model ${cand.model ?? '?'} · promoted ${today} (${questions.length} of ${accepted} accepted candidates)`;
const header = add
  ? oldText.slice(0, oldText.indexOf('questions:')).replace(/^published:/m, `# Added: ${provenance}\n$&`)
  : [
    `week: ${week}`,
    `# Provenance: ${provenance}`,
    `published: ${published}`,
    `title: ${JSON.stringify(title)}`,
    '',
  ].join('\n');
writeFileSync(weekPath, header + yaml.dump({ questions: [...kept, ...questions] }, { lineWidth: 100 }));

// Record what shipped back on the candidates so the file is a complete log.
const shipped = new Map(chosen.map((q, i) => [q.id, questions[i].id]));
for (const q of cand.questions ?? []) {
  if (shipped.has(q.id)) q.promotedAs = shipped.get(q.id);
  else if (!add) delete q.promotedAs;
}
writeFileSync(candidatesPath, yaml.dump(cand, { lineWidth: 100 }));

console.log(`Wrote ${weekPath}: ${questions.length} ${add ? 'more ' : ''}questions (${questions[0].id}…${questions[questions.length - 1].id}), published: ${published}, title "${title}".`);
console.log(`Stamped promotedAs on ${shipped.size} candidates in ${candidatesPath}.`);
console.log(`Next: npx vitest run tests/unit/bank.test.js && node scripts/eval-log.js ${week}`);
