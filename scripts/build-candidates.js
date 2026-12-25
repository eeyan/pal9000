// Turns a batch of questions written in a Claude Code session into
// content/questions/week-NN.candidates.yaml, the same file that
// scripts/generate.js makes, so everything after it works the same way.
//
// Usage:  node scripts/build-candidates.js <week-number> <questions.json> --model <id> [--force]
// Input:  a JSON array of
//           { type, stem, correct: { text, feedback }, distractors: [{ text, feedback } ×3],
//             answerPos?: 0-3, selfExplainPrompt?, sourceDoc, sourceLoc, sourceLabel, dated? }
//         or of questions in the shape the API returns (SCHEMA in scripts/generate.js).
// Output: every question with status: candidate, or "rejected: malformed" if a
//         part of it is missing. The summary says what to fix before the review.
//
// The prompt version is read from scripts/generate.js. The model is the one that
// wrote the batch: docs/EVAL-LOG.md compares both.

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as yaml from 'js-yaml';
import { fromStructured, buildCandidatesDoc, describeBatch } from '../src/lib/candidates.js';

function die(msg) {
  console.error(msg);
  process.exit(1);
}

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--model');
const week = Number(positional[0]);
const input = positional[1];
const model = value('--model');
if (!Number.isInteger(week) || week < 1 || !input || !model) {
  die('Usage: node scripts/build-candidates.js <week-number> <questions.json> --model <id> [--force]');
}

const ww = String(week).padStart(2, '0');
const sourceDir = join('content/sources', `week-${ww}`);
const outPath = join('content/questions', `week-${ww}.candidates.yaml`);
if (existsSync(outPath) && !flag('--force')) {
  die(`${outPath} already exists — it may hold in-progress curation. Re-run with --force to overwrite.`);
}
if (!existsSync(sourceDir)) die(`No source material at ${sourceDir}/ — sourceDoc values must be files there.`);

const sourceNames = readdirSync(sourceDir).filter((f) => /\.(md|txt|pdf|vtt|srt)$/i.test(f)).sort();
const promptVersion = /PROMPT_VERSION = '([^']+)'/.exec(readFileSync('scripts/generate.js', 'utf8'))?.[1] ?? 'unknown';

let items;
try {
  items = JSON.parse(readFileSync(input, 'utf8'));
} catch (err) {
  die(`Could not parse ${input}: ${err.message}`);
}
if (!Array.isArray(items) || items.length === 0) die('Input must be a non-empty JSON array of questions.');

const doc = buildCandidatesDoc({ week, questions: items.map(fromStructured), promptVersion, model, sourceNames });
writeFileSync(outPath, yaml.dump(doc, { lineWidth: 100 }));
console.log(describeBatch(doc, outPath));
