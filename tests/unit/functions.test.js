// The files in netlify/functions/, imported and called the way the host does it,
// with the storage server that comes with the host's own package.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';
import { createApi } from '../../server/api.js';
import { memoryStore } from '../../server/store-memory.js';
import { addAttempt, progressOf } from '../../src/assets/js/doc.js';
import { T0, TERM, world } from './server-kit.js';

const DAY = 86_400_000;
const TERM_FILE = '../../src/assets/js/term.js';
const TOKEN = 'the-instructors-token-for-these-tests';
const weeks = (d) => Object.keys(progressOf(d.doc));
const nonce = () => crypto.randomUUID().replaceAll('-', '');

let folder;
let storage;
let down = false;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'pal-blobs-'));
  const blobs = new BlobsServer({ directory: folder, token: 'storage-token' });
  storage = createServer(async (req, res) => {
    if (down) { res.writeHead(500).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const answer = await blobs.handleRequest(new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method, headers: req.headers, ...(req.method === 'PUT' && { body: Buffer.concat(chunks) }),
    }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise((r) => { storage.listen(0, '127.0.0.1', r); });
  // What its own `start` does, except that one listens to the whole network.
  blobs.address = `http://127.0.0.1:${storage.address().port}`;
});
afterAll(async () => {
  await new Promise((r) => { storage.close(r); storage.closeAllConnections(); });
  rmSync(folder, { recursive: true });
});

// Each test is a site of its own. Nothing answers at `edgeURL`: what comes from
// there may be a minute old, so nothing should ask it.
let site = 0;
beforeEach(() => {
  site += 1;
  const context = { edgeURL: 'http://127.0.0.1:1', uncachedEdgeURL: `http://127.0.0.1:${storage.address().port}`, siteID: `site-${site}`, token: 'storage-token' };
  vi.stubEnv('NETLIFY_BLOBS_CONTEXT', Buffer.from(JSON.stringify(context)).toString('base64'));
  vi.stubEnv('PAL_ADMIN_TOKEN', undefined);
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  vi.resetModules();
});
afterEach(() => {
  down = false;
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.doUnmock(TERM_FILE);
});

// The site with other settings in term.js.
const settings = (change) => vi.doMock(TERM_FILE, async (original) => { const real = await original(); return { ...real, ...change(real) }; });

// The deployed functions, and browsers that use them.
async function deploy() {
  const [api, tidy] = [await import('../../netlify/functions/api.mjs'), await import('../../netlify/functions/tidy.mjs')];
  return {
    browser(context = 'production') {
      const w = world();
      w.api = { handle: (req, { ip }) => api.default(req, { ip, deploy: { context } }) };
      return w.device();
    },
    night: (context = 'production') => tidy.default(new Request('https://pal.example/', { method: 'POST', body: '{"next_run":"2027-02-04T08:30:00Z"}' }), { deploy: { context } }),
  };
}
async function finish(d, week) {
  d.doc = addAttempt(d.doc, week, { at: Date.now(), score: 8, total: 10 });
  return d.sync();
}
const ask = (d, what, body) => d.call(`admin/${what}`, body, { headers: { authorization: `Bearer ${TOKEN}` } });

describe('the API on the host', () => {
  it('gives a browser that kept nothing but its cookie all of its work back', async () => {
    const { browser } = await deploy();
    const phone = browser();
    expect(await phone.call('health', {}, { method: 'GET' })).toMatchObject({ status: 200, ok: true, term: TERM });
    expect((await finish(phone, 1)).status).toBe(200);
    expect((await finish(phone, 2)).status).toBe(200);
    const wiped = browser();
    wiped.cookie = phone.cookie;
    expect((await wiped.sync()).status).toBe(200);
    expect(weeks(wiped)).toEqual(['1', '2']);
  });

  it('connects a second device, brings back a lost phone, and forgets a student who asks for it', async () => {
    const { browser } = await deploy();
    const [phone, laptop] = [browser(), browser()];
    await finish(phone, 1);
    await finish(laptop, 2);
    expect((await phone.invite(laptop)).status).toBe(200);
    const { key } = await phone.call('key');
    const newPhone = browser();
    expect((await newPhone.join(key)).status).toBe(200);
    expect(weeks(newPhone)).toEqual(['1', '2']);
    expect((await newPhone.call('erase', { confirm: true })).status).toBe(200);
    expect((await laptop.sync()).status).toBe(410);
  });

  it('a preview has a storage of its own, even where it shares a process with the real site', async () => {
    const { browser, night } = await deploy();
    const student = browser();
    await finish(student, 1);
    const visitor = browser('deploy-preview');
    visitor.cookie = student.cookie;
    expect(await visitor.sync()).toMatchObject({ status: 200, record: null });
    await finish(visitor, 3);
    vi.setSystemTime(T0 + 90 * DAY);
    await night('deploy-preview');
    student.wipeStorage();
    await student.sync();
    expect(weeks(student)).toEqual(['1']);
  });

  it('stops when the host does not say which deploy it is, instead of taking it for the real site', async () => {
    const { browser, night } = await deploy();
    await expect(browser('').sync()).rejects.toThrow('what kind of deploy');
    await expect(night('')).rejects.toThrow('what kind of deploy');
  });

  it('works without an admin token, except for what needs one', async () => {
    const { browser } = await deploy();
    const d = browser();
    expect((await finish(d, 1)).status).toBe(200);
    expect(await ask(d, 'summary')).toMatchObject({ status: 503, error: 'not-configured' });
  });

  it('does not take one that is short enough to guess', async () => {
    vi.stubEnv('PAL_ADMIN_TOKEN', 'pal9000');
    const { browser } = await deploy();
    const answer = await browser().call('admin/summary', {}, { headers: { authorization: 'Bearer pal9000' } });
    expect(answer).toMatchObject({ status: 503, error: 'not-configured' });
  });

  it('lets the instructor in with the token, also if it was pasted with a line break', async () => {
    vi.stubEnv('PAL_ADMIN_TOKEN', `${TOKEN}\n`);
    const { browser } = await deploy();
    const d = browser();
    await finish(d, 1);
    for (const what of ['summary', 'export', 'feedback', 'stats']) expect((await ask(d, what)).status, what).toBe(200);
    expect(await ask(d, 'summary')).toMatchObject({ records: { all: 1 }, tidied: null });
  });

  it('counts wrong guesses for each address, so that one visitor cannot lock out the others', async () => {
    vi.stubEnv('PAL_ADMIN_TOKEN', TOKEN);
    const { browser } = await deploy();
    const guess = async (ip) => (await browser().call('admin/summary', {}, { headers: { authorization: 'Bearer a-guess' }, ip })).status;
    for (let n = 0; n < 30; n += 1) expect(await guess('203.0.113.7')).toBe(401);
    expect(await guess('203.0.113.7')).toBe(429);
    expect(await guess('203.0.113.8')).toBe(401);
  });

  it('says so when the storage is down, and logs nothing about the student', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { browser } = await deploy();
    const d = browser();
    await finish(d, 1);
    const { key } = await d.call('key');
    down = true;
    d.doc = addAttempt(d.doc, 2, { at: T0, score: 3, total: 10 });
    const [health, saved, joined] = await Promise.all([
      d.call('health', {}, { method: 'GET' }),
      d.call('sync', { doc: d.doc }, { ip: '203.0.113.77' }),
      d.call('join', { code: key }, { ip: '203.0.113.77' }),
    ]);
    expect([health.status, saved.status, joined.status]).toEqual([503, 500, 500]);
    const log = said.mock.calls.flat().join('\n');
    expect(log).toContain('no answer from the storage');
    for (const secret of [...d.pass.split('.'), d.cookie, key, '203.0.113', '"score"', 'storage-token']) expect(log.includes(secret), secret).toBe(false);
  });
});

