// What a program can see is wrong with a question, so that nobody has to find it
// by reading. It runs on every new batch before the instructor sees it, and the
// tests run it on the whole bank.
//
// An error is certain: the test fails, and a batch that has one is fixed before
// anyone reviews it. A warning deserves a second look and is often fine.
//
// Pure functions. Questions come in as they are written in the YAML files.

import { splitStem } from '../assets/js/sitting.js';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const wordsOf = (s) => s.split(/\s+/).filter(Boolean);

// The page mixes the answers and letters them again.
const POSITION = /\b([Aa]ll|[Nn]one|[Bb]oth|[Ee]ither|[Nn]either) of the above\b|\b([Bb]oth|[Oo]ptions?|[Aa]nswers?|[Cc]hoices?) [A-D]\b|\b[A-D] (and|or) [A-D]\b|\b[Tt]he (first|second|third|fourth|last) (option|answer|choice)\b/;

// These stop making sense when the class or the term is over.
const WEEK_NUMBER = /\bWeek \d+\b/;
const SLIDE_NUMBER = /\bslides? \d/i;
const CLASSROOM = /\bthe (instructor|professor)\b|\b(in|the|this|last|our) class\b(?! (slides?|case|of)\b)|\bclass (discussion|debate|session|exercise)\b|\ba student (asked|said|made|raised|suggested|pointed|noted|argued)\b/i;
const MOVING_DATE = /\b(this|last|next) (week|month|semester)\b|\b(last|next) term\b|\brecently\b/i;

