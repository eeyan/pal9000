// What the instructor has for looking after the data: the admin routes, and the
// command line (scripts/pal.js) that uses them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adminRoutes } from '../../server/admin.js';
import { feedbackRoutes } from '../../server/feedback.js';
import { statsRoutes } from '../../server/stats.js';
import { memoryStore } from '../../server/store-memory.js';
import { connect } from '../../scripts/lib/pal-api.js';
import site from '../../src/_data/site.js';
import { addAttempt, progressOf } from '../../src/assets/js/doc.js';
import { T0, TERM, world } from './server-kit.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TOKEN = 'kq7-the-instructors-token-83h';
const HOST_MAX = 6 * 1024 * 1024; // what the host lets through in one answer

const open = (options) => world({ routes: { ...adminRoutes, ...feedbackRoutes, ...statsRoutes }, adminToken: TOKEN, ...options });
const admin = (w, what, body) => w.device().call(`admin/${what}`, body, { headers: { authorization: `Bearer ${TOKEN}` } });
const nonce = () => crypto.randomUUID().replaceAll('-', '');
const contents = (w) => Object.fromEntries([...w.store.rows].map(([key, row]) => [key, JSON.parse(row.json)]));
// What a copy is supposed to hold of it.
const inCopy = (rows) => Object.fromEntries(Object.entries(rows).filter(([key]) => !/^(stats|pair)\//.test(key)));
const weeks = (d) => Object.keys(progressOf(d.doc));

async function finish(w, d, week) {
  d.doc = addAttempt(d.doc, week, { at: w.now, score: 7, total: 10 });
  return d.sync();
}
async function student(w, ...done) {
  const d = w.device();
  for (const week of done) await finish(w, d, week);
  return d;
}

async function takeCopy(w) {
  const rows = [];
  let page = { next: '' };
  while (page.next !== null) {
    page = await admin(w, 'export', { after: page.next });
    expect(page.status).toBe(200);
    expect(JSON.stringify(page).length).toBeLessThan(HOST_MAX * 0.6); // the host may encode it, which adds a third
    rows.push(...page.rows);
  }
  return rows;
}
const putBack = (w, rows, more) => admin(w, 'import', { rows, ...more });

// A few days of a small class, with every kind of row there is.
async function smallClass() {
  const w = open();
  const [phone, laptop] = [await student(w, 1), w.device()];
  await phone.invite(laptop);
  const { key } = await phone.call('key');
  const alone = await student(w, 1);
  const [before, after] = [await student(w, 2), await student(w, 3)];
  await before.invite(after); // two records become one
  const left = await student(w, 1);
  await left.call('erase', { confirm: true });
  for (const week of [2, 3]) {
    w.now += DAY;
    await finish(w, phone, week);
  }
  await alone.call('pair');
  await w.device().call('feedback', { kind: 'site', about: 'idea', text: 'More charts, please.', nonce: nonce() });
  await w.device().call('stats', { week: 1, nonce: nonce(), answers: { 'w01-q01': 'C' }, missed: [] });
  return { w, phone, laptop, key, alone, combined: after, left };
}

describe('the summary', () => {
  it('counts what the instructor wants to know, and names nobody', async () => {
    const w = open();
    // The first and the last in the storage. Neither has used a second device for months.
    const before = (id, created, ...seen) => w.store.set(`acct/${id}`, {
      v: 1, id, created, key: null, sessions: Object.fromEntries(seen.map((at) => [`device-${at}`, { k: 'sealed', seen: at }])), docs: {},
    });
    await before('--first', T0 - 60 * DAY, T0 - 60 * DAY, T0 - 50 * DAY);
    await before('zzz-last', T0 - 40 * DAY, T0 - 40 * DAY, T0 + DAY);
    await student(w, 1); // tried it once, some weeks ago
    w.now += 20 * DAY;
    const [phone, laptop] = [await student(w, 1), w.device()];
    await phone.invite(laptop);
    await phone.call('key');
    w.now += 3 * DAY;
    const [here, there] = [await student(w, 1), await student(w, 2)];
    await here.invite(there);
    await (await student(w, 1)).call('erase', { confirm: true });
    w.now += 2 * HOUR;

    const s = await admin(w, 'summary');
    expect(s.records).toEqual({ all: 5, today: 1, thisWeek: 2, newThisWeek: 2, withKey: 1, onSeveralDevices: 2, combined: 1, deleted: 1 });
    expect(s).toMatchObject({ first: T0 - 60 * DAY, latest: Date.parse('2027-02-25'), tidied: null }); // the day, without the time
    const copy = await takeCopy(w);
    expect(s.stored).toEqual({ rows: copy.length, bytes: copy.reduce((n, [, value]) => n + JSON.stringify(value).length, 0) });
    for (const [key] of copy) for (const id of key.split('/').filter((x) => x.length > 12)) expect(JSON.stringify(s)).not.toContain(id);
  });

  it('works before anyone has used the site', async () => {
    expect(await admin(open(), 'summary')).toMatchObject({ status: 200, records: { all: 0 }, first: null, latest: null, stored: { rows: 0, bytes: 0 } });
  });
});

describe('a copy of everything', () => {
  it('put back into an empty storage it is exactly what was there, and students go on as if nothing had happened', async () => {
    const { w, phone, laptop, key, alone, combined, left } = await smallClass();
    const rows = await takeCopy(w);
    const was = contents(w);
    w.store.rows.clear();
    expect((await phone.call('key')).status).toBe(401); // it really is all gone

    const answer = await putBack(w, rows);
    expect(answer).toMatchObject({ status: 200, same: 0, newer: 0, withdrawn: 0 });
    expect(answer.added.sort()).toEqual(rows.map(([key]) => key));
    expect(contents(w)).toEqual(inCopy(was));
    for (const kind of ['acct', 'key', 'snap', 'feedback']) expect(rows.some(([k]) => k.startsWith(`${kind}/`)), kind).toBe(true);

    for (const d of [phone, laptop, alone, combined]) d.wipeStorage();
    for (const d of [phone, laptop, alone, combined]) expect((await d.sync()).status).toBe(200);
    expect(weeks(laptop)).toEqual(['1', '2', '3']);
    expect(weeks(alone)).toEqual(['1']);
    expect(weeks(combined)).toEqual(['2', '3']);
    expect(await left.sync()).toMatchObject({ status: 410, error: 'erased' });
    const newPhone = w.device();
    expect((await newPhone.join(key)).status).toBe(200);
    expect(weeks(newPhone)).toEqual(['1', '2', '3']);
    expect((await phone.call('copies')).copies.length).toBe(2);
  });

  it('gives away neither class totals that rest on one student nor a pairing code that could be worked out', async () => {
    const { w } = await smallClass();
    const not = Object.entries(contents(w)).filter(([k]) => /^(stats|pair)\//.test(k));
    expect(not.map(([k]) => k.split('/')[0])).toEqual(expect.arrayContaining(['pair', 'stats']));
    const copied = new Set((await takeCopy(w)).map(([k]) => k));
    expect(not.filter(([k]) => copied.has(k))).toEqual([]);
    w.store.rows.clear();
    expect(await putBack(w, not)).toMatchObject({ added: [], withdrawn: not.length }); // nor are they taken from one
    expect(w.store.rows.size).toBe(0);
  });

  it('comes in pages the host lets through, with every row once', async () => {
    const w = open();
    for (let n = 0; n < 230; n += 1) await w.store.set(`snap/${nonce()}/${TERM}/2027-02-03`, 'x'.repeat(40_000 + n));
    const rows = await takeCopy(w);
    expect(rows.map(([k]) => k)).toEqual([...w.store.rows.keys()].sort());
  });

  it('one enormous record does not keep the others out of it, and is named', async () => {
    const w = open();
    await student(w, 1);
    await w.store.set('acct/0-too-large', 'x'.repeat(HOST_MAX));
    await w.store.set('acct/zz-the-last-one', { gone: T0 });
    const page = await admin(w, 'export');
    expect(page).toMatchObject({ status: 200, next: null, tooLarge: ['acct/0-too-large'] });
    expect(page.rows.length).toBe(2);
  });

  it('a student deleting their record while it is made does not break it', async () => {
    const real = memoryStore();
    const w = open({ store: { ...real, list: async (prefix) => ['acct/just-deleted', ...await real.list(prefix)] } });
    await student(w, 1);
    expect((await takeCopy(w)).length).toBe(1);
    expect(await admin(w, 'summary')).toMatchObject({ status: 200, records: { all: 1 } });
  });

  it('is for the instructor only', async () => {
    const { w } = await smallClass();
    for (const what of ['summary', 'export', 'import']) {
      expect((await w.device().call(`admin/${what}`, { rows: [] })).status).toBe(401);
      expect((await w.device().call(`admin/${what}`, { rows: [] }, { headers: { authorization: 'Bearer kq7' } })).status).toBe(401);
    }
    const unset = open({ adminToken: null });
    expect(await admin(unset, 'export')).toMatchObject({ status: 503, error: 'not-configured' });
  });
});

describe('putting a copy back', () => {
  it('never takes a student back to where they were when it was made', async () => {
    const { w, phone, key } = await smallClass();
    const rows = await takeCopy(w);
    w.now += DAY;
    await finish(w, phone, 4);
    const now = contents(w);
    const answer = await putBack(w, rows);
    expect(answer).toMatchObject({ added: [], newer: 1, withdrawn: 0 }); // the record of the one who went on
    expect(answer.same).toBe(rows.length - 1);
    expect(contents(w)).toEqual(now);
    const newPhone = w.device();
    await newPhone.join(key);
    expect(weeks(newPhone)).toEqual(['1', '2', '3', '4']);
  });

  it('fills in what is missing, and only that', async () => {
    const { w, phone, alone } = await smallClass();
    const rows = await takeCopy(w);
    w.now += DAY;
    await finish(w, phone, 4);
    const all = contents(w);
    const lost = `acct/${alone.pass.split('.')[0]}`;
    expect(w.store.rows.delete(lost)).toBe(true);
    expect(await putBack(w, rows)).toMatchObject({ added: [lost], newer: 1 });
    expect(contents(w)).toEqual(all);
    alone.wipeStorage();
    await alone.sync();
    expect(weeks(alone)).toEqual(['1']);
  });

  it('a recovery key that was replaced since does not work again', async () => {
    const { w, phone, key } = await smallClass();
    const rows = await takeCopy(w);
    const { key: newKey } = await phone.call('key', { replace: true });
    expect(await putBack(w, rows)).toMatchObject({ added: [], withdrawn: 1 });
    expect(await w.device().join(key)).toMatchObject({ status: 400, error: 'wrong-code' });
    expect((await w.device().join(newKey)).status).toBe(200);
  });

  it('what a student deleted since stays deleted, with its copies and its key', async () => {
    const { w, phone, laptop, key } = await smallClass();
    const rows = await takeCopy(w);
    await phone.call('erase', { confirm: true });
    const now = contents(w);
    expect(await putBack(w, rows)).toMatchObject({ added: [], newer: 1, withdrawn: 3 }); // the key and two copies
    expect(contents(w)).toEqual(now);
    expect((await laptop.sync()).status).toBe(410);
    expect((await w.device().join(key)).status).toBe(400);
  });

  it('a comparison writes nothing, and tells what putting it back would do', async () => {
    const { w } = await smallClass();
    const rows = await takeCopy(w);
    w.store.rows.clear();
    expect((await putBack(w, rows, { check: true })).added.length).toBe(rows.length);
    expect(w.store.rows.size).toBe(0);
    await putBack(w, rows);
    expect(await putBack(w, rows)).toMatchObject({ added: [], same: rows.length }); // twice does no harm
  });

  it('what is no copy is turned away', async () => {
    const w = open();
    for (const rows of [undefined, { 'acct/x': {} }, [null], ['ab'], [['acct/x']], [[1, {}]]]) {
      expect(await putBack(w, rows)).toMatchObject({ status: 400, error: 'bad-rows' });
    }
    expect(w.store.rows.size).toBe(0);
  });
});

describe('the trial of the storage', () => {
  it('passes when every confirmed change is there, and leaves nothing behind', async () => {
    const w = open();
    expect(await admin(w, 'check')).toMatchObject({ status: 200, changes: 50, lost: 0 });
    expect(w.store.rows.size).toBe(0);
  });

  it('finds a storage that confirms two changes at once and keeps one', async () => {
    const real = memoryStore();
    const careless = {
      ...real,
      async set(key, value, { ifMatch, ifNew } = {}) {
        const there = await real.get(key);
        if (ifNew ? there : there?.etag !== ifMatch) return false;
        await new Promise(setImmediate); // time for someone else to write
        return real.set(key, value);
      },
    };
    expect((await admin(open({ store: careless }), 'check')).lost).toBeGreaterThan(0);
  });
});

// Whoever has the token can take a copy of everything.
it.each([
  [site.origin, true],
  ['https://pal9000.netlify.app', true],
  ['https://deploy-preview-12--pal9000.netlify.app/progress/', true],
  ['http://localhost:8080', true],
  ['http://127.0.0.1:8080', true],
  ['http://pal9000.netlify.app', false],
  ['https://pal9000.netlify.app.example.com', false],
  [`${site.origin}.example.com`, false],
  [site.origin.replace('//', '//deploy-preview-12--'), false],
  ['https://notpal9000.netlify.app', false],
  ['https://localhost.example.com', false],
  ['https://pal9000.netlify.app@example.com', false],
  ['pal9000.netlify.app', false],
])('the token is meant for this site only: %s', (url, ours) => {
  const to = () => connect({ url, token: TOKEN });
  if (ours) expect(to().origin).toBe(new URL(url).origin);
  else expect(to).toThrow(/is not an address of this site|has to start with https|is not a web address/);
});

// The real program, talking to a site on this machine. Starting it takes a while
// when the machine is busy.
describe('the command line', { timeout: 30_000 }, () => {
  let home;
  let w;
  let server;
  let address;

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), 'pal-'));
    server = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const answer = await w.api.handle(new Request(new URL(req.url, address), {
        method: req.method, headers: req.headers, ...(chunks.length && { body: Buffer.concat(chunks) }),
      }), { ip: '10.0.0.9' });
      res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
    });
    await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
    address = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => {
    await new Promise((r) => { server.close(r); server.closeAllConnections(); });
    rmSync(home, { recursive: true });
  });

  async function pal(args, { token = TOKEN } = {}) {
    const env = { PATH: process.env.PATH, HOME: home, ...(token && { PAL_ADMIN_TOKEN: token }) };
    const said = await new Promise((r) => {
      execFile(process.execPath, ['scripts/pal.js', ...args, '--url', address], { env }, (err, out, error) => r({ code: err?.code ?? 0, out, error }));
    });
    if (token) expect(said.out + said.error).not.toContain(token);
    return said;
  }

  it('saves a dated copy that only its owner can read, and brings an empty site back with it', async () => {
    const { w: full, phone } = await smallClass();
    w = full;
    const was = contents(w);
    const { code, out } = await pal(['export']);
    expect(code).toBe(0);
    expect(out).toContain('Class totals are not part of the copy');
    const folder = join(home, 'Backups/pal9000');
    const [name, ...others] = readdirSync(folder);
    expect(others).toEqual([]);
    expect(name).toMatch(new RegExp(String.raw`^pal9000-${TERM}-\d{4}-\d\d-\d\d-\d{6}\.jsonl$`));
    expect(out).toContain(join(folder, name));
    expect(statSync(join(folder, name)).mode & 0o777).toBe(0o600);

    w.store.rows.clear();
    const compared = await pal(['import', join(folder, name)]);
    expect(compared).toMatchObject({ code: 0, out: expect.stringContaining('Nothing was changed') });
    expect(w.store.rows.size).toBe(0);
    const restored = await pal(['import', join(folder, name), '--yes']);
    expect(restored).toMatchObject({ code: 0, out: expect.stringContaining('Put back: 5 records, 1 recovery key, 3 daily copies and 1 message.') });
    expect(contents(w)).toEqual(inCopy(was));
    phone.wipeStorage();
    await phone.sync();
    expect(weeks(phone)).toEqual(['1', '2', '3']);
  });

  it('carries a class with months of copies there and back', async () => {
    w = open();
    for (let n = 0; n < 130; n += 1) await w.store.set(`snap/${nonce()}/${TERM}/2027-02-03`, { box: 'x'.repeat(30_000 + n) });
    const was = contents(w);
    const file = join(home, 'large.jsonl');
    expect((await pal(['export', file])).code).toBe(0);
    w.store.rows.clear();
    expect((await pal(['import', file, '--yes'])).code).toBe(0);
    expect(contents(w)).toEqual(was);
  });

  it('never replaces a copy that exists', async () => {
    w = open();
    const file = join(home, 'mine.jsonl');
    writeFileSync(file, 'last week');
    const { code, error } = await pal(['export', file]);
    expect(code).toBe(1);
    expect(error).toContain('exists already');
    expect(readFileSync(file, 'utf8')).toBe('last week');
    expect(readdirSync(home).filter((f) => f.endsWith('.part'))).toEqual([]);
  });

  it('does not put back a damaged copy, another file or one from another semester', async () => {
    const { w: full } = await smallClass();
    w = full;
    const file = join(home, 'whole.jsonl');
    await pal(['export', file]);
    const text = readFileSync(file, 'utf8');
    w.store.rows.clear();
    const variants = {
      cut: [text.slice(0, -40), 'is damaged'],
      shorter: [`${text.split('\n').slice(0, -2).join('\n')}\n`, 'is damaged'],
      changed: [text.replace('"created":18', '"created":17'), 'is damaged'],
      other: ['{"name":"pal9000"}\n', 'was not made by'],
      empty: ['', 'was not made by'],
      old: [text.replace(`"term":"${TERM}"`, '"term":"FA2026"'), 'is a copy of FA2026'],
    };
    for (const [name, [content, why]] of Object.entries(variants)) {
      const bad = join(home, `${name}.jsonl`);
      writeFileSync(bad, content);
      const { code, error } = await pal(['import', bad, '--yes']);
      expect([name, code, error.trim().split('\n').length]).toEqual([name, 1, 1]);
      expect(error).toContain(why);
    }
    expect(w.store.rows.size).toBe(0);
  });

  it('says which rows could not come along, and brings everything else', async () => {
    const { w: full } = await smallClass();
    w = full;
    const whole = contents(w);
    await w.store.set('acct/too-large-to-send', { box: 'x'.repeat(HOST_MAX) });
    await w.store.set('acct/too-large-to-return', { box: 'x'.repeat(600_000) });
    const file = join(home, 'most.jsonl');
    expect(await pal(['export', file])).toMatchObject({ code: 1, out: expect.stringContaining(file), error: expect.stringContaining('not complete. Too large to be sent: acct/too-large-to-send\n') });
    w.store.rows.clear();
    expect(await pal(['import', file, '--yes'])).toMatchObject({ code: 1, error: expect.stringContaining('Too large to be sent back: acct/too-large-to-return\n') });
    expect(contents(w)).toEqual(inCopy(whole));
  });

  it('does not say that a copy is back when the site has not kept it', async () => {
    const { w: full } = await smallClass();
    w = full;
    const file = join(home, 'unkept.jsonl');
    await pal(['export', file]);
    w = open({ store: { ...memoryStore(), set: async () => true } });
    const { code, out, error } = await pal(['import', file, '--yes']);
    expect(code).toBe(1);
    expect(out).not.toContain('Put back');
    expect(error).toMatch(/^Still missing: 5 records/);
  });

  it('prints the summary as a table', async () => {
    const { w: full } = await smallClass();
    w = full;
    await w.store.set('meta/tidy', { at: Date.parse('2027-02-04T08:30:00Z'), codes: 0, copies: 0, records: 0 });
    const { code, out } = await pal(['summary']);
    expect(code).toBe(0);
    expect(out).toMatch(/^Records {23}3$/m);
    expect(out).toMatch(/^ {2}first one made {14}Tue, Feb 2, 2027$/m);
    expect(out.replaceAll('\u202f', ' ')).toMatch(/^Last nightly clean-up {9}Thu, Feb 4, 2027, 3:30 AM ET$/m);
  });

  it('tells whether the storage can be trusted', async () => {
    w = open();
    expect(await pal(['check'])).toMatchObject({ code: 0, out: expect.stringContaining('kept all of 50 changes') });
    w = open({ store: { ...memoryStore(), set: async () => true } }); // says yes to everything
    expect(await pal(['check'])).toMatchObject({ code: 1, error: expect.stringContaining('50 of 50 changes are gone') });
  });

  it('says in one line what is wrong, without ever showing the token', async () => {
    w = open();
    const lines = {
      'PAL_ADMIN_TOKEN to the site': await pal(['summary'], { token: null }),
      'did not accept the token': await pal(['summary'], { token: 'an-old-token' }),
      'characters in it that no token has': await pal(['summary'], { token: 'pasted twice pasted twice' }),
      'Could not read': await pal(['import', join(home, 'nowhere.jsonl')]),
    };
    for (const [what, { code, out, error }] of Object.entries(lines)) {
      expect(code).toBe(1);
      expect(out).toBe('');
      expect(error).toContain(what);
      expect(error.trim().split('\n').length).toBe(1);
    }
  });
});