describe('with the server copy turned off', () => {
  it('no progress is taken in or given out, and feedback, class totals and the instructor go on', async () => {
    settings(() => ({ SERVER_COPY: false }));
    vi.stubEnv('PAL_ADMIN_TOKEN', TOKEN);
    const { browser } = await deploy();
    const d = browser();
    d.doc = addAttempt(d.doc, 1, { at: T0, score: 8, total: 10 });
    for (const path of ['sync', 'sync/', 'pair', 'key', 'join', 'leave', 'copies', 'erase']) {
      expect(await d.call(path, { doc: d.doc }), path).toMatchObject({ status: 404, error: 'not-found' });
    }
    expect((await d.call('health', {}, { method: 'GET' })).status).toBe(200);
    expect((await d.call('feedback', { kind: 'site', about: 'idea', text: 'More charts, please.', nonce: nonce() })).status).toBe(200);
    expect((await d.call('stats', { week: 1, nonce: nonce(), answers: { 'w01-q01': 'C' }, missed: [] })).status).toBe(200);
    expect((await ask(d, 'feedback')).entries.length).toBe(1);
    expect(await ask(d, 'summary')).toMatchObject({ status: 200, records: { all: 0 } });
  });
});

describe('the nightly run', () => {
  it('forgets used-up codes, keeps the progress, and tells the summary that it ran', async () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubEnv('PAL_ADMIN_TOKEN', TOKEN);
    const { browser, night } = await deploy();
    const d = browser();
    await finish(d, 1);
    await d.call('pair');
    vi.setSystemTime(T0 + DAY);
    expect(await night()).toBeUndefined();
    expect(said.mock.calls).toEqual([['tidied up', { codes: 1, copies: 0, records: 0, messages: 0 }]]);
    expect(await ask(d, 'summary')).toMatchObject({ records: { all: 1 }, tidied: { at: T0 + DAY, codes: 1 } });
    d.wipeStorage();
    await d.sync();
    expect(weeks(d)).toEqual(['1']);

    // A night that didn't get through doesn't count as one.
    vi.setSystemTime(T0 + 2 * DAY);
    down = true;
    await expect(night()).rejects.toThrow();
    down = false;
    expect(await ask(d, 'summary')).toMatchObject({ tidied: { at: T0 + DAY } });
  });

  it('deletes everything once the promised day is over where the class is, and not an hour earlier', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    settings(({ TERM: term }) => ({ TERM: { ...term, forgetAfter: '2027-06-30' } }));
    vi.stubEnv('PAL_ADMIN_TOKEN', TOKEN);
    const { browser, night } = await deploy();
    const d = browser();
    vi.setSystemTime(Date.parse('2027-06-20T12:00:00Z'));
    await finish(d, 1);
    vi.setSystemTime(Date.parse('2027-07-01T03:00:00Z')); // 11 PM on June 30 in New York
    await night();
    expect((await d.sync()).status).toBe(200);
    vi.setSystemTime(Date.parse('2027-07-01T04:00:00Z')); // midnight
    expect((await d.sync()).status).toBe(410);
    await night();
    expect(await ask(d, 'summary')).toMatchObject({ records: { all: 0 }, stored: { rows: 1 } }); // the note that it ran
  });

  it('stopped halfway, at any moment, it is finished by the next one', async () => {
    const w = world();
    const start = async (...done) => {
      const d = w.device();
      for (const week of done) { d.doc = addAttempt(d.doc, week, { at: w.now, score: 5, total: 10 }); await d.sync(); }
      return d;
    };
    const idOf = (d) => d.pass.split('.')[0];
    // Everything there can be to clean up: old copies, unused codes, keys nobody has
    // any more, a deletion that was cut off, and someone from last semester.
    const steady = await start(1, 2);
    await steady.call('key');
    const [here, there] = [await start(1), await start(2)];
    const living = [steady, here, there].map(idOf);
    await here.invite(there);
    const leaver = await start(3);
    await leaver.call('key');
    for (let n = 0; n < 33; n += 1) {
      w.now += DAY;
      for (const d of [steady, here]) { d.doc = addAttempt(d.doc, 1 + (n % 11), { at: w.now, score: 5, total: 10 }); await d.sync(); }
      if (n % 11 === 0) await steady.call('pair');
    }
    await steady.call('key', { replace: true });
    const { store } = w;
    const { value: record } = await store.get(`acct/${idOf(steady)}`);
    await store.set(`acct/${idOf(leaver)}`, { v: 1, id: idOf(leaver), gone: w.now });
    await store.set('acct/last-semester', { ...record, id: 'last-semester', docs: { FA2026: 'sealed' }, sessions: {} });
    for (const id of [idOf(leaver), 'last-semester']) {
      await store.set(`snap/${id}/${TERM}/2027-03-01`, 'sealed');
      await store.set(`key/${nonce()}`, { acct: id, k: 'sealed', made: T0 });
    }
    const before = [...store.rows];

    const nightWith = async (rows, steps) => {
      const copy = memoryStore();
      for (const [key, row] of rows) copy.rows.set(key, row);
      let n = 0;
      const op = (name) => async (...a) => { n += 1; if (n > steps) throw new Error('stopped'); return copy[name](...a); };
      const night = createApi({ store: { get: op('get'), set: op('set'), delete: op('delete'), list: op('list') }, term: TERM });
      return { night, copy, steps: () => n };
    };
    const contents = (copy) => Object.fromEntries([...copy.rows].map(([key, row]) => [key, row.json]));
    const twoNights = async (steps) => {
      const first = await nightWith(before, steps);
      const stopped = await first.night.tidy({ now: w.now }).then(() => false, () => true);
      const second = await nightWith([...first.copy.rows], Infinity);
      await second.night.tidy({ now: w.now + DAY });
      return { stopped, steps: first.steps(), left: contents(second.copy) };
    };

    const whole = await twoNights(Infinity);
    expect(whole.stopped).toBe(false);
    const oldest = new Date(w.now + DAY - 30 * DAY).toISOString().slice(0, 10);
    const expected = [
      ...living.map((id) => `acct/${id}`), `acct/${idOf(leaver)}`, `key/${record.key.tag}`,
      ...before.map(([key]) => key).filter((key) => living.some((id) => key.startsWith(`snap/${id}/`)) && key.split('/')[3] > oldest),
    ];
    expect(Object.keys(whole.left).sort()).toEqual(expected.sort());
    for (let steps = 0; steps < whole.steps; steps += 1) {
      const { stopped, left } = await twoNights(steps);
      expect(stopped).toBe(true);
      expect(left, `stopped after ${steps} steps`).toEqual(whole.left);
    }
  });
});
