// Shared by the scripts that make a week's questions: the one shape a candidate
// has whichever way it was written, the checks on that shape, and what is said
// about a batch. Problems with the wording are found by bank-lint.js.
//
// Pure functions, no I/O, no DOM.

import { lintQuestion, lintWeek } from './bank-lint.js';

export const KEYS = ['A', 'B', 'C', 'D'];

// What the review page offers and curate.js accepts.
export const REJECT_REASONS = ['hallucination', 'leakage', 'trivia', 'ambiguous', 'duplicate'];

// How a question is written in a Claude Code session: the right answer and three
// wrong ones, each with its feedback, so nobody keeps letters straight by hand.
//   { type, stem, correct: { text, feedback }, distractors: [{ text, feedback } ×3],
//     answerPos?: 0-3, selfExplainPrompt?, sourceDoc, sourceLoc, sourceLabel, dated? }
// → the shape scripts/generate.js gets back from the API. Items already in that
// shape (options + answer present) pass through untouched.
export function fromStructured(item) {
  if (item.options && item.answer) return item;
  const pos = Number.isInteger(item.answerPos) ? item.answerPos : 0;
  const all = [...(item.distractors ?? [])];
  all.splice(pos, 0, item.correct);
  const options = all.map((o, i) => ({ key: KEYS[i], text: o.text }));
  const answer = KEYS[pos];
  const distractorFeedback = all
    .map((o, i) => ({ key: KEYS[i], text: o.feedback }))
    .filter((d) => d.key !== answer);
  return {
    type: item.type,
    stem: item.stem,
    options,
    answer,
    feedbackCorrect: item.correct?.feedback,
    distractorFeedback,
    selfExplainPrompt: item.selfExplainPrompt ?? null,
    sourceDoc: item.sourceDoc,
    sourceLoc: item.sourceLoc,
    sourceLabel: item.sourceLabel,
    dated: item.dated ?? null,
  };
}

// Hard requirements (schema shape). A failure pre-marks the candidate
// "rejected: malformed" so it is counted but never curated in.
export function validateCandidate(q, sourceNames) {
  const keys = (q.options ?? []).map((o) => o.key);
  if (keys.length !== 4 || new Set(keys).size !== 4) return 'options must be exactly A-D';
  if (!keys.includes(q.answer)) return 'answer key not among options';
  const fbKeys = new Set((q.distractorFeedback ?? []).map((d) => d.key));
  for (const k of keys) {
    if (k !== q.answer && !fbKeys.has(k)) return `missing distractor feedback for ${k}`;
  }
  if (!q.feedbackCorrect || q.feedbackCorrect.length < 20) return 'feedbackCorrect too short';
  if (!q.stem || q.stem.length < 20) return 'stem too short';
  if (!sourceNames.includes(q.sourceDoc)) return `sourceDoc "${q.sourceDoc}" not a provided source`;
  if (q.type === 'scenario-mcq' && !q.selfExplainPrompt) return 'scenario-mcq missing selfExplainPrompt';
  return null;
}

// The readings use curly quotes and hard spaces, the bank does not, so that a
// title is spelled the same way in every question.
const plain = (s) => s?.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\u00a0\u202f]/g, ' ');

// Schema shape → the YAML record stored in week-NN.candidates.yaml.
export function toCandidateRecord(q, { id, week, promptVersion, problem }) {
  return {
    id,
    week,
    type: q.type,
    status: problem ? 'rejected: malformed' : 'candidate',
    ...(problem ? { rejectNote: problem } : {}),
    ...(q.dated ? { dated: q.dated } : {}),
    promptVersion,
    stem: plain(q.stem),
    options: q.options?.map((o) => ({ key: o.key, text: plain(o.text) })),
    answer: q.answer,
    feedback: {
      correct: plain(q.feedbackCorrect),
      ...Object.fromEntries((q.distractorFeedback ?? []).map((d) => [d.key, plain(d.text)])),
    },
    ...(q.selfExplainPrompt ? { selfExplainPrompt: plain(q.selfExplainPrompt) } : {}),
    source: { doc: q.sourceDoc, loc: q.sourceLoc, label: plain(q.sourceLabel) },
  };
}

export function buildCandidatesDoc({ week, questions, promptVersion, model, sourceNames }) {
  const ww = String(week).padStart(2, '0');
  return {
    week,
    title: `Week ${week} — CANDIDATES (curate before build)`,
    promptVersion,
    model,
    generated: questions.length,
    questions: questions.map((q, i) => toCandidateRecord(q, {
      id: `w${ww}-c${String(i + 1).padStart(2, '0')}`, week, promptVersion, problem: validateCandidate(q, sourceNames),
    })),
  };
}

