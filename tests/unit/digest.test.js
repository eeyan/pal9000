// What the instructor reads the evening before class (scripts/digest.js), the
// page for the projector, and the commands behind `pal.js feedback` and `stats`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { asPage, asText, digest } from '../../scripts/lib/digest.js';
import { serve } from '../../scripts/lib/serve.js';
import { loadBank } from '../../src/lib/bank.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const id = (n) => `w04-q0${n}`;

// A week with an invented bank. In every question A is right, unless told otherwise.
const question = (n, more = {}) => ({
  id: id(n),
  week: 4,
  stem: `Harbor Foods took its orders by phone until year ${n}. What did the new system change?`,
  options: LETTERS.map((key) => ({ key, text: `Change ${key}${n}` })),
  answer: 'A',
  feedback: { correct: `The reason for question ${n}.`, ...Object.fromEntries(LETTERS.map((key) => [key, `What is wrong with ${key}${n}.`])) },
  ...more,
});
const week = (questions = [1, 2, 3, 4, 5].map((n) => question(n))) => ({ week: 4, title: 'Harbor Foods', questions });

// { 1: [40, 10, 5, 5] }: how many chose A, B, C and D in question 1
const unknown = { A: null, B: null, C: null, D: null };
const totals = (picked, separation = {}) => ({
  week: 4,
  finished: 60,
  questions: Object.fromEntries(Object.entries(picked).map(([n, counts]) => [id(n), {
    n: counts.reduce((a, b) => a + b, 0), picked: Object.fromEntries(LETTERS.map((k, i) => [k, counts[i]])), separation: { ...unknown, ...separation[n] },
  }])),
});
const tooFew = { week: 4, finished: null, questions: {} };

let made = 0;
const message = (more = {}) => {
  made += 1;
  return { id: `${String(made).padStart(8, 'a')}0123456789abcdef01234567`, on: '2027-02-18', kind: 'question', about: 'wrong', text: '', question: id(1), pick: null, mixed: false, page: null, build: null, done: false, ...more };
};
const letters = (...entries) => ({ entries, total: entries.length });
const text = (x) => asText(digest({ week: week(), feedback: letters(), ...x })).replace(/\n {2}(?=\S)/g, ' '); // lines joined again

describe('the evening before class', () => {
  it('names the three questions most students missed, the answer most of them chose instead and what they read about it', () => {
    const stats = totals({ 1: [50, 5, 3, 2], 2: [20, 10, 25, 5], 3: [60, 0, 0, 0], 4: [30, 20, 5, 5], 5: [40, 2, 3, 15] });
    const { missed } = digest({ week: week(), stats, feedback: letters() });
    expect(missed.map((x) => [x.id, x.instead.key])).toEqual([[id(2), 'C'], [id(4), 'B'], [id(5), 'D']]);
    const said = text({ stats });
    expect(said).toContain('At least 60 students have finished it.');
    expect(said).toContain(`${id(2)}: 33% right`);
    expect(said).toContain('Right: A. Change A2');
    expect(said).toContain('Most chosen instead: C (42%). Change C2');
    expect(said).toContain('What students read about C: What is wrong with C2.');
  });

  it('does not list a question as missed that everyone got right', () => {
    expect(digest({ week: week(), stats: totals({ 1: [60, 0, 0, 0], 2: [59, 1, 0, 0] }), feedback: letters() }).missed.map((x) => x.id)).toEqual([id(2)]);
    expect(text({ stats: totals({ 1: [60, 0, 0, 0] }) })).toContain('Nobody missed anything.');
  });

  it('shows no numbers while there are too few students, and still shows what they wrote', () => {
    const said = text({ stats: tooFew, feedback: letters(message({ text: 'B is right as well.' })) });
    expect(said).toContain('Fewer than 10 students have finished it, so there are no numbers yet.');
    expect(said).not.toMatch(/%|Most missed/);
    expect(said).toContain('B is right as well.');
  });

  it('warns that a letter in a message may mean another answer, when the answers were mixed for that student', () => {
    const said = (more) => asText(digest({ week: week(), stats: tooFew, feedback: letters(message(more)) }));
    expect(said({ text: 'B is right as well.', mixed: true })).toContain('another order on this student\'s screen');
    expect(said({ text: 'B is right as well.' })).not.toContain('another order');
    expect(said({ about: 'typo', mixed: true })).not.toContain('another order'); // no text, no letters
  });

  it('is not garbled by what someone hid in a message', () => {
    const hidden = message({ text: 'Fine\u001b[2J\u001b]0;now\u0007 \u202Egnihton\u202C\u009b1A', page: '/\u001b[31m/', build: '\u0008x' });
    expect(asText(digest({ week: week(), stats: tooFew, feedback: letters(hidden) }))).not.toMatch(/[^\P{Cc}\n]|[\u202A-\u202E]/u);
  });

  it('gives every open message in full, with its day, its place and the number to mark it done with', () => {
    const report = message({ about: 'typo', text: 'It says "teh".\nTwice, even.', question: id(3), pick: 'B', page: '/week-4/', build: '3f9c01ab77' });
    const idea = message({ kind: 'site', about: null, question: null, text: `Longer ${'practice tests '.repeat(12)}please` });
    const said = asText(digest({ week: week(), stats: tooFew, feedback: letters(report, idea) }));
    expect(said).toContain('Open messages: 2');
    expect(said).toContain(`[${report.id.slice(0, 8)}] There is a typo\n    Feb 18, ${id(3)}, answered B, /week-4/, version 3f9c01ab77\n    It says "teh".\n    Twice, even.`);
    expect(said.replace(/\n {4}/g, ' ')).toContain(idea.text);
    expect(Math.max(...said.split('\n').slice(0, -1).map((line) => line.length))).toBeLessThanOrEqual(88);
    expect(asText(digest({ week: week(), stats: tooFew, feedback: { entries: [idea], total: 13 } }))).toContain('12 older messages not shown.');
  });
});

