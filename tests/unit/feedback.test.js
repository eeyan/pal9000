import { describe, it, expect } from 'vitest';
import { feedbackRoutes } from '../../server/feedback.js';
import { memoryStore } from '../../server/store-memory.js';
import { addAttempt } from '../../src/assets/js/doc.js';
import { TEXT_MAX } from '../../src/assets/js/topics.js';
import { T0, TERM, world } from './server-kit.js';

const DAY = 86_400_000;
const nonce = () => crypto.randomUUID().replaceAll('-', '');
const site = (more = {}) => ({ kind: 'site', about: 'idea', text: 'Show the week titles in the review list.', nonce: nonce(), ...more });
const report = (more = {}) => ({ kind: 'question', about: 'wrong', text: 'B is right as well.', question: 'w04-q07', nonce: nonce(), ...more });

const open = (options) => world({ routes: feedbackRoutes, adminToken: 'instructor', ...options });
const admin = (w, path = '', body = {}) => w.device().call(`admin/feedback${path}`, body, { headers: { authorization: 'Bearer instructor' } });
const send = (w, body) => w.device().call('feedback', body);
const rows = (w) => [...w.store.rows].map(([key, row]) => [key, JSON.parse(row.json)]);

describe('writing to the instructor', () => {
  it('a message arrives with what it is about and the day it was sent, by the clock of the class', async () => {
    const w = open();
    w.now = Date.parse('2027-02-19T03:30:00Z'); // 10:30 PM on February 18 in New York
    expect(await send(w, report({ pick: 'C', mixed: true, page: '/week-4/', build: '3f9c01ab77' }))).toMatchObject({ status: 200, ok: true });
    await send(w, site({ page: '/progress/' }));
    const { entries } = await admin(w);
    expect(entries.find((e) => e.kind === 'question')).toEqual({
      id: expect.any(String), on: '2027-02-18', kind: 'question', about: 'wrong', text: 'B is right as well.', question: 'w04-q07', pick: 'C', mixed: true, page: '/week-4/', build: '3f9c01ab77', done: false,
    });
    expect(entries.find((e) => e.kind === 'site')).toMatchObject({ on: '2027-02-18', about: 'idea', question: null, pick: null, mixed: false, page: '/progress/', build: null });
  });

  it('nothing tells who wrote it, even if the browser sends more than it should', async () => {
    const w = open();
    const d = w.device();
    d.doc = addAttempt(d.doc, 1, { at: T0, score: 9, total: 10 });
    await d.sync(); // a student with a record, a pass and a cookie
    const before = new Set(w.store.rows.keys());
    w.now += 1_234_567;
    const browser = { headers: { 'user-agent': 'Mozilla/5.0 (Rare Phone)', 'accept-language': 'is-IS' }, ip: '203.0.113.77' };
    for (const body of [report({ name: 'Mei-Ling' }), site({ email: 'someone@example.edu' })]) {
      const res = await d.call('feedback', body, browser);
      expect(res).toMatchObject({ status: 200 });
      expect(res.headers.get('set-cookie')).toBeNull();
    }
    const stored = rows(w).filter(([key]) => !before.has(key));
    expect(stored.length).toBe(2);
    for (const secret of [...d.pass.split('.'), d.cookie, '203.0.113', 'Rare Phone', 'is-IS', 'Mei-Ling', 'someone@example', String(w.now).slice(0, 8), 'T18:']) {
      expect(JSON.stringify([stored, w.logs]).includes(secret), secret).toBe(false);
    }
    // All that the two have in common is the day.
    const [[, a], [, b]] = stored;
    expect(Object.keys(a).filter((k) => a[k] === b[k] && a[k])).toEqual(['on']);
  });

  it('sent again because the answer got lost, it is there once, from the first day', async () => {
    const base = memoryStore();
    let cut = true;
    const w = open({ store: { ...base, set: async (...a) => { await base.set(...a); if (cut) throw new Error('connection lost'); return true; } } });
    const message = site();
    expect((await send(w, message)).status).toBe(500);
    cut = false;
    w.now += DAY;
    w.store.set = base.set;
    expect((await send(w, message)).status).toBe(200);
    const { entries } = await admin(w);
    expect(entries.map((e) => [e.on, e.text])).toEqual([['2027-02-02', message.text]]);
  });

  it('one tap is enough to report a typo, but a message that says nothing is not sent', async () => {
    const w = open();
    for (const about of ['wrong', 'unclear', 'typo', 'lost']) expect((await send(w, report({ about, text: '' }))).status, about).toBe(200);
    const nothing = [site({ text: '' }), site({ text: ' \n\t ' }), site({ text: undefined }), site({ text: '\u0007' }), report({ about: 'other', text: '' }), report({ about: undefined, text: '  ' })];
    for (const body of nothing) expect(await send(w, body)).toMatchObject({ status: 400, error: 'empty' });
    expect(w.store.rows.size).toBe(4);
  });

  it('a message that is too long is refused with the limit, never cut short', async () => {
    const w = open();
    expect(await send(w, site({ text: 'x'.repeat(TEXT_MAX + 1) }))).toMatchObject({ status: 400, error: 'too-long', max: 2000 });
    expect((await send(w, site({ text: `  ${'é'.repeat(TEXT_MAX)}\n` }))).status).toBe(200);
    expect((await admin(w)).entries.map((e) => e.text.length)).toEqual([TEXT_MAX]);
  });

  it('cannot garble the screen it is read on, and keeps every language and line break', async () => {
    const w = open();
    await send(w, site({ text: '\u001b[2J\u009b31mWeek\t4\r\nLa réponse B est juste \u{1F44D}\rعربي \u202Eabc\u2066\u0000' }));
    expect((await admin(w)).entries[0].text).toBe('[2J31mWeek 4\nLa réponse B est juste \u{1F44D}\nعربي abc');
  });

  it('a code in the address of the page is not kept, and an odd address does not stop the message', async () => {
    const w = open();
    for (const page of ['/settings/?code=7KQ4M2XP#key', '/settings/#7KQ4M2XP', 'https://evil.example/', { a: 1 }, `/${'x'.repeat(200)}`]) await send(w, site({ page, build: { b: 1 } }));
    expect((await admin(w)).entries.map((e) => e.page).sort()).toEqual(['/settings/', '/settings/', null, null, null]);
    expect(JSON.stringify(rows(w))).not.toMatch(/7KQ4M2XP|object/);
  });

  it('an answer that cannot be one is not kept, and does not stop the message', async () => {
    const w = open();
    for (const pick of ['E', 'AB', '', ['A'], { a: 1 }, 2]) expect((await send(w, report({ pick, mixed: 'yes' }))).status).toBe(200);
    expect((await send(w, site({ pick: 'A', mixed: true, question: 'w04-q07' }))).status).toBe(200);
    const { entries } = await admin(w);
    expect(entries.map((e) => [e.pick, e.mixed])).toEqual(Array(7).fill([null, false]));
    expect(entries.find((e) => e.kind === 'site').question).toBeNull();
  });

  it('a program that fills in the hidden field is told that all went well, and leaves nothing', async () => {
    const w = open();
    expect(await send(w, site({ website: 'https://cheap.example' }))).toMatchObject({ status: 200, ok: true });
    expect(w.store.rows.size).toBe(0);
  });

  it('refuses what no page of this site sends', async () => {
    const w = open();
    const junk = [
      site({ kind: 'praise' }), site({ kind: ['site'] }), site({ kind: 'constructor' }), site({ about: 'wrong' }), site({ about: 'toString' }),
      report({ question: undefined }), report({ question: 'w4-q7' }), report({ question: 'w04-q07/../x' }), report({ question: ['w04-q07'] }),
      site({ nonce: undefined }), site({ nonce: 'short' }), site({ nonce: 'a/../../acct/bbbbbbbbbb' }), site({ nonce: `${nonce()}/../x` }), site({ nonce: [nonce()] }),
    ];
    for (const body of junk) expect(await send(w, body), JSON.stringify(body)).toMatchObject({ status: 400, error: 'bad-feedback' });
    expect(w.store.rows.size).toBe(0);
  });

  it('a whole class can write at once from one campus address, but nobody without end', async () => {
    const w = open();
    const all = await Promise.all(Array.from({ length: 80 }, () => send(w, report())));
    expect(all.every((r) => r.status === 200)).toBe(true);
    for (let i = 0; i < 25; i += 1) await send(w, site());
    expect(await send(w, site())).toMatchObject({ status: 429, error: 'too-many' });
    expect(w.store.rows.size).toBe(100);
  });
});

