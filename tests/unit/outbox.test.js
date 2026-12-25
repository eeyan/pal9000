import { afterEach, describe, it, expect, vi } from 'vitest';
import { feedbackRoutes } from '../../server/feedback.js';
import { statsRoutes } from '../../server/stats.js';
import { addAttempt, emptyDoc, pickInSitting, sitting, startSitting } from '../../src/assets/js/doc.js';
import { createOutbox } from '../../src/assets/js/outbox.js';
import { countWeek } from '../../src/assets/js/stats.js';
import { createStore } from '../../src/assets/js/store.js';
import { fakeStorage } from './client-kit.js';
import { T0, TERM, world } from './server-kit.js';

const DAY = 86_400_000;
const message = { kind: 'site', about: 'idea', text: 'Show the week titles in the review list.' };

// A browser with any number of tabs, whose requests go to the real API. `line` is
// the connection, for a test to interfere with.
function browser() {
  const w = world({ routes: { ...feedbackRoutes, ...statsRoutes } });
  const b = { w, storage: fakeStorage(), requests: [], line: (arrive) => arrive() };
  vi.stubGlobal('fetch', (url, init) => {
    b.requests.push({ url, ...init, body: JSON.parse(init.body) });
    return b.line(() => w.api.handle(new Request(`https://pal.example${url}`, { ...init, headers: { ...init.headers, 'sec-fetch-site': 'same-origin' } }), { ip: '10.0.0.1' }));
  });
  b.open = (options) => {
    const store = createStore({ storage: b.storage, clock: () => w.now });
    return { store, outbox: createOutbox({ storage: b.storage, store, clock: () => w.now, ...options }) };
  };
  b.arrived = (what) => [...w.store.rows].filter(([key]) => key.startsWith(`${what}/`)).map(([, row]) => JSON.parse(row.json));
  b.counted = () => b.arrived('stats').reduce((sum, row) => sum + row.counts.n, 0);
  b.waiting = () => [...b.storage.map.keys()].filter((key) => key.startsWith('pal9000.outbox'));
  return b;
}
const offline = () => Promise.reject(new TypeError('Failed to fetch'));
const online = (arrive) => arrive();
const answerLost = async (arrive) => { await arrive(); throw new TypeError('Failed to fetch'); };
const says = (status, body, type = 'application/json') => async () => new Response(body, { status, headers: { 'content-type': type } });

afterEach(() => vi.unstubAllGlobals());

