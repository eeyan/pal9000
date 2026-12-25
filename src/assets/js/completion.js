// The completion record: the text a student copies from the Progress page into the
// course site before a test, and how to read such a text back.
//
//   PAL 9000 completion record, CIS 9000, Spring 2027
//   Name: Mei-Ling Vasquez
//   Weeks 1 to 5, for Test 1: 2 of 5 complete
//   Week 1: complete, 9 of 12, Feb 3, 2027, 8:15 AM. Code 0WMBWV-NSZD2G
//   Week 2: complete, 13 of 15, Feb 11, 2027, 9:40 PM. Code 0WMQY0-V5N55N
//   Week 3: not complete, best 7 of 15, 11 needed, Feb 20, 2027, 7:05 AM. Code 0WN3QN-RE7FDS
//   Week 4: not done
//   Week 5: not done
//
// A code is the minute the week was finished, and a checksum over the term, the
// week, that minute, the score and the letters of the student's name. The name is
// only on the student's device, so the codes are worked out there, each time the
// record is shown, for the name as it is then.
//
// What a code shows is that its line and the name still are what the site wrote.
// A better score typed over the real one, or another name on a classmate's record,
// no longer fits.
//
// What it doesn't show is that the student answered the questions, or did it
// alone. All it takes to make a code is in this file, which every browser gets,
// so whoever reads it can make one for any name and score. And a classmate's
// progress, copied to one's own device, gives a record with good codes in one's
// own name; only comparing students can show that, as scripts/verify.js does. So
// codes make slips and easy copying visible. They prove nothing.
//
// Shared by the pages, the tests and the scripts: no DOM, no Node.

import { bestAttempt } from './doc.js';
import { isComplete, markOf } from './status.js';
import { goalFor, setForWeek, TERM, weekRange, WEEKS } from './term.js';

export const NAME_MAX = 60;

// ---------- names ----------

const cleanName = (name) => String(name ?? '').normalize('NFC').replace(/[\s\p{Cc}]+/gu, ' ').trim();

// → null if the name will do, or what is wrong with it:
//   'empty'
//   'letters'  it has none, or has more than a name: a digit, an @ or a colon.
//              Without those no name can look like another part of the record.
//   'long'     over NAME_MAX characters
export function nameProblem(name) {
  const clean = cleanName(name);
  if (!clean) return 'empty';
  if (!lettersOf(clean) || /[\p{Nd}@:]/u.test(clean)) return 'letters';
  return clean.length > NAME_MAX ? 'long' : null;
}

// What a code knows of a name: its letters. Capitals, accents, spaces, hyphens and
// quotes change too easily on the way through other programs.
function lettersOf(name) {
  return tidy(name).normalize('NFKD').replace(/[^\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/gu, '').toUpperCase().toLowerCase();
}

// ---------- codes ----------

// No I, L, O or U, so that a code can be typed from a picture of it.
const DIGITS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const HALF = 6; // digits: 2,000 years in minutes, or 30 bits of checksum

const encode = (n) => Array.from({ length: HALF }, (_, i) => DIGITS[Math.floor(n / 32 ** (HALF - 1 - i)) % 32]).join('');
const decode = (half) => [...half].reduce((n, digit) => n * 32 + DIGITS.indexOf(digit), 0);
const asTyped = (half) => half.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');

// The mixing steps of cyrb53 (by bryc, in the public domain). A cryptographic hash
// would be no harder to imitate, since this file says how. The ones that browsers
// have must be waited for, and copying has to happen within the student's tap.
function checksum(letters, week, minute, score, total) {
  const text = [TERM.id, week, minute, score, total, letters].join('|');
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return b >>> 2;
}

function codeFor(letters, week, { at, score, total }) {
  const minute = Math.floor(at / 60_000);
  return `${encode(minute)}-${encode(checksum(letters, week, minute, score, total))}`;
}

// ---------- writing a record ----------

// "Feb 3, 2027, 8:15 AM", by the student's own clock. Date and time apart, because
// browsers put different things between them; and with plain spaces.
const localTime = (at) => [{ dateStyle: 'medium' }, { timeStyle: 'short' }]
  .map((part) => new Date(at).toLocaleString('en-US', part)).join(', ').replace(/\s/g, ' ');

// The record for one of the SETS (term.js), as things stand in `doc`.
//   text      what to copy; null as long as nameProblem(name) finds something
//   rows      one for each week: { week, state, score, total, needed, at, code, line }
//             state is 'complete', 'below' (finished, too few right) or 'none'
//   complete  how many weeks are complete, of `of`
//   mark      what to keep when it is submitted, to see later that it has changed
export function recordFor(set, doc, name) {
  const usable = nameProblem(name) === null;
  const letters = lettersOf(name);
  const rows = set.weeks.map((week) => {
    const best = bestAttempt(doc, week);
    if (!best) return { week, state: 'none', score: null, total: null, needed: null, at: null, code: null, line: `Week ${week}: not done` };
    const { score, total, at } = best;
    const state = isComplete(best) ? 'complete' : 'below';
    const needed = goalFor(total);
    const code = usable ? codeFor(letters, week, best) : null;
    const result = state === 'complete' ? `complete, ${score} of ${total}` : `not complete, best ${score} of ${total}, ${needed} needed`;
    return { week, state, score, total, needed, at, code, line: `Week ${week}: ${result}, ${localTime(at)}.${code ? ` Code ${code}` : ''}` };
  });
  const complete = rows.filter((r) => r.state === 'complete').length;
  const range = weekRange(set);
  const text = [
    `PAL 9000 completion record, ${TERM.course}, ${TERM.label}`,
    `Name: ${cleanName(name)}`,
    `${range[0].toUpperCase()}${range.slice(1)}, for ${set.test}: ${complete} of ${rows.length} complete`,
    ...rows.map((r) => r.line),
  ].join('\n');
  return { text: usable ? text : null, rows, complete, of: rows.length, mark: markOf(doc, set) };
}

// ---------- reading one back ----------

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', lsquo: '\'', rsquo: '\'', ldquo: '"', rdquo: '"',
  nbsp: ' ', ndash: '-', mdash: '-', shy: '', zwnj: '', zwj: '', lrm: '', rlm: '',
};
const ACCENTS = {
  grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030a', cedil: '\u0327', caron: '\u030c',
};

