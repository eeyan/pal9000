process.env.TZ = 'America/New_York';

import { describe, it, expect } from 'vitest';
import { NAME_MAX, nameProblem, readRecord, recordFor } from '../../src/assets/js/completion.js';
import { addAttempt, emptyDoc } from '../../src/assets/js/doc.js';
import { markOf } from '../../src/assets/js/status.js';
import { goalFor, SETS, TERM } from '../../src/assets/js/term.js';

const [first] = SETS;
const [w1, w2, w3, w4] = first.weeks;
const NAME = 'Mei-Ling O\'Brien Núñez';

// { week: [score, total, when] } → a progress document
const progress = (results) => Object.entries(results).reduce(
  (doc, [week, [score, total, when]]) => addAttempt(doc, week, { at: typeof when === 'number' ? when : Date.parse(when), score, total }),
  emptyDoc(TERM.id),
);
const DONE = {
  [w1]: [9, 12, '2027-02-03T08:15:42-05:00'],
  [w2]: [13, 15, '2027-02-11T21:40:07-05:00'],
  [w3]: [7, 15, '2027-02-20T07:05:59-05:00'],
};
const { text: TEXT, rows: ROWS } = recordFor(first, progress(DONE), NAME);

// What matters of a week that was read, or that a record was made from.
const facts = (weeks) => weeks.filter((w) => w.code).map((w) => `${w.week}: ${w.score}/${w.total} ${Math.floor(w.at / 60_000)}`).sort();

describe('the record a student copies', () => {
  it('says in plain words what is complete, what is not and what is missing, by the student\'s own clock', () => {
    const last = first.weeks.at(-1);
    expect(TEXT.split('\n').slice(0, 6).map((line) => line.replace(/Code [0-9A-Z]{6}-[0-9A-Z]{6}$/, 'Code …'))).toEqual([
      `PAL 9000 completion record, ${TERM.course}, ${TERM.label}`,
      `Name: ${NAME}`,
      `Weeks ${w1} to ${last}, for ${first.test}: 2 of ${first.weeks.length} complete`,
      `Week ${w1}: complete, 9 of 12, Feb 3, 2027, 8:15 AM. Code …`,
      `Week ${w2}: complete, 13 of 15, Feb 11, 2027, 9:40 PM. Code …`,
      `Week ${w3}: not complete, best 7 of 15, 11 needed, Feb 20, 2027, 7:05 AM. Code …`,
    ]);
    expect(TEXT.split('\n').slice(6)).toEqual(first.weeks.slice(3).map((week) => `Week ${week}: not done`));
    expect(TEXT).not.toMatch(/point|grade|credit/i);
  });

  it('gives the page the same week by week, and the mark that tells whether it has changed since it was submitted', () => {
    const doc = progress(DONE);
    const { rows, complete, of, mark } = recordFor(first, doc, NAME);
    expect(rows.map((r) => r.state)).toEqual(first.weeks.map((week) => ({ [w1]: 'complete', [w2]: 'complete', [w3]: 'below' }[week] ?? 'none')));
    expect(rows[2]).toMatchObject({ week: w3, score: 7, total: 15, needed: goalFor(15), at: Date.parse('2027-02-20T07:05:59-05:00') });
    expect(rows.map((r) => r.line)).toEqual(TEXT.split('\n').slice(3));
    expect([complete, of]).toEqual([2, first.weeks.length]);
    expect(mark).toBe(markOf(doc, first));
  });

  it('can\'t be copied without a proper name: it would have no codes that hold', () => {
    const { text, rows, complete } = recordFor(first, progress(DONE), ' ');
    expect(text).toBeNull();
    expect(rows.every((r) => r.code === null && !/Code/.test(r.line))).toBe(true);
    expect(complete).toBe(2);
  });

  it('is right again at once after a student corrects their name', () => {
    const { text } = recordFor(first, progress(DONE), 'Mei Vasquez');
    expect(readRecord(text)).toMatchObject({ name: 'Mei Vasquez', unreadable: [] });
    expect(facts(readRecord(text).weeks)).toEqual(facts(ROWS));
  });

  it('keeps its codes when only the spelling of the name differs, or the clock\'s time zone', () => {
    const codes = (name) => recordFor(first, progress(DONE), name).rows.map((r) => r.code);
    expect(codes('  MEI LING  o’brien nunez ')).toEqual(codes(NAME));
    expect(codes('Mei-Ling O\'Brien Nuñes')).not.toEqual(codes(NAME));
    process.env.TZ = 'Asia/Tokyo';
    expect(recordFor(first, progress(DONE), NAME).rows[0]).toMatchObject({ code: ROWS[0].code, line: expect.stringContaining('Feb 3, 2027, 10:15 PM') });
    process.env.TZ = 'America/New_York';
  });

  it('has the same codes all semester: a change to how they are made would break every record that was submitted before', () => {
    const { id } = TERM;
    TERM.id = 'SP2027';
    const { rows } = recordFor({ set: 1, weeks: [1, 2], test: 'Test 1' }, progress({ 1: [9, 12, 1801660522000], 2: [7, 15, 1803125159000] }), 'Mei-Ling Vasquez');
    TERM.id = id;
    expect(rows.map((r) => r.code)).toEqual(['0WMBWV-NSZD2G', '0WN3QN-8BBCEC']);
  });
});