describe('questions worth checking', () => {
  const doubts = (picked, separation, more = {}) => digest({ week: week(), stats: totals({ 1: picked }, { 1: separation }), feedback: letters(), ...more }).check.map((x) => [x.id, ...x.doubts]);
  const noBetter = 'Students who got it right did no better on the rest of the week than those who missed it.';

  it('more students chose a wrong answer than the right one', () => {
    expect(doubts([20, 30, 5, 5], { A: 0.2, B: -0.1 })).toEqual([[id(1), 'More students chose B (50%) than the right answer, A (33%).']]);
  });

  it('it was the better students who chose the wrong answer: the key may be wrong', () => {
    expect(doubts([20, 30, 5, 5], { A: -0.3, B: 0.4 })).toEqual([[
      id(1), 'More students chose B (50%) than the right answer, A (33%).', 'Those who chose B did better on the rest of the week than the others, so B may be right.', noBetter,
    ]]);
  });

  it('knowing the rest of the week did not help to get it right', () => {
    for (const none of [0, -0.2]) expect(doubts([40, 10, 5, 5], { A: none })).toEqual([[id(1), noBetter]]);
  });

  it('students reported it, even before there are numbers', () => {
    const feedback = letters(message(), message({ about: 'typo' }), message({ about: 'typo' }), message({ question: 'w05-q01' }));
    const wanted = [[id(1), '3 reports: The answer looks wrong; There is a typo.']];
    expect(doubts([40, 10, 5, 5], { A: 0.4 }, { feedback })).toEqual(wanted);
    expect(doubts([40, 10, 5, 5], {}, { feedback, stats: tooFew })).toEqual(wanted);
  });

  it('a good question is left alone, also when nearly everyone got it right', () => {
    expect(doubts([40, 10, 5, 5], { A: 0.3, B: -0.2 })).toEqual([]);
    expect(doubts([56, 2, 1, 1], {})).toEqual([]);
  });

  it('a warning stands next to a doubtful question among the most missed, so that it isn\'t shown to the class unchecked', () => {
    const said = text({ stats: totals({ 1: [20, 30, 5, 5], 2: [30, 20, 5, 5] }) });
    expect(said).toContain(`${id(1)}: 33% right. Check it before you use it`);
    expect(said).toContain(`${id(2)}: 50% right Harbor Foods`);
  });

  it('once a key is corrected here, the numbers follow it', () => {
    const stats = totals({ 1: [10, 45, 3, 2] }, { 1: { A: -0.3, B: 0.4 } });
    expect(digest({ week: week(), stats, feedback: letters() }).check.length).toBe(1);
    const corrected = digest({ week: week([question(1, { answer: 'B' })]), stats, feedback: letters() });
    expect(corrected.check).toEqual([]);
    expect(corrected.missed[0].right).toMatchObject({ key: 'B', share: 0.75 });
  });
});

