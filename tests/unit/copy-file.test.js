import { describe, expect, it } from 'vitest';
import { recordFor } from '../../src/assets/js/completion.js';
import { brings, contents, copyFileName, makeCopy, readCopy } from '../../src/assets/js/copy-file.js';
import { addAttempt, adopt, clearReview, emptyDoc, pickInSitting, progressOf, recordAnswer, same, setNote, startSitting } from '../../src/assets/js/doc.js';
import { SETS, TERM } from '../../src/assets/js/term.js';

const NOW = new Date(2027, 1, 3, 8, 15).getTime();
const NAME = 'Mei-Ling Vasquez';
const id = (n) => `w01-q0${n}`;
const finish = (doc, week, score = 11, at = NOW) => addAttempt(doc, week, { at, score, total: 12 });
const answer = (doc, n, correct) => recordAnswer(doc, id(n), { correct, pick: 'A', mode: 'week' }, NOW);

const mine = setNote(answer(answer(finish(finish(emptyDoc(TERM.id), 1), 2, 9), 1, true), 2, false), id(1), 'Read this again: “IT” > IS', NOW);
const copy = makeCopy({ doc: mine, name: NAME, now: NOW });

describe('a copy of the progress', () => {
  it('comes back with everything that was in it', () => {
    const back = readCopy(copy);
    expect(back).toMatchObject({ kind: 'copy', name: NAME, saved: NOW });
    expect(same(back.doc, mine)).toBe(true);
  });

  it('says at the top what it is, whose, and from when, for whoever opens the file', () => {
    const top = copy.split('\n').slice(0, 7).join('\n');
    for (const words of ['PAL 9000 progress', `${TERM.course}, ${TERM.label}`, NAME, '2 finished weeks and 2 review questions', 'restore']) expect(top).toContain(words);
    expect(copyFileName(NOW)).toBe('PAL 9000 progress, February 3.json');
  });

  it.each([
    ['with a greeting and a signature around it', (t) => `Hi, my backup:\n\n${t}\nSent from my phone`],
    ['quoted in a reply', (t) => t.replace(/^/gm, '> ')],
    ['with lines broken by a mail program', (t) => t.replace(/ (?=restore|again)/g, '\n')],
    ['with other spaces', (t) => t.replaceAll(' ', '\u00a0')],
    ['with a mark at the start of the file', (t) => `\ufeff${t}`],
  ])('is read %s', (_, change) => {
    expect(same(readCopy(change(copy)).doc, mine)).toBe(true);
  });

  it('that is cut off is refused, and is not taken for an empty one', () => {
    for (const part of [0.99, 0.5, 0.1]) expect(readCopy(copy.slice(0, copy.length * part)).problem).toMatch(/incomplete/);
  });

  it('from another semester is refused, and named', () => {
    const other = copy.replaceAll(`"term":"${TERM.id}"`, '"term":"FA2031"');
    expect(readCopy(other).problem).toMatch(/^This copy belongs to Fall 2031 and cannot be used in /);
    const fall = '{"format":"pal9000-backup-v2","exportedAt":1,"name":"A","review":{"items":{}},"progress":{}}';
    expect(readCopy(fall).problem).toMatch(/^This copy belongs to Fall 2026/);
  });

  it('and anything else is said not to be one', () => {
    for (const text of ['', 'hello', '{"format":"something else"}', '{"a":1}', '<html>']) expect(readCopy(text).problem).toMatch(/not a PAL 9000 copy/);
  });
});

describe('a completion record', () => {
  const [set] = SETS;
  const { text } = recordFor(set, mine, NAME);

  it('gives back its finished weeks, with their scores and dates', () => {
    const back = readCopy(text);
    expect(back).toMatchObject({ kind: 'record', name: NAME, saved: null });
    expect(progressOf(back.doc)).toMatchObject({ 1: { score: 11, total: 12, at: NOW }, 2: { score: 9 } });
  });

  it('that has lost its name is read with the one this student has here', () => {
    const nameless = text.replace(/^Name:.*\n/m, '');
    expect(readCopy(nameless).problem).toMatch(/line with your name/);
    expect(Object.keys(readCopy(nameless, NAME).doc.done)).toEqual(['1', '2']);
  });

  it('of someone else, pasted along, is left out', () => {
    const other = recordFor(set, finish(emptyDoc(TERM.id), 3), 'Jordan Rivera').text;
    expect(Object.keys(readCopy(`${text}\n\n${other}`).doc.done)).toEqual(['1', '2']);
  });

  it('from another semester is refused, and named', () => {
    expect(readCopy(text.replace(TERM.label, 'Fall 2031')).problem).toMatch(/^This completion record belongs to Fall 2031/);
    for (const old of ['PAL 9000 · COMPLETION LOG\nNAME · A B\nW01 ✓ Sep 9, 2026 · 9/12 · 0WDFS4-DG9QGM', 'PAL 9000 · WEEK 01 · COMPLETE · Sep 9, 2026']) {
      expect(readCopy(old).problem).toMatch(/^This completion record belongs to Fall 2026/);
    }
  });
});

describe('what a copy would add', () => {
  it('is told before it is added, and nothing twice', () => {
    const here = finish(finish(emptyDoc(TERM.id), 2, 5), 3);
    expect(brings(here, mine, NOW)).toBe('week 1, a better score for week 2 and 2 review questions and 1 note');
    expect(brings(adopt(here, mine, NOW), mine, NOW)).toBe(null);
    expect(brings(mine, here, NOW)).toBe('week 3');
  });

  it('is never called nothing if there is something', () => {
    expect(brings(emptyDoc(TERM.id), { ...answer(emptyDoc(TERM.id), 1, true), review: {} }, NOW)).toBe('1 answered question');
  });

  it('is nothing when the scores here are as good or better', () => {
    expect(brings(finish(emptyDoc(TERM.id), 1, 12), finish(emptyDoc(TERM.id), 1, 12, NOW - 5000), NOW)).toBe(null);
  });

  it('names the weeks that were only started, once they have more answers than here', () => {
    const ids = [1, 2, 3].map(id);
    const start = startSitting(emptyDoc(TERM.id), 'week-1', { ids }, NOW);
    const [one, two] = [[id(1)], [id(1), id(2)]].map((some) => some.reduce((d, q, i) => pickInSitting(d, 'week-1', q, 'A', NOW + i + 1), start));
    expect(brings(emptyDoc(TERM.id), two, NOW)).toBe('your answers so far in week 1');
    expect(brings(one, two, NOW)).toBe('your answers so far in week 1');
    expect(brings(two, one, NOW)).toBe(null);
  });

  it('still counts after the review questions were cleared by mistake', () => {
    expect(brings(clearReview(mine, NOW + 1), mine, NOW + 2)).toBe('2 review questions');
  });
});

it('what is on a device is said in words, for someone who has to tell whose it is', () => {
  expect(contents(emptyDoc(TERM.id))).toBe('nothing yet');
  expect(contents(answer(emptyDoc(TERM.id), 1, true))).toBe('1 answered question');
  expect(contents(mine)).toBe('2 finished weeks and 2 review questions');
});