function character(entity, decimal, hex, name) {
  if (name) return ENTITIES[name] ?? (ACCENTS[name.slice(1)] ? name[0] + ACCENTS[name.slice(1)] : entity);
  const n = decimal ? Number(decimal) : parseInt(hex, 16);
  return n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
}

// Text as it was before mail, web pages and word processors changed it: HTML
// undone (twice, for what was escaped twice), one kind of dash, space and line
// break, and nothing invisible.
function tidy(pasted) {
  let text = String(pasted ?? '');
  for (let i = 0; i < 2; i += 1) text = text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, character);
  return text.normalize('NFKC')
    .replace(/[\p{Cf}\p{Cs}]/gu, '')
    .replace(/<\/?[a-z][^<>]*>/gi, '\n')
    .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .replace(/[^\S\n]|(?!\n)[\p{Cc}<>|*]/gu, ' ');
}

// "Week 3:", "Week 3: not done", or a code, which is known by the word in front of it
// or the dash in it.
const PART = /week\s*(\d{1,2})\s*:(\s*not\s*done)?|(?:code\W*([\da-z]{6})[\s-]*|(?:^|[^\da-z])([\da-z]{6})\s*-\s*)([\da-z]{6})/gi;
// "9 of 12", but not "3 of 5 weeks" or "3 of 5 complete".
const SCORE = /(\d{1,2})\s*of\s*(\d{1,2})(?!\d|\s*(?:weeks?|complete|done))/gi;
const SUMMARY = /weeks?\s*(\d{1,2})(?:\s*to\s*(\d{1,2}))?[^:]{0,60}:\s*(\d{1,2})\s*of\s*(\d{1,2})\s*complete/gi;
const MOST_QUESTIONS = 40; // in a week; no week comes near it
const QUOTED = 140; // characters, when a line is shown to someone

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

// Each name in the text as its first line, and as everything up to the next part
// of the record, in case the name itself was broken into lines.
function namesIn(text) {
  return [...text.matchAll(/name\s*:/gi)].map(({ index, 0: label }) => {
    const from = index + label.length;
    const [value] = text.slice(from, from + 200).split(/name\s*:|weeks?\s*\d|pal\s*9000/i);
    const lines = value.split('\n').map((line) => oneLine(line.replace(/^[^\p{L}]+/u, ''))).filter(Boolean);
    return { index, tries: [lines[0] ?? '', lines.join(' ')] };
  });
}

// The text cut into the lines of the record, going by where a week starts and where
// a code ends, and not by line breaks.
// → [{ week, notDone, words, code, line }]. `words` is the line without its code.
// Without a "Week 3:" in front `week` is null, and so is `code` if there is none.
function linesIn(text) {
  const lines = [];
  let from = 0;
  let week = null;
  const cut = (to, end = to, code = null) => {
    lines.push({ week, notDone: false, words: text.slice(from, to), code, line: text.slice(from, end) });
    [from, week] = [end, null];
  };
  for (const m of text.matchAll(PART)) {
    const end = m.index + m[0].length;
    const [, number, notDone, named, dashed, second] = m;
    if (second) {
      // Two words of six letters are no code. One has a digit in it, if only the zero
      // that it starts with, which may have been typed as an O.
      const code = [named ?? dashed, second];
      if (/\d/.test(code.join('')) || /^o/i.test(named)) cut(m.index, end, code.map(asTyped));
    } else if (WEEKS.includes(Number(number))) {
      cut(m.index);
      if (notDone) {
        lines.push({ week: Number(number), notDone: true });
        from = end;
      } else week = Number(number);
    }
  }
  cut(text.length);
  return lines;
}