describe('the page for the projector', () => {
  const page = (questions) => asPage(digest({ week: week(questions), stats: totals({ 1: [20, 5, 30, 5], 2: [40, 20, 0, 0] }), feedback: letters() }));

  function open(html) {
    const { window } = new JSDOM(html, { runScripts: 'dangerously', beforeParse: (w) => Object.assign(w, { matchMedia: () => ({ matches: false }), scrollTo() {} }) });
    const { document } = window;
    const style = (el) => window.getComputedStyle(el);
    const isSeen = (el) => !el || (style(el).display !== 'none' && isSeen(el.parentElement));
    return {
      document,
      style,
      all: (what) => [...document.querySelectorAll(what)].filter(isSeen),
      text: () => [...document.querySelectorAll('section :is(p, h1, h2)')].filter(isSeen).map((el) => el.textContent).join('\n'),
      key: (key) => document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
      click: (button) => document.getElementById(button).click(),
    };
  }

  it('shows the question and what the class chose, and gives nothing away', () => {
    const p = open(page());
    expect(p.text()).toMatch(/^Week 4\. Most missed questions, 1 of 2\nHarbor Foods took its orders by phone until year 1\.\nWhat did the new system change\?\nHow 60 students answered the first time/);
    expect(p.all('.share').map((el) => el.textContent)).toEqual(['33%', '8%', '50%', '8%']);
    expect(p.all('.bar').map((el) => el.style.width)).toEqual(['33.3%', '8.3%', '50%', '8.3%']);
    expect(p.text()).not.toMatch(/correct|reason|wrong/i);
    for (const what of ['li', '.bar']) expect(new Set(p.all(what).map((el) => `${p.style(el).background} ${p.style(el).borderColor}`)).size, what).toBe(1);
  });

  it('a key or a click shows the right answer and why, the next one goes on, and there is a way back', () => {
    const p = open(page());
    p.key(' ');
    expect(p.text()).toContain('✓ Correct answer: A\nThe reason for question 1.\nWhy C is not correct\nWhat is wrong with C1.');
    p.click('next');
    expect(p.text()).toContain('2 of 2\nHarbor Foods took its orders by phone until year 2.');
    expect(p.text()).not.toContain('Correct answer');
    p.click('next');
    expect(p.text()).toContain('The reason for question 2.');
    p.click('next'); // there is no more
    expect(p.text()).toContain('The reason for question 2.');
    p.key('ArrowLeft');
    expect(p.text()).toContain('until year 2.');
    p.key('PageUp');
    expect(p.text()).toContain('The reason for question 1.');
    p.click('back');
    expect(p.text()).toMatch(/1 of 2\nHarbor Foods/);
  });

  it('can be made dark for a dark room', () => {
    const p = open(page());
    p.click('look');
    expect(p.document.documentElement.dataset.look).toBe('dark');
    p.click('look');
    expect(p.document.documentElement.dataset.look).toBe('light');
  });

  it('needs no connection, and never talks about grades', () => {
    expect(page()).not.toMatch(/https?:|src=|href=|@import|url\(/);
    expect(page()).not.toMatch(/grade|points|credit|score/i);
  });

  it('shows signs like < and & as they are written', () => {
    const odd = '<script>document.title = "x"</script> & "R&D" <b>first</b>';
    const p = open(page([question(1, {
      stem: `${odd}. Is 1 < 2?`, options: LETTERS.map((key) => ({ key, text: `${key} ${odd}` })), feedback: { correct: `Yes: ${odd}`, B: '', C: `No: ${odd}`, D: '' },
    })]));
    p.key('Enter');
    for (const wanted of [`C ${odd}`, `Yes: ${odd}`, `No: ${odd}`, 'Is 1 < 2?']) expect(p.text()).toContain(wanted);
    expect(p.document.title).toBe('Week 4: most missed questions');
  });
});

// The real programs, talking to a site on this machine, with the real questions.
describe('the command line', { timeout: 30_000 }, () => {
  const TOKEN = 'an-invented-token-for-this-test';
  const { questions, title } = loadBank(undefined, { drafts: true }).weeks.find((w) => w.week === 4);
  const [hard] = questions;
  const tempting = hard.options.find((o) => o.key !== hard.answer).key;
  let home;
  let site;
  let address;

  const nonce = () => crypto.randomUUID().replaceAll('-', '');
  const post = (path, body) => site.api.handle(new Request(`${address}/api/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ nonce: nonce(), ...body }),
  }), { ip: '10.0.0.1' });

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), 'pal-digest-'));
    site = await serve(home, { adminToken: TOKEN });
    address = site.url.replace('localhost', '127.0.0.1');
    // Everyone is right about everything but the first question.
    const answers = { ...Object.fromEntries(questions.map((q) => [q.id, q.answer])), [hard.id]: tempting };
    for (let n = 0; n < 12; n += 1) expect((await post('stats', { week: 4, answers, missed: [hard.id] })).status).toBe(200);
  });
  afterAll(async () => {
    await site.close();
    rmSync(home, { recursive: true });
  });

  const run = (...args) => new Promise((resolve) => {
    execFile(process.execPath, [...args, '--url', address], { env: { PATH: process.env.PATH, PAL_ADMIN_TOKEN: TOKEN } }, (err, out, error) => resolve({ code: err?.code ?? 0, out, error }));
  });

  it('digest: the evening\'s summary, and a page for the projector', async () => {
    const file = join(home, 'week-4.html');
    const { code, out, error } = await run('scripts/digest.js', '4', '--html', file);
    expect([code, error]).toEqual([0, '']);
    expect(out).toContain(`Week 4: ${title}\nAt least 12 students have finished it.`);
    expect(out).toContain(`${hard.id}: 0% right. Check it before you use it`);
    expect(out).toContain(`More students chose ${tempting} (100%) than the right answer, ${hard.answer} (0%).`);
    expect(readFileSync(file, 'utf8')).toContain('How 12 students answered the first time');
  });

  it('digest: writes no page when there is nothing to show, and says so', async () => {
    const file = join(home, 'week-5.html');
    const { code, out, error } = await run('scripts/digest.js', '5', '--html', file);
    expect(code).toBe(1);
    expect(out).toContain('Fewer than 10 students have finished it');
    expect(error).toContain('was not written');
    expect(existsSync(file)).toBe(false);
  });

  it('says what is wrong with a command, instead of showing where it broke', async () => {
    const said = await Promise.all([
      run('scripts/digest.js'), run('scripts/digest.js', '4', '5'), run('scripts/digest.js', '4', '--htm', 'x'), run('scripts/digest.js', '99'),
      run('scripts/pal.js', 'stats', 'four'), run('scripts/pal.js', 'stats', '99'), run('scripts/pal.js', 'feedback', 'erase', 'x'), run('scripts/pal.js', 'feedback', 'done'),
    ]);
    for (const { code, out, error } of said) {
      expect([code, out]).toEqual([1, '']);
      expect(error).toMatch(/usage: ?|There are no questions for week 99/);
      expect(error).not.toMatch(/\n\s+at /);
    }
  });

  it('stats: every week at a glance, or each question of one with its key', async () => {
    const [all, one] = await Promise.all([run('scripts/pal.js', 'stats'), run('scripts/pal.js', 'stats', '4')]);
    expect(all.out).toMatch(/^Week {2}4: at least 12\nWeek {2}5: fewer than 10$/m);
    const cells = (q) => one.out.split('\n').find((line) => line.startsWith(q.id)).split(/\s+/);
    expect(cells(hard)).toEqual([hard.id, '12', '0%', ...LETTERS.map((k) => (k === hard.answer ? '*0%' : `${k === tempting ? 100 : 0}%`)), '-']);
    expect(cells(questions[1])).toEqual([questions[1].id, '12', '100%', ...LETTERS.map((k) => (k === questions[1].answer ? '*100%' : '0%')), '-']);
  });

  it('feedback: marks and deletes the message that was named, and nothing when one of the names is mistyped', async () => {
    const [first, second] = [nonce(), nonce()];
    await post('feedback', { kind: 'site', about: 'idea', text: 'Longer practice tests, please.', nonce: first });
    await post('feedback', { kind: 'question', about: 'typo', question: hard.id, nonce: second });
    const [a, b] = [first.slice(0, 8), second.slice(0, 8)];
    const pal = (...args) => run('scripts/pal.js', 'feedback', ...args);

    const list = (await pal()).out;
    expect(list).toMatch(/^2 open messages\n/);
    for (const wanted of [`[${a}] I have a suggestion`, 'Longer practice tests, please.', `[${b}] There is a typo`, hard.id]) expect(list).toContain(wanted);

    for (const args of [['delete', a, 'ffffffff'], ['done', a.slice(0, 7)]]) {
      expect(await pal(...args)).toMatchObject({ code: 1, out: '', error: expect.stringContaining('Nothing was changed.') });
    }
    expect((await pal()).out).toBe(list);

    expect((await pal('done', a)).out).toBe(`Marked as done: ${a}\n`);
    expect((await pal()).out).not.toContain(a);
    expect((await pal('--all')).out).toContain(`[${a}] I have a suggestion (done)`);
    expect((await pal('delete', a, b)).out).toBe(`Deleted: ${a}\nDeleted: ${b}\n`);
    expect((await pal('--all')).out).toBe('No messages.\n');
  });
});