const MARKUP = /\*\*|__|`|\]\(|<\/?[a-z][^>]*>|&(amp|lt|gt|quot|nbsp|#\d+);|[ \t]{2,}|^(#+|[-*]) /i;
const ODD_CHARACTER = /[\u0000-\u0008\u000b-\u001f\u007f-\u00a0\u00ad\u200b-\u200f\u2018-\u201f\u2028-\u202f\u2060\ufeff\ufffd]/;
const FILE_NAME = /\.(pdf|md|txt|vtt|srt|docx?|pptx?)\b|_/i;

const MIN_FEEDBACK = 40;
const HEDGE = /\b(likely|probably|may|might|perhaps|often|usually|sometimes|tends?|partly)\b/;
const SILENCE = /\bnothing in\b|\b(does not|doesn't|did not|didn't|never) (say|mention|discuss|report|describe|suggest|state|list|name|offer|give|address)s?\b/i;

// Read as plain words by these students. Any other word in capitals has to be
// spelled out once, as in "enterprise resource planning (ERP)".
const PLAIN_ACRONYMS = new Set([
  'IT', 'CEO', 'CIO', 'CFO', 'COO', 'CMO', 'CTO', 'PC', 'PCS', 'AI', 'US', 'USA', 'MBA', 'HR',
  'IPO', 'VP', 'GPT', 'API', 'URL', 'HBR', 'HBS', 'CNBC', 'NYU', 'CUNY', 'MIT', 'ASAP',
  'IVK', // the company in The Adventures of an IT Leader: a name
]);
const ALL_CAPS = /\b[A-Z][A-Z0-9]{1,5}s?\b/g;

// Words in a file name that don't say which source it is.
const DOC_STOPWORDS = new Set([
  'news', 'chapter', 'parts', 'part', 'excerpt', 'report', 'introduces', 'release', 'and', 'the',
  'with', 'from', 'personal', 'agent', 'problem', 'prize', 'millennium', 'world', 'software',
  'eating', 'strategy', 'internet', 'matter', 'doesn', 'leader', 'adventures', 'cis',
]);

function namesItsSource(stem, doc) {
  if (/\bChapter \d/.test(stem)) return true;
  if (/["'][^"']{8,}["']/.test(stem)) return true; // a quoted title
  const words = String(doc ?? '')
    .replace(/\.[a-z0-9]+$/i, '')
    .split(/[^A-Za-z]+/)
    .filter((w) => w.length >= 4 && !DOC_STOPWORDS.has(w.toLowerCase()));
  return words.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(stem));
}

// The sources are other people's copyright: a quotation this long suggests that
// a passage was copied, not put in our own words. Every second piece between
// quote marks is a quotation, so the text between two quoted titles never is.
const MAX_QUOTED_WORDS = 15;
const longQuote = (text) => text.split('"').find((piece, i) => i % 2 === 1 && wordsOf(piece).length > MAX_QUOTED_WORDS);

// A word is compared by its first letters, so "aggregators" matches
// "aggregator". Words that half the course uses give nothing away.
const EVERYDAY = new Set([
  'accord', 'advent', 'analys', 'behavi', 'busine', 'change', 'chapte', 'compan', 'compet', 'custom',
  'decisi', 'develo', 'direct', 'employ', 'execut', 'explai', 'inform', 'intell', 'invest', 'manage',
  'market', 'operat', 'organi', 'platfo', 'proces', 'produc', 'projec', 'report', 'securi', 'servic',
  'softwa', 'strate', 'system', 'techni', 'techno', 'vendor',
]);
const telling = (text) => (text.toLowerCase().match(/[a-z]{7,}/g) ?? []).filter((w) => !EVERYDAY.has(w.slice(0, 6)));

// → { errors: [message], warnings: [message] }
export function lintQuestion(q) {
  const errors = [];
  const warnings = [];
  const stem = oneLine(q.stem);
  const options = (q.options ?? []).map((o) => ({ key: o.key, text: oneLine(o.text) }));
  const right = options.find((o) => o.key === q.answer)?.text ?? '';
  const wrong = options.filter((o) => o.key !== q.answer).map((o) => o.text);

  // Everything a student reads, with a name for the place it is in.
  const texts = [
    ['question', q.stem],
    ...options.map((o, i) => [`answer ${o.key}`, q.options[i].text]),
    ...Object.entries(q.feedback ?? {}).map(([key, text]) => [`feedback for ${key === 'correct' ? 'the right answer' : key}`, text]),
    ['reflection question', q.selfExplainPrompt],
  ].map(([where, text]) => [where, String(text ?? '').trim()]);
  const forbid = (pattern, problem) => {
    for (const [where, text] of texts) {
      const hit = pattern.exec(text);
      if (hit) errors.push(`${where} ${problem}: "${hit[0]}"`);
    }
  };
  forbid(POSITION, 'refers to an answer by its place or letter');
  forbid(WEEK_NUMBER, 'refers to a week by its number');
  forbid(SLIDE_NUMBER, 'refers to a slide by its number');
  forbid(CLASSROOM, 'refers to what happened in class');
  forbid(MOVING_DATE, 'uses a date that moves');
  forbid(MARKUP, 'has formatting that the page would show as it is');
  forbid(ODD_CHARACTER, 'has a character that needs replacing, such as a curly quote');
  for (const [where, text] of texts) {
    const quote = longQuote(text);
    if (quote) errors.push(`${where} quotes more than ${MAX_QUOTED_WORDS} words: "${quote.slice(0, 60)}…"`);
  }

  // The page sets the question itself, the last sentence, apart from the story.
  const { ask } = splitStem(stem);
  if (!stem.endsWith('?')) errors.push('question does not end with a question mark');
  else if (/[.!?]['")]*\s+['"]?[A-Z]/.test(ask) || /^[a-z]/.test(ask)) errors.push(`the page cannot tell the question from the story before it: "${ask.slice(0, 60)}…"`);
  if (wordsOf(ask).length > 30) warnings.push(`the question itself has ${wordsOf(ask).length} words`);
  if (wordsOf(stem).length > 80) warnings.push(`the story and the question have ${wordsOf(stem).length} words together`);
  if (/which reasoning|which of the following is (true|correct)|which statement is (true|correct)/i.test(stem)) warnings.push('asks which statement is true, not for a decision or a diagnosis');
  if (!namesItsSource(stem, q.source?.doc)) warnings.push('does not name its source (chapter, article, book or news event)');

  if (oneLine(q.feedback?.correct).length < MIN_FEEDBACK) errors.push('feedback for the right answer is missing or too short to explain anything');
  for (const { key } of options.filter((o) => o.key !== q.answer)) {
    const text = oneLine(q.feedback?.[key]);
    if (text.length < MIN_FEEDBACK) errors.push(`feedback for ${key} is missing or too short to explain anything`);
    else if (text.split(/(?<=[.!?;])\s+/).every((s) => SILENCE.test(s))) warnings.push(`feedback for ${key} only says that the source does not say so`);
  }

  const label = oneLine(q.source?.label);
  if (!label) errors.push('source has no name for students (source.label)');
  else if (FILE_NAME.test(label)) errors.push(`source.label looks like a file name: "${label}"`);

  const plain = options.map((o) => o.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  if (new Set(plain).size < plain.length) errors.push('two answers differ only in punctuation or capitals');

  if (right && wrong.length) {
    const lengths = options.map((o) => o.text.length);
    const longestWrong = Math.max(...wrong.map((t) => t.length));
    // In a set of short terms the lengths are given, so only phrases can fail.
    if (right.length > longestWrong * 1.25 && right.length > 40) errors.push(`the right answer is clearly the longest (${lengths.join('/')})`);
    else if (right.length > longestWrong * 1.1) warnings.push(`the right answer is the longest (${lengths.join('/')})`);
    if (Math.max(...lengths) > Math.min(...lengths) * 1.35 && Math.min(...lengths) > 20) warnings.push(`the answers are uneven in length (${lengths.join('/')})`);

    const onlyRight = (pattern) => pattern.test(right) && !wrong.some((t) => pattern.test(t));
    if (onlyRight(HEDGE)) warnings.push('only the right answer is cautious (likely, may, often)');
    if (onlyRight(/\b(because|since)\b/i)) warnings.push('only the right answer gives a reason (because, since)');

    const starts = (text) => new Set(telling(text).map((w) => w.slice(0, 6)));
    const inStem = starts(stem);
    const inWrong = starts(wrong.join(' '));
    const shared = new Set(telling(right).filter((w) => inStem.has(w.slice(0, 6)) && !inWrong.has(w.slice(0, 6))));
    if (shared.size) warnings.push(`only the right answer repeats a word of the question: ${[...shared].join(', ')}`);

    const denial = options.find((o) => /^(none|nothing|never)\b/i.test(o.text));
    if (denial) warnings.push(`an answer that denies the question is easy to rule out: "${denial.text}"`);
    if (options.filter((o) => /^(yes|no)\b/i.test(o.text)).length >= 3) warnings.push('the answers are yes or no with a reason, which students found ambiguous');
    if (options.every((o) => /^[A-Z][A-Z0-9]{1,5}$/.test(o.text))) warnings.push('the answers are bare acronyms');
  }

  const visible = [stem, ...options.map((o) => o.text)].join(' ');
  const acronyms = new Set([...visible.matchAll(ALL_CAPS)].map(([word]) => word.replace(/s$/, '')));
  for (const acronym of acronyms) {
    if (PLAIN_ACRONYMS.has(acronym) || new RegExp(`\\(${acronym}s?\\)`).test(visible)) continue;
    warnings.push(`${acronym} is never spelled out in the question or its answers`);
  }
  return { errors, warnings };
}

// What only shows in several questions together, as habits a student can use to
// guess: a letter that is nearly always right (the first time through a week
// everyone sees the answers in the order they have in the file), or a right
// answer that can be told by its length.
export function lintWeek(questions) {
  const errors = [];
  const warnings = [];
  const n = questions.length;
  if (n < 8) return { errors, warnings };
  for (const key of ['A', 'B', 'C', 'D']) {
    const right = questions.filter((q) => q.answer === key).length;
    if (right > n / 2) errors.push(`${key} is the right answer to ${right} of ${n} questions`);
  }
  const extremes = questions.map((q) => {
    const length = (o) => oneLine(o.text).length;
    const right = length(q.options.find((o) => o.key === q.answer));
    const wrong = q.options.filter((o) => o.key !== q.answer).map(length);
    if (right > Math.max(...wrong)) return 'longest';
    return right < Math.min(...wrong) ? 'shortest' : '';
  });
  for (const extreme of ['longest', 'shortest']) {
    const hits = extremes.filter((x) => x === extreme).length;
    if (hits > n / 3) warnings.push(`the right answer is the ${extreme} one in ${hits} of ${n} questions, where chance gives a quarter`);
  }
  return { errors, warnings };
}