describe('a message to the instructor', () => {
  it('is called sent only when it has arrived, and one written in a tunnel arrives later, once', async () => {
    const b = browser();
    const { outbox } = b.open();
    b.line = offline;
    expect(await outbox.sendNow('feedback', message)).toBe('kept');
    expect(b.arrived('feedback')).toEqual([]);
    b.line = online;
    await b.open().outbox.sendAll(); // the page was closed in between
    expect(b.arrived('feedback')).toEqual([expect.objectContaining(message)]);
    await b.open().outbox.sendAll();
    expect(b.requests.length).toBe(2);
    expect(await outbox.sendNow('feedback', message)).toBe('sent');
    expect(b.waiting()).toEqual([]);
  });

  it('is there once when the confirmation got lost, and when two tabs send it at the same time', async () => {
    const b = browser();
    const [x, y] = [b.open().outbox, b.open().outbox];
    b.line = answerLost;
    expect(await x.sendNow('feedback', message)).toBe('kept');
    b.line = online;
    await Promise.all([x.sendAll(), y.sendAll(), x.sendAll()]);
    expect(b.requests.length).toBe(3); // a tab doesn't send again what it is just sending
    expect(b.arrived('feedback').length).toBe(1);
    expect(b.waiting()).toEqual([]);
  });

  it('waits for the server when the server is the problem', async () => {
    const b = browser();
    const { outbox } = b.open();
    const problems = [says(503, '{"error":"busy"}'), says(429, '{"error":"too-many"}'), says(500, '{"error":"failed"}'), says(200, '<h1>Sign in to the Wi-Fi</h1>', 'text/html')];
    for (const line of problems) {
      b.line = line;
      expect(await outbox.sendNow('feedback', message)).toBe('kept');
    }
    b.line = online;
    await outbox.sendAll();
    expect(b.arrived('feedback').length).toBe(problems.length);
  });

  it('is not sent again and again when the server will never take it, and the student hears that it was not sent', async () => {
    const b = browser();
    const { outbox } = b.open();
    expect(await outbox.sendNow('feedback', { ...message, about: 'no longer on the list' })).toBe('failed');
    await outbox.sendAll();
    expect(b.requests.length).toBe(1);
  });

  it('is dropped after a month, and when a new semester has begun', async () => {
    const b = browser();
    const { outbox } = b.open();
    b.line = offline;
    await outbox.sendNow('feedback', message);
    b.storage.setItem('pal9000.outbox.fall', JSON.stringify({ path: 'feedback', body: message, term: 'FA2026', at: T0 }));
    b.w.now += 29 * DAY;
    await outbox.sendAll();
    expect([b.requests.length, b.waiting().length]).toEqual([2, 1]);
    b.w.now += DAY;
    await outbox.sendAll();
    expect([b.requests.length, b.waiting().length]).toEqual([2, 0]);
  });

  it('is sent from a browser that stores nothing, and if that fails, it does not claim to be saved', async () => {
    const b = browser();
    const full = Object.assign(fakeStorage(), { full: true });
    const blocked = new Proxy({}, { get() { throw new Error('SecurityError'); } }); // even to a look at it
    for (const storage of [full, blocked]) {
      b.storage = storage;
      const { outbox } = b.open();
      b.line = online;
      expect(await outbox.sendNow('feedback', message)).toBe('sent');
      b.line = offline;
      expect(await outbox.sendNow('feedback', message)).toBe('failed');
      await outbox.sendAll();
    }
  });

  it('takes nothing with it when it goes: the progress and all else on the device stays', async () => {
    const b = browser();
    const { store, outbox } = b.open();
    store.setName('Mei-Ling Okafor');
    const others = ['pal9000.doc.FA2026', 'pal9000.theme', 'pal9000.outside', 'another-site'];
    for (const key of others) b.storage.setItem(key, '{"at":0}');
    const before = [...b.storage.map];
    b.line = offline;
    for (let i = 0; i < 3; i += 1) await outbox.sendNow('feedback', message);
    b.w.now += 31 * DAY;
    await outbox.sendAll();
    b.line = online;
    await outbox.sendNow('feedback', message);
    expect([...b.storage.map]).toEqual(before);
  });

  it('does not come back after the student has deleted everything on the device', async () => {
    const b = browser();
    const { outbox } = b.open();
    for (const end of [offline, answerLost, online, says(400, '{"error":"empty"}')]) {
      b.line = offline;
      await outbox.sendNow('feedback', message);
      b.line = (arrive) => { b.storage.clear(); return end(arrive); }; // while it is on its way
      await outbox.sendAll();
      const before = b.requests.length;
      await outbox.sendAll();
      expect([b.requests.length - before, b.storage.length]).toEqual([0, 0]);
    }
  });

  it('goes even if the student keeps their progress on this device only: they wrote it to be sent', async () => {
    const b = browser();
    const { store, outbox } = b.open();
    store.disconnect({ localOnly: true });
    b.line = offline;
    expect(await outbox.sendNow('feedback', message)).toBe('kept');
    b.line = online;
    await outbox.sendAll();
    expect(b.arrived('feedback').length).toBe(1);
  });

  it('still goes out when the page is closed right after', async () => {
    const b = browser();
    await b.open().outbox.sendNow('feedback', message);
    expect(b.requests[0].keepalive).toBe(true);
  });

  it('brings along nothing that says who it is from: no cookie, no pass, no name', async () => {
    const b = browser();
    const { store, outbox } = b.open();
    store.setName('Mei-Ling Okafor');
    store.confirm(null, { pass: 'Rk3v9Qx.the-pass' });
    for (let i = 0; i < 2; i += 1) await outbox.sendNow('feedback', message);
    const [first, second] = b.requests;
    expect(first).toMatchObject({ url: '/api/feedback', credentials: 'omit' });
    expect(first.body).toEqual({ ...message, nonce: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(second.body.nonce).not.toBe(first.body.nonce);
  });
});

describe('the answers for the class totals', () => {
  const questions = new Map(['w04-q01', 'w04-q02', 'w04-q03'].map((id) => [id, { id, answer: 'B' }]));
  const picks = { 'w04-q01': 'B', 'w04-q02': 'D', 'w04-q03': 'B' };
  const answered = (all = picks) => Object.entries(all).reduce((doc, [id, pick]) => pickInSitting(doc, 'week-4', id, pick, T0), startSitting(emptyDoc(TERM), 'week-4', { ids: Object.keys(all) }, T0));
  const finish = (outbox, doc = answered()) => countWeek(outbox, { week: 4, doc, sitting: sitting(doc, 'week-4'), questions });

  it('are counted when a week is finished for the first time, and never for a retake', async () => {
    const b = browser();
    const { outbox } = b.open();
    finish(outbox);
    finish(outbox, addAttempt(answered(), 4, { at: T0, score: 1, total: 3 }));
    await outbox.sendAll();
    expect(b.requests.map((r) => r.body)).toEqual([{ week: 4, answers: picks, missed: ['w04-q02'], nonce: expect.any(String) }]);
    expect(b.counted()).toBe(1);
  });

  it('do not go out together with the save of the finished week, by which they could be matched', async () => {
    const b = browser();
    const { outbox } = b.open();
    finish(outbox);
    await new Promise(setImmediate);
    expect(b.requests).toEqual([]);
  });

  it('are still counted when a question has been taken out of the bank meanwhile', async () => {
    const b = browser();
    const { outbox } = b.open();
    finish(outbox, answered({ ...picks, 'w04-q09': 'A' }));
    await outbox.sendAll();
    expect(b.requests[0].body.answers).toEqual(picks);
    expect(b.counted()).toBe(1);
  });

  it('never leave a device that is to keep everything to itself, also if they were waiting when the student decided that', async () => {
    const b = browser();
    const { store, outbox } = b.open();
    finish(outbox);
    expect(b.waiting().length).toBe(1);
    store.disconnect({ localOnly: true });
    expect(b.waiting()).toEqual([]);
    finish(outbox);
    store.disconnect({ localOnly: false }); // and changed their mind again
    await outbox.sendAll();
    expect(b.requests).toEqual([]);
  });

  it('are not sent when the site keeps nothing online, also not those from before that was changed', async () => {
    const b = browser();
    finish(b.open().outbox);
    const { outbox } = b.open({ serverCopy: false });
    finish(outbox);
    await outbox.sendAll();
    expect([b.requests, b.waiting()]).toEqual([[], []]);
  });
});