describe('the name on it', () => {
  it.each([
    ['', 'empty'],
    [' \u00a0 ', 'empty'],
    ['. -', 'letters'],
    ['23456789', 'letters'],
    ['Mei Vasquez 23456789', 'letters'],
    ['mei.vasquez@example.edu', 'letters'],
    ['Name: Mei Vasquez', 'letters'],
    ['x'.repeat(NAME_MAX + 1), 'long'],
    ['x'.repeat(NAME_MAX), null],
    ['Ng', null],
    ['Ánh Trần-O\'Neill Jr.', null],
    ['陳大文', null],
    ['محمد علي', null],
  ])('%j → %s', (name, problem) => expect(nameProblem(name)).toBe(problem));
});

const ENTITIES = { '&': '&amp;', ' ': '&nbsp;', '\'': '&#39;', 'ú': '&uacute;', 'ñ': '&ntilde;', '-': '&#x2013;', '<': '&lt;', '>': '&gt;' };
const typed = (text) => text.replace(/[0-9A-Z]{6}-[0-9A-Z]{6}/g, (code) => code.replaceAll('0', 'O').replaceAll('1', 'l'));
const escaped = (text) => text.replace(/[& 'úñ\-<>]/g, (c) => ENTITIES[c]);
const paragraphs = (text) => text.split('\n').map((line) => `<p class="x">${line}</p>`).join('');

describe('a record is read in full after', () => {
  it.each(Object.entries({
    'nothing happened to it': (t) => t,
    'its line breaks became spaces': (t) => t.replaceAll('\n', ' '),
    'its line breaks disappeared': (t) => t.replaceAll('\n', ''),
    'every space and line break disappeared': (t) => t.replace(/\s/g, ''),
    'Windows line breaks and blank lines were put in': (t) => t.replaceAll('\n', '\r\n\r\n'),
    'its spaces were doubled or made non-breaking': (t) => t.replaceAll(' ', ' \u00a0').replaceAll('AM', '\u202fAM'),
    'its dashes became longer ones': (t) => t.replaceAll('-', '\u2013'),
    'its dashes became minus signs, with space around them': (t) => t.replaceAll('-', ' \u2212 '),
    'its quotes became curly': (t) => t.replaceAll('\'', '\u2019'),
    'it was put in capitals': (t) => t.toUpperCase(),
    'it was put in small letters': (t) => t.toLowerCase(),
    'its first line was left out': (t) => t.slice(t.indexOf('\n') + 1),
    'it was quoted in an email': (t) => t.replace(/^/gm, '> '),
    'it was quoted twice and broken into short lines': (t) => t.replace(/(.{20,30}[ -])/g, '$1\n').replace(/^/gm, '>> '),
    'its characters became HTML entities': escaped,
    'its HTML entities were escaped once more': (t) => escaped(t).replaceAll('&', '&amp;'),
    'it was saved as HTML': paragraphs,
    'its HTML was escaped and shown as text': (t) => escaped(paragraphs(t)),
    'marks for right-to-left text got into it': (t) => t.replaceAll(':', ':\u200f').replaceAll('Code ', 'Code \u2066').replace(/^/gm, '\u202a'),
    'soft hyphens got into its codes': (t) => t.replace(/(Code ...)/g, '$1\u00ad'),
    'its lines were made into a table': (t) => t.replace(/^(Week \d+): /gm, '$1\t').replace(/, (?=[A-Z])|\. (?=C)/g, '\t'),
    'it was made bold and listed in a chat': (t) => t.replace(/^(\w+ ?\d*:)/gm, '- **$1**'),
    'a sentence was put before and after it': (t) => `Hi professor, I did 2 of 5 weeks:${t}Thank you! Sent from my phone`,
    'it was pasted twice': (t) => `${t}\n${t}`,
    'it was pasted twice on one line': (t) => `${t}${t}`.replaceAll('\n', ' '),
    'its codes were typed from a screenshot with O for 0 and l for 1': typed,
    'its lines were typed in other words': (t) => t.replace(/complete, (\d+ of \d+)/g, '$1 complete'),
    'the numbers of the weeks got lost': (t) => t.replace(/Week \d+: (?=complete|not complete)/g, ''),
    'the scores got lost': (t) => t.replace(/\d+ of \d+, (?!\d+ needed)/g, ''),
  }))('%s', (_, change) => {
    const read = readRecord(change(TEXT));
    expect(read.unreadable).toEqual([]);
    expect(facts(read.weeks)).toEqual(facts(ROWS));
    expect(read.weeks.some((w) => w.changed)).toBe(false);
    expect(read.test).toBe(first.set);
  });

  it('its dates were written the way of any other country', () => {
    const dates = Object.values(DONE).map(([, , when]) => [new Date(when), 'en-US']);
    const written = (date, locale, dateStyle) => date.toLocaleString(locale, { dateStyle, timeStyle: 'short' });
    for (const locale of ['ar-EG', 'bn', 'de', 'el', 'en-GB', 'es', 'fa', 'fr', 'he', 'hi', 'it', 'ja', 'ko', 'pl', 'pt-BR', 'ru', 'th', 'tr', 'uk', 'ur', 'vi', 'zh-CN', 'zh-TW']) {
      for (const style of ['short', 'medium', 'full']) {
        const text = dates.reduce((t, [date]) => t.replace(`${date.toLocaleString('en-US', { dateStyle: 'medium' })}, ${date.toLocaleString('en-US', { timeStyle: 'short' }).replace(/\s/g, ' ')}`, written(date, locale, style)), TEXT);
        expect(text).not.toContain('Feb 3, 2027, 8:15 AM');
        expect(facts(readRecord(text).weeks), `${locale} ${style}`).toEqual(facts(ROWS));
        expect(readRecord(text.replaceAll('\n', '')).unreadable, `${locale} ${style}`).toEqual([]);
      }
    }
  });
});

describe('a text with records in it', () => {
  it('tells two students\' weeks apart', () => {
    const other = recordFor(first, progress({ [w1]: [12, 12, '2027-02-04T10:00-05:00'], [w4]: [10, 12, '2027-02-25T10:00-05:00'] }), 'Jordan Rivera');
    for (const between of ['\n', ' ', '']) {
      const read = readRecord([TEXT, other.text].join('\n').replaceAll('\n', between));
      expect(read.unreadable).toEqual([]);
      expect(facts(read.weeks.filter((w) => w.name === NAME))).toEqual(facts(ROWS));
      expect(facts(read.weeks.filter((w) => w.name === 'Jordan Rivera'))).toEqual(facts(other.rows));
      expect(read.name).toBe(NAME);
    }
  });

  it('can have an older record before the newer one', () => {
    const older = recordFor(first, progress({ [w1]: DONE[w1] }), NAME).text;
    const read = readRecord(`${older}\n\n${TEXT}`);
    expect(facts(read.weeks)).toEqual(facts(ROWS));
    expect(read.unreadable).toEqual([]);
  });

  it('that lost its name is read with the name of the student who gives it back', () => {
    const nameless = TEXT.replace(/^Name:.*\n/m, '');
    expect(readRecord(nameless).weeks).toEqual([]);
    expect(readRecord(nameless).unreadable).toHaveLength(3);
    const read = readRecord(nameless, ['Jordan Rivera', 'mei-ling o\'brien nunez']);
    expect(facts(read.weeks)).toEqual(facts(ROWS));
    expect(read).toMatchObject({ name: '', unreadable: [] });
  });

  it('that has nothing of a record in it gives nothing, and nothing to worry about', () => {
    for (const text of ['', null, undefined, 'I did 3 of 5 weeks, see the picture. My name: Miriam-Esther Jensen', 'Week five was hard. Call me at 212-555-0147.']) {
      expect(readRecord(text)).toMatchObject({ test: null, weeks: [], none: [], unreadable: [] });
    }
  });
});

describe('what a code doesn\'t confirm is reported, and never just missing', () => {
  const lineOf = (week) => TEXT.split('\n').find((line) => line.startsWith(`Week ${week}:`));

  it.each([
    ['a line that lost its code', () => TEXT.replace(` Code ${ROWS[0].code}`, ''), { week: w1, score: 9, total: 12, why: 'no code' }],
    ['a line of which only the end is lost', () => TEXT.replace(ROWS[0].code.slice(4), ''), { week: w1, score: 9, total: 12, why: 'no code' }],
    ['a code with a wrong digit', () => TEXT.replace(ROWS[1].code, `${ROWS[1].code.slice(0, -1)}${ROWS[1].code.endsWith('7') ? 8 : 7}`), { week: w2, score: 13, total: 15, why: 'wrong code' }],
    ['a line that lost its week and its code', () => TEXT.replace(lineOf(w2), 'complete, 13 of 15, Feb 11, 2027, 9:40 PM.'), { week: null, score: 13, total: 15, why: 'no code' }],
    ['a line that is gone', () => TEXT.replace(`${lineOf(w2)}\n`, ''), { week: null, why: 'lines missing' }],
    ['the end of a text that was cut off', () => TEXT.slice(0, TEXT.indexOf(lineOf(w2))), { week: null, why: 'lines missing' }],
    ['a week added with another week\'s code', () => `${TEXT}\nWeek ${w4}: complete, 9 of 12, Feb 3, 2027, 8:15 AM. Code ${ROWS[0].code}`, { week: w4, score: 9, total: 12, why: 'wrong code' }],
  ])('%s', (_, damage, expected) => {
    for (const text of [damage(), damage().replaceAll('\n', ' ')]) {
      const { unreadable } = readRecord(text);
      expect(unreadable).toHaveLength(1);
      expect(unreadable[0]).toMatchObject(expected);
      expect(unreadable[0].line).not.toBe('');
    }
  });

  it('a better score typed over the real one shows what it was', () => {
    const { weeks } = readRecord(TEXT.replace('not complete, best 7 of 15, 11 needed', 'complete, 15 of 15').replace('2 of', '3 of'));
    expect(weeks.find((w) => w.week === w3)).toMatchObject({ score: 7, total: 15, changed: true, line: expect.stringContaining('15 of 15') });
    expect(weeks.filter((w) => w.changed)).toHaveLength(1);
  });

  it('another name on a classmate\'s record confirms nothing, unless the classmate is asked for', () => {
    const copied = TEXT.replace(NAME, 'Ivan Petrov');
    expect(readRecord(copied)).toMatchObject({ name: 'Ivan Petrov', weeks: [] });
    expect(readRecord(copied).unreadable.map((u) => u.why)).toEqual(['wrong code', 'wrong code', 'wrong code']);
    expect(readRecord(copied, ['Ivan Petrov', NAME]).weeks.map((w) => w.name)).toEqual([NAME, NAME, NAME]);
  });

  it('a record from another semester', () => {
    const { id } = TERM;
    TERM.id = 'FA2031';
    const { text } = recordFor(first, progress({}), NAME);
    const old = recordFor(first, addAttempt(emptyDoc('FA2031'), w1, { at: 1801660522000, score: 9, total: 12 }), NAME).text;
    TERM.id = id;
    expect(text).toContain('not done');
    expect(readRecord(old)).toMatchObject({ weeks: [], unreadable: [{ week: w1, why: 'wrong code' }] });
  });
});

// Any record, after any mixture of what programs do to text, and then with real
// damage. FUZZ=50 npx vitest run tests/unit/completion.test.js runs fifty times as
// many.
describe('whatever happens to a record on the way', () => {
  const FUZZ = Number(process.env.FUZZ ?? 1);
  const ROUNDS = 400 * FUZZ;
  const LIMIT = { timeout: 15_000 * FUZZ };
  const NAMES = [NAME, 'Ánh Trần', 'Łukasz Weeks', 'Miriam-Esther Walker-Jensen', '陳大文', 'محمد علي', 'İpek Işık', 'Zoë Straße', 'D’Angelo “DJ” Smith', 'प्रिया शर्मा'];

  function rng(seed) {
    let s = Math.imul(seed, 2654435761) >>> 0;
    return () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 2 ** 32; };
  }

  function someone(r, pick) {
    const set = pick(SETS);
    const results = set.weeks.filter(() => r() < 0.8).map((week) => {
      const total = 5 + Math.floor(r() * 16);
      return [week, [r() < 0.8 ? total - Math.floor(r() * (total - goalFor(total) + 1)) : Math.floor(r() * total), total, 1_801_000_000_000 + Math.floor(r() * 1e10)]];
    });
    return { set, ...recordFor(set, progress(Object.fromEntries(results)), pick(NAMES)) };
  }

  const HARMLESS = [
    typed,
    (t, r, pick) => t.replaceAll('\n', pick([' ', '', '\t', '\r\n', '\n\n', '\u2028', '<br>'])),
    (t, r, pick) => t.replace(/ /g, () => pick([' ', '  ', '\u00a0', '\u202f', '\t'])),
    (t, r, pick) => t.replace(/-/g, () => pick(['-', '\u2010', '\u2011', '\u2013', '\u2014', '\u2212'])),
    (t, r, pick) => t.replace(/./gsu, (c) => (r() < 0.05 ? pick(['\u200e', '\u200f', '\u2069', '\u200b', '\ufeff']) + c : c)),
    (t, r, pick) => t.replace(/^/gm, pick(['> ', '>> ', '| '])),
    (t) => t.replaceAll('\'', '’').replaceAll('"', '”'),
    (t) => t.toUpperCase(),
    (t) => t.toLowerCase(),
    (t) => `${t}\n${t}`,
    (t) => t.replace(/^.*\n/, ''),
    escaped,
  ];

  it('without damage, every week comes back as it was', LIMIT, () => {
    for (let seed = 1; seed <= ROUNDS; seed += 1) {
      const r = rng(seed);
      const pick = (xs) => xs[Math.floor(r() * xs.length)];
      const student = someone(r, pick);
      // HTML comes last: nobody escapes text and changes the letters of its tags later.
      const text = HARMLESS.filter(() => r() < 0.25).reduce((t, change) => change(t, r, pick), student.text);
      const read = readRecord(text);
      const seen = { weeks: facts(read.weeks), none: read.none, unreadable: read.unreadable, changed: read.weeks.some((w) => w.changed), test: read.test };
      expect(seen, `seed ${seed}: ${text}`).toEqual({
        weeks: facts(student.rows), none: student.rows.filter((row) => row.state === 'none').map((row) => row.week), unreadable: [], changed: false, test: student.set.set,
      });
    }
  });

  const DAMAGE = [
    (t, r) => t.slice(0, Math.floor(r() * t.length)),
    (t, r) => t.slice(Math.floor(r() * t.length)),
    (t, r) => { const at = Math.floor(r() * t.length); return t.slice(0, at) + t.slice(at + 1 + Math.floor(r() * 30)); },
    (t, r) => { const at = Math.floor(r() * t.length); return `${t.slice(0, at)}${'X7e: -\n'[Math.floor(r() * 7)]}${t.slice(at + 1)}`; },
    (t, r) => { const lines = t.split('\n'); lines.splice(Math.floor(r() * lines.length), 1); return lines.join('\n'); },
    (t) => t.replace(/Name: .*/, 'Name: Someone Else'),
    (t) => t.replace(/ Code \S+/g, ''),
  ];

  it('with damage, no complete week disappears without a word, and none is made up', LIMIT, () => {
    for (let seed = 1; seed <= ROUNDS; seed += 1) {
      const r = rng(seed + 1e6);
      const pick = (xs) => xs[Math.floor(r() * xs.length)];
      const student = someone(r, pick);
      const damaged = pick(DAMAGE)(student.text, r);
      const text = HARMLESS.slice(0, 6).filter(() => r() < 0.2).reduce((t, change) => change(t, r, pick), damaged);
      const read = readRecord(text);
      const real = facts(student.rows);
      expect(facts(read.weeks).filter((fact) => !real.includes(fact)), `seed ${seed}: ${text}`).toEqual([]);
      // Unless the damage took every trace of the week along.
      const missing = student.rows.filter((row) => row.state === 'complete' && !read.weeks.some((w) => w.week === row.week));
      const traces = missing.filter((row) => /\d of \d+ complete/.test(damaged) || damaged.includes(`Week ${row.week}: c`));
      if (traces.length) expect(read.unreadable, `seed ${seed}: ${text}`).not.toEqual([]);
    }
  });
});
