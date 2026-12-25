import { describe, expect, it } from 'vitest';
import { emptyDoc, recordAnswer, setNote, setStar } from '../../src/assets/js/doc.js';
import { addressOf, inWords, listOf, readFilter } from '../../src/assets/js/guide.js';

const T0 = Date.parse('2027-02-02T18:00:00Z');
const question = (id, stem, more = {}) => ({
  id, week: Number(id.slice(1, 3)), stem, answer: 'A',
  options: [{ key: 'A', text: 'Yes, at once' }, { key: 'B', text: 'No, never' }],
  feedback: { correct: 'Because it scales.', B: 'That confuses cost with value.' },
  ...more,
});
const questions = [
  question('w01-q01', 'A café moves its payroll to the cloud. Is that a strategy?'),
  question('w01-q02', 'A bank buys the same tool as every rival. What does it gain?'),
  question('w02-q01', 'Who owns the firm’s data?', { reflect: 'Think of the last vendor you left.' }),
  question('w02-q02', 'Never answered: is this in the cloud?'),
];
const answered = (doc, id, correct) => recordAnswer(doc, id, { correct, pick: 'B', mode: 'week' }, T0);
let doc = answered(answered(answered(emptyDoc('SP2027'), 'w01-q01', true), 'w01-q02', false), 'w02-q01', true);
doc = setNote(setStar(doc, 'w02-q01', true, T0), 'w02-q01', 'Ask about Zara', T0);

const find = (filter) => listOf(questions, doc, { show: 'all', week: null, ...filter }).map((q) => q.id);

describe('the list of the study guide', () => {
  it('never shows the answer to a question the student has not answered yet', () => {
    expect(find({})).toEqual(['w01-q01', 'w01-q02', 'w02-q01']);
    expect(find({ words: 'cloud' })).toEqual(['w01-q01']);
    expect(find({ week: 2 })).toEqual(['w02-q01']);
  });

  it('finds what was missed, starred or written about', () => {
    expect(find({ show: 'missed' })).toEqual(['w01-q02']);
    expect(find({ show: 'starred' })).toEqual(['w02-q01']);
    expect(find({ show: 'notes' })).toEqual(['w02-q01']);
    expect(find({ show: 'missed', week: 2 })).toEqual([]);
  });

  it('a question answered correctly later still counts as missed, a star or note taken away does not', () => {
    expect(listOf(questions, answered(doc, 'w01-q02', true), { show: 'missed', week: null }).map((q) => q.id)).toEqual(['w01-q02']);
    expect(listOf(questions, setStar(doc, 'w02-q01', false, T0 + 1), { show: 'starred', week: null })).toEqual([]);
    expect(listOf(questions, setNote(doc, 'w02-q01', '', T0 + 1), { show: 'notes', week: null })).toEqual([]);
  });

  it('searches the question, the answers, the explanations and the student\'s notes', () => {
    expect(find({ words: 'payroll' })).toEqual(['w01-q01']);
    expect(find({ words: 'never' })).toHaveLength(3);
    expect(find({ words: 'confuses' })).toHaveLength(3);
    expect(find({ words: 'vendor' })).toEqual(['w02-q01']);
    expect(find({ words: 'zara' })).toEqual(['w02-q01']);
  });

  it('finds words however they are typed: in any order, in part, without accents or with other quotes', () => {
    expect(find({ words: '  Cloud PAYROLL ' })).toEqual(['w01-q01']);
    expect(find({ words: 'cafe' })).toEqual(['w01-q01']);
    expect(find({ words: 'firm\'s dat' })).toEqual(['w02-q01']);
    expect(find({ words: 'payroll rival' })).toEqual([]);
    expect(find({ words: '   ' })).toHaveLength(3);
  });
});

describe('the filters in the address', () => {
  it('read back as what they were', () => {
    for (const filter of [{ show: 'all', week: null }, { show: 'missed', week: null }, { show: 'all', week: 3 }, { show: 'notes', week: 1 }]) {
      expect(readFilter(new URL(addressOf(filter), 'https://x.test').search)).toEqual(filter);
    }
    expect(addressOf({ show: 'missed', week: 3 })).toBe('/review/?show=missed&week=3');
    expect(addressOf({ show: 'all', week: null })).toBe('/review/');
  });

  it('that make no sense show everything instead of nothing', () => {
    for (const search of ['', '?show=', '?show=everything&week=99', '?show=constructor&week=x', '?week=-1']) expect(readFilter(search)).toEqual({ show: 'all', week: null });
  });
});

it('says in words what is in the list', () => {
  const say = (n, filter) => inWords(n, { show: 'all', week: null, ...filter });
  expect(say(45, {})).toBe('45 questions');
  expect(say(1, { show: 'missed', week: 3 })).toBe('1 missed question from week 3');
  expect(say(12, { show: 'notes' })).toBe('12 questions with notes');
  expect(say(1, { show: 'notes' })).toBe('1 question with a note');
  expect(say(0, { show: 'starred' })).toBe('No starred questions');
  expect(say(0, { show: 'missed', week: 2, words: ' cloud ' })).toBe('No missed questions from week 2 containing “cloud”');
});