describe('reading it', () => {
  it('open messages with the newest first; done ones only when asked for; deleted ones never', async () => {
    const w = open();
    for (const text of ['first', 'second', 'third']) {
      await send(w, site({ text }));
      w.now += DAY;
    }
    const texts = async (body) => (await admin(w, '', body)).entries.map((e) => e.text);
    expect(await texts()).toEqual(['third', 'second', 'first']);
    const [third, second] = (await admin(w)).entries;
    expect((await admin(w, '/done', { id: second.id })).status).toBe(200);
    expect((await admin(w, '/done', { id: second.id })).status).toBe(200); // asked twice
    expect(await texts()).toEqual(['third', 'first']);
    expect(await texts({ all: true })).toEqual(['third', 'second', 'first']);
    for (let i = 0; i < 2; i += 1) expect((await admin(w, '/delete', { id: third.id })).status).toBe(200);
    expect(await texts({ all: true })).toEqual(['second', 'first']);
    expect(await admin(w, '/done', { id: third.id })).toMatchObject({ status: 404, error: 'no-message' });
    expect(await texts({ all: true })).toEqual(['second', 'first']);
  });

  it('a deleted message is gone from the storage, and does not come back when a page sends it once more', async () => {
    const w = open();
    const message = site({ text: 'I am Mei-Ling and I wrote more than I wanted to.' });
    await send(w, message);
    await admin(w, '/delete', { id: message.nonce });
    expect(JSON.stringify(rows(w))).not.toContain('Mei-Ling');
    expect((await send(w, message)).status).toBe(200);
    expect((await admin(w, '', { all: true })).entries).toEqual([]);
    expect(JSON.stringify(rows(w))).not.toContain('Mei-Ling');
  });

  it('is for the instructor only', async () => {
    const w = open();
    await send(w, site());
    for (const path of ['', '/done', '/delete']) {
      expect((await w.device().call(`admin/feedback${path}`)).status).toBe(401);
      expect((await w.device().call(`admin/feedback${path}`, {}, { headers: { authorization: 'Bearer guess' } })).status).toBe(401);
    }
    expect((await w.device().call('feedback', {}, { method: 'GET' })).status).toBe(404);
    expect(w.store.rows.size).toBe(1);
  });

  it('an id can only ever mean a message, never a student\'s record', async () => {
    const w = open();
    await w.store.set('acct/abcdefghijklmnopqrstuv', { v: 1 });
    for (const id of ['../../acct/abcdefghijklmnopqrstuv', '../acct/abcdefghijklmnopqrstuv', '', null, undefined, {}]) {
      for (const path of ['/done', '/delete']) expect((await admin(w, path, { id })).status, `${path} ${id}`).toBe(404);
    }
    expect([...w.store.rows.keys()]).toEqual(['acct/abcdefghijklmnopqrstuv']);
  });

  it('after a flood of junk the list still fits in one answer, and says how much there is', async () => {
    const w = open();
    const heavy = '\ud83d'.repeat(TEXT_MAX); // half an emoji each, the costliest text there is
    for (let i = 0; i < 600; i += 1) {
      await w.store.set(`feedback/${TERM}/${String(i).padStart(32, '0')}`, { on: i < 590 ? '2027-02-01' : '2027-02-02', kind: 'site', about: null, text: heavy, question: null, page: null, build: null, done: false });
    }
    const { entries, total } = await admin(w);
    expect(total).toBe(600);
    expect(entries.slice(0, 11).map((e) => e.on)).toEqual([...Array(10).fill('2027-02-02'), '2027-02-01']);
    expect(JSON.stringify(entries).length).toBeLessThan(5_500_000);
  });
});