// Whose week is this, and with what score? First what the line says; if that
// doesn't fit the code, everything that could. So a damaged line can still be read,
// and a changed one shows what it was. `people` is a list of [letters, name].
function identify([minute, sum], said, people) {
  const fits = (letters, week, score, total) => checksum(letters, week, minute, score, total) === sum;
  if (said.week !== null && said.score !== null) {
    for (const [letters, name] of people) if (fits(letters, said.week, said.score, said.total)) return { ...said, name };
  }
  for (const [letters, name] of people) {
    for (const week of WEEKS) {
      for (let total = 1; total <= MOST_QUESTIONS; total += 1) {
        for (let score = 0; score <= total; score += 1) if (fits(letters, week, score, total)) return { week, score, total, name };
      }
    }
  }
  return null;
}

// Reads a pasted record, whatever happened to it on the way: lost line breaks,
// other dashes, spaces and capitals, HTML, quoting, dates in another format, the
// same record twice, or two students' records in one text.
//
//   name        the name on it, '' if there is none
//   test        the number of the set it is for, or null
//   weeks       what a code confirms: { week, score, total, at, code, name, line,
//               changed }. `name` says whose week it is, `line` is the text, and
//               `changed` that it says something else than the code
//   none        the weeks it lists as not done
//   unreadable  what looks like part of a record but has no code to confirm it:
//               { week, score, total, line, why }, with null for what isn't known.
//               why: 'no code', 'wrong code', or 'lines missing', when the record
//               says that more weeks are complete than it lists
//
// Codes are tried with the names in the text and then with those in `alsoTry`.
export function readRecord(pasted, alsoTry = []) {
  const text = tidy(pasted);
  const names = namesIn(text);
  const written = names.flatMap((n) => n.tries);
  const people = new Map();
  for (const name of [...written, ...alsoTry]) {
    const letters = lettersOf(name);
    if (letters && !people.has(letters)) people.set(letters, name);
  }

  const weeks = [];
  const none = new Set();
  const unreadable = [];
  const fail = (why, line, { week = null, score = null, total = null } = {}) => {
    if (!unreadable.some((u) => u.why === why && u.line === line)) unreadable.push({ week, score, total, line, why });
  };

  for (const { week, notDone, words, code, line } of linesIn(text)) {
    if (notDone) { none.add(week); continue; }
    // Of several scores the first follows the "Week 3:" and the last belongs to the
    // code. That leaves scores that have lost their code.
    const scores = [...words.matchAll(SCORE)].map((m, i) => ({
      week: i ? null : week, score: Number(m[1]), total: Number(m[2]), line: words.slice(i || week === null ? m.index : 0),
    }));
    if (!code && !scores.length && week !== null) scores.push({ week, line });
    const said = (code && scores.pop()) || { week, score: null, total: null };
    for (const lost of scores) fail('no code', oneLine(lost.line).slice(0, QUOTED), lost);
    if (!code) continue;

    const found = identify(code.map(decode), said, [...people]);
    const agrees = found && ['week', 'score', 'total'].every((key) => said[key] === null || said[key] === found[key]);
    const known = weeks.some((w) => w.code === code.join('-'));
    const shown = oneLine(line).slice(-QUOTED);
    if (!found || (known && !agrees)) fail('wrong code', shown, said);
    else if (!known) {
      const { score, total, name } = found;
      weeks.push({ week: found.week, score, total, at: decode(code[0]) * 60_000, code: code.join('-'), name, line: shown, changed: !agrees });
    }
  }

  // The record says how many weeks are complete, so a line that is missing altogether
  // is noticed. Counted once for each person and set, however often it is pasted.
  const confirmed = new Set(weeks.map((w) => lettersOf(w.name)));
  const summaries = new Map();
  for (const m of text.matchAll(SUMMARY)) {
    const [first, last, complete, of] = [m[1], m[2] ?? m[1], m[3], m[4]].map(Number);
    if (of > last - first + 1) continue; // "Week 1: 9 of 12 complete" is about questions
    const { tries } = names.filter((n) => n.index < m.index).at(-1) ?? { tries: [''] };
    const whose = tries.map(lettersOf).find((letters) => confirmed.has(letters)) ?? lettersOf(tries[0]);
    const key = `${whose} ${first} ${last}`;
    if (!(summaries.get(key)?.complete >= complete)) summaries.set(key, { first, complete, line: oneLine(m[0]) });
  }
  const promised = [...summaries.values()];
  const listed = new Set(weeks.filter((w) => w.changed || isComplete(w)).map((w) => `${lettersOf(w.name)} ${w.week}`)).size
    + unreadable.filter((u) => u.score === null || isComplete(u)).length;
  if (listed < promised.reduce((n, s) => n + s.complete, 0)) fail('lines missing', promised.map((s) => s.line).join('; '));

  const about = promised[0]?.first ?? weeks[0]?.week ?? [...none][0] ?? unreadable.find((u) => u.week !== null)?.week;
  return {
    name: written.find((name) => weeks.some((w) => w.name === name)) ?? written[0] ?? '',
    test: setForWeek(about)?.set ?? null,
    weeks,
    none: [...none],
    unreadable,
  };
}
