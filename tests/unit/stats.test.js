import { describe, it, expect } from 'vitest';
import { memoryStore } from '../../server/store-memory.js';
import { FEWEST, statsRoutes } from '../../server/stats.js';
import { addAttempt } from '../../src/assets/js/doc.js';
import { T0, TERM, world } from './server-kit.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const IDS = Array.from({ length: 12 }, (_, i) => `w04-q${String(i + 1).padStart(2, '0')}`);
const KEY = Object.fromEntries(IDS.map((id, i) => [id, LETTERS[(i * 7) % 4]]));

function rng(seed) {
  let s = seed;
  return () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 2 ** 32; };
}

// A class: the abler a student, the more often they are right. `key` is what the
// page marked by.
function classOf(n, r, key = KEY) {
  return Array.from({ length: n }, () => {
    const able = 0.3 + 0.65 * r();
    const answers = Object.fromEntries(IDS.map((id, i) => {
      const right = r() < able ** (0.4 + i / 8);
      return [id, right ? KEY[id] : LETTERS.filter((k) => k !== KEY[id])[Math.floor(3 * r() ** 2)]];
    }));
    return { answers, missed: IDS.filter((id) => answers[id] !== key[id]) };
  });
}

const open = (options) => world({ routes: statsRoutes, adminToken: 'instructor', ...options });
const nonce = () => crypto.randomUUID().replaceAll('-', '');
const send = (w, student, more = {}) => w.device().call('stats', { week: 4, build: '3f9c01ab77', nonce: nonce(), ...student, ...more });
const ask = (w, body = { week: 4 }) => w.device().call('admin/stats', body, { headers: { authorization: 'Bearer instructor' } });
const week4 = async (w) => (await ask(w)).weeks[0];

// The same numbers worked out the plain way, from everyone's answers.
function correlation(xs, ys) {
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const [mx, my] = [mean(xs), mean(ys)];
  const cov = mean(xs.map((x, i) => (x - mx) * (ys[i] - my)));
  const r = cov / Math.sqrt(mean(xs.map((x) => (x - mx) ** 2)) * mean(ys.map((y) => (y - my) ** 2)));
  return Math.round(100 * r) / 100 + 0; // never -0
}
const restOf = ({ missed }, id) => IDS.filter((x) => x !== id && !missed.includes(x)).length;