// The first time through a week the site shows the answers in the order they
// have here, so no letter may be right much more often than another. Moves as
// few right answers as that takes, starting where one letter follows itself.
// Numbers stay where they are, in order of size.
//
// `others` are the questions the week already has. They count too, but stay as
// they are, because the class statistics keep which letter was picked.
export function spreadLetters(questions, others = []) {
  const out = structuredClone(questions);
  const count = (key) => [...others, ...out].filter((q) => q.answer === key).length;
  for (;;) {
    const byCount = [...KEYS].sort((a, b) => count(a) - count(b));
    const rare = byCount[0];
    const common = byCount[3];
    if (count(common) - count(rare) <= 2) return out;
    const movable = out.filter((q) => q.answer === common && !q.options.every((o) => /\d/.test(o.text)));
    if (!movable.length) return out;
    moveAnswer(movable.find((q) => out[out.indexOf(q) - 1]?.answer === common) ?? movable[0], rare);
  }
}

// Exchanges the right answer with the one under another letter.
function moveAnswer(q, to) {
  const from = q.answer;
  const right = q.options.find((o) => o.key === from);
  const other = q.options.find((o) => o.key === to);
  [right.text, other.text] = [other.text, right.text];
  const feedback = { ...q.feedback, [from]: q.feedback[to] };
  q.answer = to;
  q.feedback = { correct: feedback.correct, ...Object.fromEntries(KEYS.filter((k) => k !== to).map((k) => [k, feedback[k]])) };
}

// A rejected question needs no fixing: nobody will read it.
export const notRejected = (questions) => questions.filter((q) => !q.status.startsWith('rejected'));

// One printable line for each question with errors, or with warnings.
export function lintLines(questions, level) {
  return notRejected(questions)
    .map((q) => [q.id, lintQuestion(q)[level]])
    .filter(([, messages]) => messages.length)
    .map(([id, messages]) => `  ${id}: ${messages.join(' · ')}`);
}

export function batchStats(records) {
  const keys = Object.fromEntries(KEYS.map((k) => [k, 0]));
  const types = {};
  const bySource = {};
  let longestCorrect = 0;
  let shortestCorrect = 0;
  for (const q of records) {
    if (q.answer in keys) keys[q.answer] += 1;
    types[q.type] = (types[q.type] ?? 0) + 1;
    const doc = q.source?.doc ?? '(none)';
    bySource[doc] = (bySource[doc] ?? 0) + 1;
    const lens = (q.options ?? []).map((o) => String(o.text ?? '').trim().length);
    const ai = (q.options ?? []).findIndex((o) => o.key === q.answer);
    if (ai < 0) continue;
    const others = lens.filter((_, i) => i !== ai);
    if (lens[ai] > Math.max(...others)) longestCorrect += 1;
    if (lens[ai] < Math.min(...others)) shortestCorrect += 1;
  }
  return { total: records.length, keys, types, bySource, longestCorrect, shortestCorrect };
}

export function formatStats(s) {
  const keys = KEYS.map((k) => `${k}=${s.keys[k]}`).join(' ');
  const types = Object.entries(s.types).map(([t, n]) => `${t}=${n}`).join(' ');
  return `${s.total} candidates · keys ${keys} · ${types} · correct-is-longest ${s.longestCorrect}/${s.total} · correct-is-shortest ${s.shortestCorrect}/${s.total}`;
}

// What both generating scripts print once the candidates file is written. What
// has to be done comes last, where it stays on the screen.
export function describeBatch(doc, path) {
  const { questions } = doc;
  const stats = batchStats(questions);
  const warnings = [...lintWeek(notRejected(questions)).warnings.map((w) => `  all together: ${w}`), ...lintLines(questions, 'warnings')];
  const errors = lintLines(questions, 'errors');
  const lines = [
    `Wrote ${questions.length} candidates to ${path}`,
    `${doc.promptVersion} · ${doc.model} · ${formatStats(stats)}`,
    ...Object.entries(stats.bySource).map(([name, n]) => `  ${String(n).padStart(2)}  ${name}`),
    ...questions.filter((q) => q.rejectNote).map((q) => `Rejected as malformed: ${q.id} (${q.rejectNote})`),
  ];
  if (warnings.length) lines.push('Worth a second look:', ...warnings);
  if (errors.length) lines.push(`Fix these in ${path} before the review:`, ...errors);
  lines.push(`Next: node scripts/review.js ${doc.week}`);
  return lines.join('\n');
}
