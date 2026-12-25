import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as yaml from 'js-yaml';
import { lintQuestion, lintWeek } from '../../src/lib/bank-lint.js';
import { forStudents, loadBank, printed, WEEK_FILE_RE } from '../../src/lib/bank.js';

const QUESTIONS_DIR = join(import.meta.dirname, '../../content/questions');
const weekFiles = readdirSync(QUESTIONS_DIR).filter((f) => WEEK_FILE_RE.test(f));
const weeks = weekFiles.map((f) => yaml.load(readFileSync(join(QUESTIONS_DIR, f), 'utf8')));
const all = weeks.flatMap((w) => w.questions);
const retired = (q) => q.status.startsWith('rejected');

// Every problem in one list, so that a failing test names all the questions to fix.
const problems = (questions, find) => questions.flatMap((q) => find(q).map((message) => `${q.id}: ${message}`));

describe('the question bank', () => {
  it('has no week that the site leaves out because of its file name', () => {
    expect(weekFiles.length).toBeGreaterThan(0);
    const strays = readdirSync(QUESTIONS_DIR).filter(
      (f) => /week/i.test(f) && !WEEK_FILE_RE.test(f) && !f.endsWith('.candidates.yaml') && !f.endsWith('.review.html'),
    );
    expect(strays).toEqual([]);
    for (const w of weeks) expect(w.title, `title of week ${w.week}`).toBeTruthy();
  });

  it('gives every question an id of its own, so progress on one never counts for another', () => {
    expect(all.length).toBeGreaterThan(0);
    expect(problems(all, (q) => (all.filter((x) => x.id === q.id).length === 1 ? [] : ['is the id of two questions']))).toEqual([]);
    for (const w of weeks) {
      const ww = String(w.week).padStart(2, '0');
      expect(problems(w.questions, (q) => (q.week === w.week && new RegExp(`^w${ww}-q\\d\\d$`).test(q.id) ? [] : [`is in week ${w.week}`]))).toEqual([]);
    }
  });

  it('has no question that disappears from the site without a word', () => {
    expect(problems(all, (q) => [
      ...(/^(accepted|edited|rejected(: [a-z]+)?)$/.test(q.status) ? [] : [`status "${q.status}" is not one the site knows`]),
      ...(q.status === 'rejected' && !q.note ? ['is retired, but no note says why'] : []),
      ...['check', 'dated'].filter((field) => field in q && !(typeof q[field] === 'string' && q[field].trim())).map((field) => `${field} is empty`),
    ])).toEqual([]);
  });

  it('can be answered: four letters, one of them right, and something to think about after a case', () => {
    expect(problems(all.filter((q) => !retired(q)), (q) => [
      ...(q.options.map((o) => o.key).join('') === 'ABCD' && 'ABCD'.includes(q.answer) ? [] : ['the answers are not A to D with one of them right']),
      ...(['scenario-mcq', 'definitional'].includes(q.type) ? [] : [`type "${q.type}"`]),
      ...(q.type === 'scenario-mcq' && !q.selfExplainPrompt ? ['has no reflection question'] : []),
      ...(q.source?.doc && q.source?.loc && q.promptVersion ? [] : ['does not say where it comes from']),
    ])).toEqual([]);
  });

  it('has nothing the lint is sure about: hints to the answer, class talk, broken text, missing explanations', () => {
    expect(problems(all.filter((q) => !retired(q)), (q) => lintQuestion(q).errors)).toEqual([]);
  });

  it('has no week where guessing one letter gets most of the questions right', () => {
    expect(weeks.flatMap((w) => lintWeek(w.questions.filter((q) => !retired(q))).errors.map((e) => `week ${w.week}: ${e}`))).toEqual([]);
  });

  // A later week can't be open before the ones it builds on.
  it('opens its weeks in order, starting with week 1', () => {
    const live = loadBank().weeks.map((w) => w.week);
    expect(live).toEqual(live.map((_, i) => i + 1));
  });
});

describe('printed', () => {
  it.each([
    ['"Does IT matter?" asks Carr\'s article.', '“Does IT matter?” asks Carr’s article.'],
    ['The banks\' old systems ("legacy")\n  don\'t go away.', 'The banks’ old systems (“legacy”) don’t go away.'],
    ['She writes: "The \'strategic\' label sells."', 'She writes: “The ‘strategic’ label sells.”'],
    ['"\'Free\' cash flow", in the \'90s', '“‘Free’ cash flow”, in the ’90s'],
    ['In \'10 Reasons\' and [\'IT\']', 'In ‘10 Reasons’ and [‘IT’]'],
  ])('%s', (typed, wanted) => {
    expect(printed(typed)).toBe(wanted);
  });

  it('no quotation in the bank is left open', () => {
    const texts = ({ stem, options, feedback, reflect = '' }) => [stem, reflect, ...options.map((o) => o.text), ...Object.values(feedback)];
    const open = (text) => !/^(“”)*$/.test(text.replace(/[^“”]/g, ''));
    expect(problems(all.filter((q) => !retired(q)), (q) => texts(forStudents(q)).filter(open))).toEqual([]);
  });
});

describe('loadBank', () => {
  const question = (id, more = '') => `  - id: ${id}\n    status: accepted\n    stem: s\n    answer: A\n    options: [{key: A, text: a}]\n${more}`;
  const bankOf = (files) => {
    const dir = mkdtempSync(join(tmpdir(), 'pal-bank-'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return dir;
  };

  it('keeps a week off the site until it is published, and shows it in a preview', () => {
    const dir = bankOf({
      'week-01.yaml': `week: 1\ntitle: One\npublished: true\nquestions:\n${question('w01-q01')}`,
      'week-02.yaml': `week: 2\ntitle: Two\npublished: false\nquestions:\n${question('w02-q01')}`,
    });
    expect(loadBank(dir).weeks.map((w) => w.week)).toEqual([1]);
    expect(loadBank(dir).totalQuestions).toBe(1);
    expect(loadBank(dir, { drafts: true }).weeks.map((w) => w.week)).toEqual([1, 2]);
  });

  it('never shows a student a question that is retired or waits for a fact to be checked', () => {
    const dir = bankOf({
      'week-01.yaml': `week: 1\ntitle: One\npublished: true\nquestions:\n${[
        question('w01-q01'),
        question('w01-q02', '    check: Is the report still online?\n'),
        question('w01-q03').replace('accepted', 'rejected'),
      ].join('')}`,
    });
    expect(loadBank(dir, { drafts: true }).weeks[0].questions.map((q) => q.id)).toEqual(['w01-q01']);
  });
});