describe('class totals', () => {
  it('are what the class answered, and tell which questions separate those who know from those who don\'t', async () => {
    const w = open();
    const students = classOf(63, rng(7));
    for (const s of students) expect((await send(w, s)).status).toBe(200);
    const { week, finished, questions } = await week4(w);
    expect([week, finished, Object.keys(questions).sort()]).toEqual([4, 63, IDS]);
    let compared = 0;
    for (const id of IDS) {
      const { n, picked, separation } = questions[id];
      expect(n).toBe(63);
      for (const k of LETTERS) {
        const chose = students.map((s) => Number(s.answers[id] === k));
        const many = chose.reduce((a, b) => a + b, 0);
        expect(picked[k], `${id} ${k}`).toBe(many);
        if (many < FEWEST || 63 - many < FEWEST) { expect(separation[k], `${id} ${k}`).toBeNull(); continue; }
        expect(separation[k], `${id} ${k}`).toBe(correlation(chose, students.map((s) => restOf(s, id))));
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(15);
  });

  it('once a wrong key is corrected, the question is judged fairly for those who answered before, too', async () => {
    const w = open();
    const r = rng(11);
    const wrongKey = { ...KEY, 'w04-q07': LETTERS.find((k) => k !== KEY['w04-q07']) };
    const students = [...classOf(30, r, wrongKey), ...classOf(30, r)];
    for (const s of students) await send(w, s);
    const { picked, separation } = (await week4(w)).questions['w04-q07'];
    const right = KEY['w04-q07'];
    const chose = students.map((s) => Number(s.answers['w04-q07'] === right));
    expect(picked[right]).toBe(chose.reduce((a, b) => a + b, 0));
    expect(separation[right]).toBe(correlation(chose, students.map((s) => restOf(s, 'w04-q07'))));
  });

  it('a page that tries again because the answer got lost is counted once', async () => {
    const base = memoryStore();
    let cut = true;
    const w = open({ store: { ...base, set: async (...a) => { const ok = await base.set(...a); if (cut) throw new Error('connection lost'); return ok; } } });
    for (const s of classOf(12, rng(3))) {
      const same = nonce();
      cut = true;
      expect((await send(w, s, { nonce: same })).status).toBe(500);
      cut = false;
      for (let i = 0; i < 2; i += 1) expect((await send(w, s, { nonce: same })).status).toBe(200);
    }
    expect((await week4(w)).finished).toBe(12);
  });

  it('nor twice when it tries again after everyone else', async () => {
    const w = open();
    const numbers = classOf(12, rng(3)).map((s) => [s, nonce()]);
    for (let i = 0; i < 2; i += 1) for (const [s, same] of numbers) await send(w, s, { nonce: same });
    expect((await week4(w)).finished).toBe(12);
  });

  it('a class that finishes at the same moment is counted in full', async () => {
    const w = open();
    await Promise.all(classOf(80, rng(5)).map(async (s) => {
      const same = nonce();
      for (let i = 0; i < 40; i += 1) {
        const { status } = await send(w, s, { nonce: same });
        if (status === 200) return;
        expect(status).toBe(503); // busy: the page tries again
      }
      throw new Error('never got through');
    }));
    expect((await week4(w)).finished).toBe(80);
  });

  it('weeks are kept apart, and can be read one at a time or all at once', async () => {
    const w = open();
    for (const s of classOf(15, rng(2))) {
      await send(w, s);
      if (s.missed.length % 2) await send(w, { answers: { 'w05-q01': 'C' }, missed: [], week: 5 });
    }
    const { weeks } = await ask(w, {});
    expect(weeks.map((x) => x.week)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(weeks[3]).toEqual(await week4(w));
    expect(Object.keys(weeks[3].questions)).toEqual(IDS);
    expect(weeks[0]).toEqual({ week: 1, finished: null, questions: {} });
    expect((await ask(w, { week: 12 })).status).toBe(400);
    expect((await ask(w, { week: '4' })).status).toBe(400);
  });
});

describe('what class totals must not give away', () => {
  it('fewer than ten students: no numbers, not even how many', async () => {
    const w = open();
    const nothing = { week: 4, finished: null, questions: {} };
    expect(await week4(w)).toEqual(nothing);
    const students = classOf(10, rng(1));
    for (const s of students.slice(0, 9)) await send(w, s);
    expect(await week4(w)).toEqual(nothing);
    await send(w, students[9]);
    expect((await week4(w)).finished).toBe(10);
  });

  it('asking again after every student never tells what the last one answered', async () => {
    const w = open();
    const answers = new Map(); // how many students → what was shown
    for (const s of classOf(45, rng(9))) {
      // Two people asking while a student is just finishing.
      const [a, , b] = await Promise.all([week4(w), send(w, s), week4(w)]);
      for (const x of [a, b]) {
        if (answers.has(x.finished)) expect(x).toEqual(answers.get(x.finished));
        answers.set(x.finished, x);
      }
    }
    const seen = [...answers.keys()].map(Number);
    expect(seen.length).toBeGreaterThan(3);
    for (let i = 1; i < seen.length; i += 1) expect(seen[i] - seen[i - 1]).toBeGreaterThanOrEqual(FEWEST);
  });

  it('a question that only a few have answered, because it was added later, is left out', async () => {
    const w = open();
    const added = 'w04-q99';
    const students = classOf(25, rng(4));
    for (const [i, s] of students.entries()) await send(w, i < 9 ? { ...s, answers: { ...s.answers, [added]: 'A' } } : s);
    expect(Object.keys((await week4(w)).questions)).toEqual(IDS);
  });

  it('separation is not shown where it would rest on a handful of students', async () => {
    const w = open();
    for (const [i, s] of classOf(40, rng(6)).entries()) {
      await send(w, { ...s, answers: { ...s.answers, 'w04-q01': i < 31 ? 'A' : 'B', 'w04-q02': i < 30 ? 'A' : 'B' } });
    }
    const { questions } = await week4(w);
    expect(questions['w04-q01'].separation).toEqual({ A: null, B: null, C: null, D: null }); // 31 and 9
    expect(questions['w04-q02'].separation).toEqual({ A: expect.any(Number), B: expect.any(Number), C: null, D: null }); // 30 and 10
  });

  it('nothing kept says whose the answers were, or that two weeks were the same student\'s', async () => {
    const w = open();
    const d = w.device();
    d.doc = addAttempt(d.doc, 1, { at: T0, score: 9, total: 10 });
    await d.sync();
    const before = new Set(w.store.rows.keys());
    const [s] = classOf(1, rng(8));
    const browser = { headers: { 'user-agent': 'Mozilla/5.0 (Rare Phone)' }, ip: '203.0.113.77' };
    await d.call('stats', { week: 4, build: 'old-build', nonce: nonce(), name: 'Mei-Ling', ...s }, browser);
    await d.call('stats', { week: 5, build: 'old-build', nonce: nonce(), answers: { 'w05-q01': 'C' }, missed: [] }, browser);
    const stored = [...w.store.rows].filter(([key]) => !before.has(key)).map(([key, row]) => [key, JSON.parse(row.json)]);
    expect(stored.map(([key]) => key.replace(/\d$/, '')).sort()).toEqual([`stats/${TERM}/week-4/`, `stats/${TERM}/week-5/`]);
    for (const [, row] of stored) expect(Object.keys(row)).toEqual(['counts', 'nonces']);
    expect(stored[0][1].nonces).not.toEqual(stored[1][1].nonces);
    for (const secret of [...d.pass.split('.'), '203.0.113', 'Rare Phone', 'old-build', 'Mei-Ling', String(w.now).slice(0, 8)]) {
      expect(JSON.stringify([stored, w.logs]).includes(secret), secret).toBe(false);
    }
  });

  it('are for the instructor only', async () => {
    const w = open();
    for (const s of classOf(12, rng(2))) await send(w, s);
    expect((await w.device().call('admin/stats', { week: 4 })).status).toBe(401);
    expect((await w.device().call('admin/stats', { week: 4 }, { headers: { authorization: 'Bearer guess' } })).status).toBe(401);
  });
});

describe('at the door', () => {
  it('refuses what no page of this site sends', async () => {
    const w = open();
    const good = { answers: { 'w04-q01': 'A', 'w04-q02': 'B' }, missed: ['w04-q02'] };
    const many = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`w04-q${String(i + 1).padStart(2, '0')}`, 'A']));
    const junk = [
      { ...good, week: 12 }, { ...good, week: '4' }, { ...good, week: undefined }, { ...good, week: 5 },
      { ...good, nonce: undefined }, { ...good, nonce: 'short' }, { ...good, nonce: 'a/../../acct/bbbbbbbbbb' }, { ...good, nonce: `${nonce()}/../x` }, { ...good, nonce: [nonce()] },
      { ...good, answers: {} }, { ...good, answers: null }, { ...good, answers: ['A'] }, { answers: many, missed: [] },
      { answers: { 'w04-q01': 'E' }, missed: [] }, { answers: { 'w04-q01': ['A'] }, missed: [] }, { answers: { 'w04-q01': 1 }, missed: [] }, { answers: { __proto__x: 'A' }, missed: [] },
      { ...good, missed: undefined }, { ...good, missed: ['w04-q03'] }, { ...good, missed: 'w04-q02' },
    ];
    for (const body of junk) expect(await send(w, body), JSON.stringify(body)).toMatchObject({ status: 400, error: 'bad-stats' });
    expect(w.store.rows.size).toBe(0);
    expect((await send(w, good)).status).toBe(200);
  });

  it('a whole class behind one campus address can finish several weeks in an hour, but nobody sends without end', async () => {
    const w = open();
    const s = { answers: { 'w04-q01': 'A' }, missed: [] };
    for (let i = 0; i < 300; i += 1) expect((await send(w, s)).status).toBe(200);
    expect(await send(w, s)).toMatchObject({ status: 429, error: 'too-many' });
  });
});
