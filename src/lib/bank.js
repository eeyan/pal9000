import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';

const QUESTIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../content/questions');
const LIVE_STATUSES = new Set(['accepted', 'edited']);

// Which files are part of the bank. The lint reads the same ones, so nothing
// can ship without having been checked.
export const WEEK_FILE_RE = /^week-(\d+)\.yaml$/;

// → { weeks: [{ week, title, draft, questions }], totalQuestions }
//
// A week that isn't `published: true` stays out of the site: it can be prepared
// ahead and opened when the instructor has approved it. `drafts` lets those
// weeks in, for a preview. A question with a `check:` note is waiting for a fact
// to be looked up and never ships.
export function loadBank(dir = QUESTIONS_DIR, { drafts = false } = {}) {
  let files = [];
  try {
    files = readdirSync(dir).filter((f) => WEEK_FILE_RE.test(f)).sort();
  } catch {
    return { weeks: [], totalQuestions: 0 };
  }

  const seen = new Set();
  const weeks = files.map((file) => {
    const doc = yaml.load(readFileSync(join(dir, file), 'utf8'));
    const fromName = Number(WEEK_FILE_RE.exec(file)[1]);
    if (doc.week !== fromName) {
      throw new Error(`${file}: filename says week ${fromName} but document says week ${doc.week}`);
    }
    if (seen.has(doc.week)) {
      throw new Error(`${file}: duplicate week number ${doc.week}`);
    }
    seen.add(doc.week);
    const draft = doc.published === false;
    const questions = draft && !drafts ? [] : (doc.questions ?? []).filter((q) => LIVE_STATUSES.has(q.status) && !q.check);
    return { week: doc.week, title: doc.title, draft, questions };
  }).filter((w) => w.questions.length > 0).sort((a, b) => a.week - b.week);

  return {
    weeks,
    totalQuestions: weeks.reduce((n, w) => n + w.questions.length, 0),
  };
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// What of a question goes to the browser: what a student sees, and nothing about
// how it was made or which file it came from.
export function forStudents(q) {
  return {
    id: q.id,
    week: q.week,
    stem: oneLine(q.stem),
    options: q.options.map((o) => ({ key: o.key, text: oneLine(o.text) })),
    answer: q.answer,
    feedback: Object.fromEntries(Object.entries(q.feedback).map(([k, v]) => [k, oneLine(v)])),
    ...(q.selfExplainPrompt && { reflect: oneLine(q.selfExplainPrompt) }),
    ...(q.source?.label && { source: oneLine(q.source.label) }),
  };
}
