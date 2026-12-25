import { describe, it, expect } from 'vitest';
import { memoryStore } from '../../server/store-memory.js';
import { addAttempt, clearReview, emptyDoc, isEmpty, noteOf, progressOf, queuedIds, recordAnswer, setNote } from '../../src/assets/js/doc.js';
import { T0, TERM, world } from './server-kit.js';

const DAY = 86_400_000;
const finish = (doc, week, score = 9, at = T0 + week * 1000) => addAttempt(doc, week, { at, score, total: 10 });
const weeks = (d) => Object.keys(progressOf(d.doc));
const kinds = (w) => [...w.store.rows.keys()].map((k) => k.split('/')[0]).sort();
// A device with these weeks finished and saved.
async function student(w, ...done) {
  const d = w.device();
  for (const week of done) d.doc = finish(d.doc, week);
  await d.sync();
  return d;
}
// What the server holds for a device, not what the device would send again.
async function kept(d) {
  d.wipeStorage();
  await d.sync();
  return weeks(d);
}

describe('saving', () => {
  it('someone looking around leaves no trace', async () => {
    const w = world();
    const d = w.device();
    expect(await d.sync()).toMatchObject({ status: 200, doc: null, record: null });
    expect(d.cookie).toBeNull();
    expect(w.store.rows.size).toBe(0);
  });

  it('the first real progress creates a record and a long-lived cookie scripts cannot read', async () => {
    const w = world();
    const d = w.device();
    d.doc = finish(d.doc, 1);
    const r = await d.sync();
    expect(r).toMatchObject({ status: 200, record: { devices: 1, key: null } });
    expect(d.setCookie).toMatch(/^__Host-pal=[\w-]+\.[\w-]+; Path=\/; Max-Age=34560000; HttpOnly; SameSite=Lax; Secure$/);
  });

  it('a device whose storage was wiped gets everything back without doing anything', async () => {
    const w = world();
    const d = await student(w, 1, 2);
    d.doc = setNote(d.doc, 'w01-q01', 'cost leadership is not low price', T0 + 5000);
    await d.sync();
    d.wipeStorage();
    expect(isEmpty(d.doc)).toBe(true);
    w.now += 8 * DAY;
    await d.sync();
    expect(weeks(d)).toEqual(['1', '2']);
    expect(noteOf(d.doc, 'w01-q01')).toBe('cost leadership is not low price');
  });

  it('a device whose cookie is gone stays on its record, next to the others', async () => {
    const w = world();
    const [phone, laptop] = [await student(w, 1), w.device()];
    await phone.invite(laptop);
    phone.wipeCookie();
    phone.doc = finish(phone.doc, 2);
    expect((await phone.sync()).record.devices).toBe(2);
    expect(phone.cookie).toBe(`__Host-pal=${phone.pass}`); // and gets a new one
    expect(await kept(laptop)).toEqual(['1', '2']);
  });

  it('the cookie comes when it is missing or somebody else\'s, and once a day, but not with every answer', async () => {
    const w = world();
    const [d, other] = [await student(w, 1), await student(w, 2)];
    const comes = async () => { await d.sync(); return Boolean(d.setCookie); };
    expect(await comes()).toBe(false); // an answer that is late would bring it back to a device in other hands
    d.doc = finish(d.doc, 3);
    expect(await comes()).toBe(false);
    d.wipeCookie();
    expect(await comes()).toBe(true);
    d.cookie = other.cookie;
    expect(await comes()).toBe(true);
    expect(d.cookie).toBe(`__Host-pal=${d.pass}`);
    w.now += DAY;
    expect([await comes(), await comes()]).toEqual([true, false]);
  });

  it('two devices saving at the same moment both survive', async () => {
    const w = world();
    const phone = await student(w, 1);
    const laptop = w.device();
    await phone.invite(laptop);
    phone.doc = finish(phone.doc, 2);
    laptop.doc = finish(laptop.doc, 3);
    const both = await Promise.all([phone.sync(), laptop.sync()]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await kept(phone)).toEqual(['1', '2', '3']);
  });

  it('writes nothing when nothing changed', async () => {
    const w = world();
    const d = await student(w, 1);
    const before = JSON.stringify([...w.store.rows]);
    await d.sync();
    expect(JSON.stringify([...w.store.rows])).toBe(before);
  });

  it('a cookie the server no longer knows starts a fresh record rather than failing', async () => {
    const w = world();
    const d = w.device();
    d.doc = finish(d.doc, 1);
    d.pass = 'AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
    d.cookie = `__Host-pal=${d.pass}`;
    expect((await d.sync()).status).toBe(200);
    expect(await kept(d)).toEqual(['1']);
  });

  // Whatever was cleared, and whatever a clock said when that was done.
  it('connecting two devices never takes work away from either', async () => {
    const miss = (doc, id, at) => recordAnswer(doc, id, { correct: false, pick: 'A', mode: 'week' }, at);
    const queued = (doc) => queuedIds(doc).sort();
    for (const [clears, ahead] of [['phone', 0], ['laptop', 0], ['phone', 400 * DAY], ['laptop', 400 * DAY]]) {
      const w = world();
      const [phone, laptop] = [await student(w, 1, 2), await student(w, 3)];
      phone.doc = miss(phone.doc, 'w01-q01', T0);
      laptop.doc = miss(laptop.doc, 'w03-q01', T0);
      const it = clears === 'phone' ? phone : laptop;
      it.doc = clearReview(it.doc, T0 + ahead + 5000);
      await phone.sync();
      await laptop.sync();
      w.now += 60_000;
      await phone.invite(laptop);
      await phone.sync();
      for (const d of [phone, laptop]) {
        expect(await kept(d), clears).toEqual(['1', '2', '3']);
        expect(queued(d.doc), clears).toEqual([clears === 'phone' ? 'w03-q01' : 'w01-q01']);
      }
    }
  });
});

describe('copies', () => {
  it('one is kept from before each day\'s first change', async () => {
    const w = world();
    const d = await student(w, 1);
    expect((await d.call('copies')).copies).toEqual([]);
    w.now += DAY;
    d.doc = finish(d.doc, 2);
    await d.sync();
    d.doc = finish(d.doc, 3);
    await d.sync();
    expect((await d.call('copies')).copies).toEqual(['2027-02-03']);
    const { doc } = await d.call('copies', { copy: '2027-02-03' });
    expect(Object.keys(doc.done)).toEqual(['1']);
  });

  it('nobody else can read them', async () => {
    const w = world();
    const d = await student(w, 1);
    const id = d.pass.split('.')[0];
    w.now += DAY;
    d.doc = finish(d.doc, 2);
    await d.sync();
    const other = await student(w, 5);
    expect((await other.call('copies')).copies).toEqual([]);
    for (const copy of [`../${id}/${TERM}/2027-02-03`, '2027-02-03', '', null, 7]) {
      expect((await other.call('copies', { copy })).status, String(copy)).toBe(404);
    }
    expect((await w.device().call('copies')).status).toBe(401);
  });
});

describe('what is stored', () => {
  // The completion record that a student hands in has the minute of every result.
  it('of when a student was here only the day is known, by the calendar of the class', async () => {
    const w = world();
    w.now = Date.parse('2027-02-03T03:12:34.567Z'); // Tuesday evening in New York
    const d = await student(w, 1);
    await d.call('key');
    const phone = w.device();
    await d.invite(phone);
    d.doc = finish(d.doc, 2);
    await d.sync();
    await student(w, 5).then((other) => other.call('erase', { confirm: true }));
    expect([...w.store.rows.keys()].filter((key) => key.startsWith('snap/')).map((key) => key.split('/').at(-1))).toEqual(['2027-02-02']);
    const numbers = JSON.stringify([...w.store.rows.values()].map((row) => JSON.parse(row.json))).match(/\b1\d{12}\b/g).map(Number);
    expect(new Set(numbers)).toEqual(new Set([Date.parse('2027-02-02')]));
  });

  it('nothing about the student or their work can be read from the storage', async () => {
    const w = world();
    const d = w.device();
    d.doc = setNote(recordAnswer(finish(d.doc, 1), 'w01-q03', { correct: false, pick: 'B', mode: 'week' }, T0), 'w01-q03', 'My name is Jordan', T0);
    await d.sync();
    const { key } = await d.call('key');
    const { code } = await d.call('pair');
    const all = JSON.stringify([...w.store.rows]);
    for (const secret of ['Jordan', 'w01-q03', 'score', d.pass.split('.')[1], key, code, '10.0.0.1']) {
      expect(all.includes(secret), secret).toBe(false);
    }
    // The minute in which a code ends, but not whose it is.
    const pairing = [...w.store.rows].filter(([name]) => name.startsWith('pair/')).map(([, row]) => JSON.parse(row.json));
    expect(pairing).toEqual([{ box: expect.any(String), until: w.now + 15 * 60_000 }]);
  });

  it('a record can\'t be opened by moving pieces of storage around', async () => {
    const w = world();
    const [a, b] = [await student(w, 1), await student(w, 2)];
    const row = (d) => `acct/${d.pass.split('.')[0]}`;
    const [ra, rb] = [(await w.store.get(row(a))).value, (await w.store.get(row(b))).value];
    // b's session, b's cookie, a's progress.
    await w.store.set(row(b), { ...rb, docs: ra.docs });
    b.wipeStorage();
    expect((await b.sync()).status).toBe(500);
    expect(weeks(b)).toEqual([]);
  });
});

describe('connecting another device', () => {
  it('a short code does it once, for 15 minutes, however it is typed', async () => {
    const w = world();
    const [a, b, c] = [await student(w, 1), w.device(), w.device()];
    const { code } = await a.call('pair');
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    const typed = ` ${code.slice(0, 4)}-${code.slice(4).toLowerCase()}`.replaceAll('0', 'o').replaceAll('1', 'l');
    expect(await b.join(typed)).toMatchObject({ status: 200, record: { devices: 2 } });
    expect(weeks(b)).toEqual(['1']);
    expect((await c.join(code)).error).toBe('wrong-code');
    const late = (await a.call('pair')).code;
    w.now += 16 * 60_000;
    expect((await c.join(late)).error).toBe('wrong-code');
    for (const junk of ['', 'x', null, {}, 'A'.repeat(500)]) expect((await c.join(junk)).error).toBe('wrong-code');
  });

  it('brings together what each device had before', async () => {
    const w = world();
    const [phone, laptop] = [await student(w, 1), await student(w, 2)];
    laptop.doc = finish(laptop.doc, 3); // not saved yet
    await phone.invite(laptop);
    expect(weeks(laptop)).toEqual(['1', '2', '3']);
    expect(await kept(phone)).toEqual(['1', '2', '3']);
  });

  it('every other device of a combined record follows it', async () => {
    const w = world();
    const [home, phone, tablet] = [await student(w, 1), await student(w, 2), w.device()];
    await phone.invite(tablet);
    await home.invite(phone);
    tablet.doc = finish(tablet.doc, 3);
    expect((await tablet.sync()).status).toBe(200);
    expect(weeks(tablet)).toEqual(['1', '2', '3']);
    const cookie = tablet.cookie;
    await tablet.sync();
    expect(tablet.cookie).toBe(cookie); // settled on the new record
    expect(cookie.split('.')[0]).toBe(home.cookie.split('.')[0]);
    expect(await kept(home)).toEqual(['1', '2', '3']);
  });

  // A world where something can be made to happen right after a record is written.
  function interruptible() {
    const base = memoryStore();
    let after = null;
    const w = world({
      store: {
        ...base,
        async set(key, ...rest) {
          const ok = await base.set(key, ...rest);
          if (after?.key === key) { const { run } = after; after = null; await run(); }
          return ok;
        },
      },
    });
    w.afterWriteTo = (d, run) => { after = { key: `acct/${d.pass.split('.')[0]}`, run }; };
    return w;
  }

  it('progress saved to a record at the very moment it is combined comes along', async () => {
    const w = interruptible();
    const [home, phone, tablet] = [await student(w, 1), await student(w, 2), w.device()];
    await phone.invite(tablet);
    w.afterWriteTo(home, async () => { // the phone's progress has been copied over; now the tablet saves to the old record
      tablet.doc = finish(tablet.doc, 3);
      expect((await tablet.sync()).status).toBe(200);
    });
    expect((await home.invite(phone)).status).toBe(200);
    expect(await kept(home)).toEqual(['1', '2', '3']);
  });

  it('two devices of one record joining two others at the same moment end up together', async () => {
    const w = interruptible();
    const [home, phone, tablet, work] = [await student(w, 1), await student(w, 2), w.device(), await student(w, 4)];
    await phone.invite(tablet);
    w.afterWriteTo(home, () => work.invite(tablet));
    expect((await home.invite(phone)).status).toBe(200);
    for (const d of [home, phone, tablet, work]) expect(await kept(d)).toEqual(['1', '2', '4']);
  });

  it('an answer that never arrived leaves the device properly connected', async () => {
    const w = world();
    const [home, phone] = [await student(w, 1), await student(w, 2)];
    const before = { cookie: phone.cookie, pass: phone.pass };
    await home.invite(phone);
    Object.assign(phone, before); // the record moved, but the answer got lost on the way
    expect(await kept(phone)).toEqual(['1', '2']);
    expect(phone.cookie.split('.')[0]).toBe(home.cookie.split('.')[0]);
  });

  it('someone else\'s progress that was on the device stays theirs', async () => {
    const w = world();
    const [mine, shared] = [await student(w, 1), await student(w, 2)];
    const theirs = { cookie: shared.cookie, pass: shared.pass };
    shared.wipeStorage(); // the page has set it aside
    expect((await mine.invite(shared, { fresh: true })).status).toBe(200);
    expect(await kept(shared)).toEqual(['1']);
    expect(await kept(mine)).toEqual(['1']);
    Object.assign(shared, theirs);
    expect(await kept(shared)).toEqual(['2']);
  });

  // A browser that has cleared its storage may still have the cookie of the last student.
  it('nothing is combined, deleted or shown because of a cookie alone, before the page has shown what it opens', async () => {
    const w = world();
    const [mine, theirs] = [await student(w, 1), await student(w, 2)];
    const { key } = await mine.call('key');
    const { code } = await mine.call('pair');
    const laptop = w.device();
    laptop.cookie = theirs.cookie;
    const before = JSON.stringify([...w.store.rows]);
    for (const [path, body] of [['join', { code }], ['join', { code: key }], ['pair'], ['key'], ['key', { replace: true }], ['copies'], ['leave'], ['leave', { others: true }], ['erase', { confirm: true }]]) {
      expect(await laptop.call(path, body), path).toMatchObject({ status: 409, error: 'look-first' });
    }
    expect(JSON.stringify([...w.store.rows])).toBe(before);
    expect(laptop.cookie).toBe(theirs.cookie);
    // Then it looks, and the student says whose that is. The code is still good.
    await laptop.sync();
    expect(weeks(laptop)).toEqual(['2']);
    expect((await laptop.join(code)).status).toBe(200);
    expect(weeks(laptop)).toEqual(['1', '2']);
  });

  it('a page that knows whose it is never ends up with another student because of the cookie', async () => {
    const w = world();
    const [mine, laptop, theirs] = [await student(w, 1), w.device(), await student(w, 2)];
    await mine.invite(laptop);
    laptop.doc = finish(laptop.doc, 3);
    laptop.cookie = theirs.cookie;
    await mine.call('leave', { others: true });
    expect(await laptop.sync()).toMatchObject({ status: 401, error: 'disconnected' });
    expect(await kept(theirs)).toEqual(['2']);
    // Nor if the server has lost the record.
    w.store.rows.delete(`acct/${laptop.pass.split('.')[0]}`);
    laptop.cookie = theirs.cookie;
    expect((await laptop.sync()).status).toBe(200);
    expect(await kept(theirs)).toEqual(['2']);
    expect(await kept(laptop)).toEqual(['1', '3']);
  });

  it('nor does one that has looked before and found nothing, unless it brought the cookie itself', async () => {
    const w = world();
    const [theirs, deleted, d] = [await student(w, 1), await student(w, 4), w.device()];
    await deleted.call('erase', { confirm: true });
    const saves = () => d.send('sync', { doc: d.doc, looked: true });
    d.doc = finish(d.doc, 2);
    d.cookie = theirs.cookie; // from a page of somebody else's that is still open
    expect((await saves()).status).toBe(200);
    expect([weeks(d), await kept(theirs)]).toEqual([['2'], ['1']]);
    // The answer to its own first save, which came too late for the page: the same record.
    const { pass } = d;
    d.pass = null;
    d.doc = finish(d.doc, 3);
    await saves();
    expect([d.pass, await kept(d)]).toEqual([pass, ['2', '3']]);
    // Likewise after a crash, when the browser has forgotten the last minute.
    d.wipeStorage();
    d.doc = finish(d.doc, 2);
    await saves();
    expect([d.pass, weeks(d)]).toEqual([pass, ['2', '3']]);
    // What somebody else has deleted is nothing to ask this student about.
    d.wipeStorage();
    d.doc = finish(d.doc, 5);
    d.cookie = `__Host-pal=${deleted.pass}`;
    expect((await saves()).status).toBe(200);
    expect(await kept(d)).toEqual(['5']);
  });

  it('connecting to the record a device is already on changes nothing', async () => {
    const w = world();
    const a = await student(w, 1);
    const { cookie } = a;
    expect(await a.invite(a)).toMatchObject({ status: 200, record: { devices: 1 } });
    expect(a.cookie).toBe(cookie);
  });
});

describe('the recovery key', () => {
  it('brings everything back after a total loss, and is the same each time it is shown', async () => {
    const w = world();
    const a = await student(w, 1);
    expect((await a.sync()).record.key).toBe(null);
    const { key, name } = await a.call('key');
    expect(key).toMatch(/^[0-9A-HJKMNP-TV-Z]{20}$/);
    expect(name).toMatch(/^[0-9a-f]{12}$/);
    expect(await a.call('key')).toMatchObject({ key, name });
    expect((await a.sync()).record.key).toBe(name);
    a.wipeEverything();
    await a.join(key.match(/.{4}/g).join(' ').toLowerCase());
    expect(weeks(a)).toEqual(['1']);
    expect((await a.call('key')).key).toBe(key);
  });

  it('counts as kept once a device was connected with it, and a new one does not', async () => {
    const w = world();
    const a = await student(w, 1);
    const { key, name } = await a.call('key');
    expect((await a.sync()).doc.keys).toEqual({});
    const b = w.device();
    await a.invite(b); // with a code from the other device
    expect((await b.sync()).doc.keys).toEqual({});
    for (const c of [w.device(), await student(w, 2)]) {
      const { doc, record } = await c.join(key);
      expect([Object.keys(doc.keys), record.key]).toEqual([[name], name]);
    }
    const stored = () => [...w.store.rows].filter(([row]) => row.startsWith('acct/')).map(([, row]) => JSON.parse(row.json).docs);
    const was = stored();
    await w.device().join(key);
    expect(stored()).toEqual(was); // it is known already, so nothing is written
    const { name: next } = await a.call('key', { replace: true });
    const { doc, record } = await a.sync();
    expect([Object.keys(doc.keys), record.key]).toEqual([[name], next]);
  });

  it('still works after its record was combined into another', async () => {
    const w = world();
    const [a, b] = [await student(w, 1), await student(w, 2)];
    const [ka, kb] = [(await a.call('key')).key, (await b.call('key')).key];
    await a.invite(b);
    for (const key of [ka, kb]) {
      const c = w.device();
      await c.join(key);
      expect(weeks(c)).toEqual(['1', '2']);
    }
  });

  it('once replaced, every earlier one stops working', async () => {
    const w = world();
    const [a, b] = [await student(w, 1), await student(w, 2)];
    const old = [(await a.call('key')).key, (await b.call('key')).key];
    await a.invite(b);
    const { key } = await a.call('key', { replace: true });
    for (const k of old) expect((await w.device().join(k)).error).toBe('wrong-code');
    expect((await w.device().join(key)).status).toBe(200);
  });

  it('two devices asking for one at the same moment get the same key', async () => {
    const w = world();
    const [a, b] = [await student(w, 1), w.device()];
    await a.invite(b);
    const [x, y] = await Promise.all([a.call('key'), b.call('key')]);
    expect(x.key).toBe(y.key);
    expect((await w.device().join(x.key)).status).toBe(200);
    expect(kinds(w).filter((k) => k === 'key').length).toBe(1);
  });

  it('needs a record, like a pairing code', async () => {
    const w = world();
    expect((await w.device().call('pair')).status).toBe(401);
    expect((await w.device().call('key')).status).toBe(401);
  });
});

describe('leaving', () => {
  it('disconnecting ends this device\'s session, and a copy of its pass is worthless', async () => {
    const w = world();
    const [a, b] = [await student(w, 1), w.device()];
    await a.invite(b);
    const stolen = { cookie: a.cookie, pass: a.pass };
    await a.call('leave');
    expect(a).toMatchObject({ cookie: null, pass: null });
    Object.assign(a, stolen);
    expect(await a.sync()).toMatchObject({ status: 401, error: 'disconnected' });
    expect((await b.sync()).record.devices).toBe(1);
  });

  it('a disconnected device is told so instead of quietly starting a record of its own', async () => {
    const w = world();
    const [a, b] = [await student(w, 1), w.device()];
    await a.invite(b);
    await a.call('leave', { others: true });
    b.doc = finish(b.doc, 2);
    expect(await b.sync()).toMatchObject({ status: 401, error: 'disconnected' });
    expect(w.store.rows.size).toBe(1);
    // Two ways on: connect again, bringing what was done since...
    expect((await a.invite(b)).status).toBe(200);
    expect(await kept(a)).toEqual(['1', '2']);
    // ...or go separate ways.
    await a.call('leave', { others: true });
    b.doc = finish(b.doc, 3);
    await b.call('leave');
    expect((await b.sync()).status).toBe(200);
    expect(await kept(a)).toEqual(['1', '2']);
    expect(await kept(b)).toEqual(['1', '2', '3']);
  });

  it('disconnecting the others reaches devices that came with a combined record', async () => {
    const w = world();
    const [home, phone, lost] = [await student(w, 1), await student(w, 2), w.device()];
    await phone.invite(lost); // connected to the phone's record, never seen since
    await home.invite(phone);
    expect(await phone.call('leave', { others: true })).toMatchObject({ status: 200, record: { devices: 1 } });
    for (const d of [lost, home]) expect(await d.sync()).toMatchObject({ status: 401, error: 'disconnected' });
    expect(await kept(phone)).toEqual(['1', '2']);
  });

  it('erasing removes everything, and other devices are told instead of uploading it again', async () => {
    const w = world();
    const [a, b, c] = [await student(w, 1), await student(w, 2), w.device()];
    await b.invite(c);
    w.now += DAY;
    b.doc = finish(b.doc, 3);
    await b.sync();
    const keys = [(await a.call('key')).key, (await b.call('key')).key];
    await a.invite(b);
    expect((await a.call('erase')).status).toBe(400);
    expect((await a.call('erase', { confirm: true })).status).toBe(200);
    expect(a.cookie).toBeNull();
    for (const d of [b, c]) expect(await d.sync()).toMatchObject({ status: 410, error: 'erased' });
    for (const key of keys) expect((await w.device().join(key)).error).toBe('wrong-code');
    for (const [, row] of w.store.rows) expect(JSON.parse(row.json)).toEqual({ v: 1, id: expect.any(String), gone: Date.parse('2027-02-03') });
    expect(w.store.rows.size).toBe(2);
    // The way on from there: let go of the erased record, then start over.
    await b.call('leave');
    expect((await b.sync()).status).toBe(200);
  });
});

describe('the front door', () => {
  it('refuses other sites, other formats, junk and oversized bodies', async () => {
    const w = world();
    const d = w.device();
    expect((await d.call('sync', {}, { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await d.call('sync', {}, { headers: { 'sec-fetch-site': 'same-site' } })).status).toBe(403);
    expect((await d.call('sync', {}, { headers: { 'sec-fetch-site': '', origin: 'https://evil.example' } })).status).toBe(403);
    expect((await d.call('sync', {}, { headers: { 'sec-fetch-site': '', origin: 'https://pal.example' } })).status).toBe(200);
    expect((await d.call('sync', {}, { headers: { 'sec-fetch-site': '' } })).status).toBe(403);
    expect((await d.call('sync', {}, { headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    expect((await d.call('sync', { doc: { v: 9 } })).error).toBe('bad-document');
    expect((await d.call('sync', { doc: { ...emptyDoc('FA2026') } })).error).toBe('other-term');
    expect((await d.call('sync', { x: 'x'.repeat(600_000) })).status).toBe(413);
    expect((await d.call('nope')).status).toBe(404);
    expect((await d.call('sync', {}, { method: 'GET' })).status).toBe(404);
  });

  it('health says whether storage answers', async () => {
    const w = world();
    expect(await w.device().call('health', {}, { method: 'GET' })).toMatchObject({ status: 200, ok: true, term: TERM });
    w.store.get = async () => { throw new Error('down'); };
    expect(await w.device().call('health', {}, { method: 'GET' })).toMatchObject({ status: 503, ok: false });
  });

  it('a class of 80 on one campus address all start, connect a phone and get a key', async () => {
    const w = world();
    await Promise.all(Array.from({ length: 80 }, async () => {
      const [d, phone] = [w.device(), w.device()];
      d.doc = finish(d.doc, 1);
      expect((await d.sync()).status).toBe(200);
      expect((await d.invite(phone)).status).toBe(200);
      expect((await d.call('key')).status).toBe(200);
    }));
  });

  it('but endless guessing at codes from one address is stopped', async () => {
    const w = world();
    const d = w.device();
    let last;
    for (let i = 0; i < 320; i += 1) last = await d.join('AAAAAAAA');
    expect(last).toMatchObject({ status: 429, error: 'too-many' });
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0);
    w.now += 3_600_000;
    expect((await d.join('AAAAAAAA')).status).toBe(400);
  });
});

it('a record has room for many semesters, but not without end', async () => {
  const w = world();
  const d = await student(w, 1);
  const long = (n) => Array.from({ length: 60 }, (_, i) => i).reduce((doc, i) => setNote(doc, `w0${n}-q${String(i + 1).padStart(2, '0')}`, `${n}`.repeat(6000), T0), emptyDoc(TERM));
  let last;
  for (const n of [1, 2, 3]) last = await d.call('sync', { doc: long(n) });
  expect(last).toMatchObject({ status: 413, error: 'too-large' });
  expect(await kept(d)).toEqual(['1']); // and what is there stays, with the way to it
  expect((await d.call('sync', { doc: finish(emptyDoc(TERM), 2) })).status).toBe(200);
});

it('a device just connected is let in, however many there were today', async () => {
  const w = world();
  const d = await student(w, 1);
  let latest;
  for (let i = 0; i < 30; i += 1) { latest = w.device(); await d.invite(latest); } // eslint-disable-line no-await-in-loop
  expect((await latest.sync()).status).toBe(200);
  expect((await latest.sync()).record.devices).toBe(24);
});

describe('housekeeping', () => {
  it('forgets used-up codes, old copies and last semester', async () => {
    const w = world();
    const d = await student(w, 1);
    const { key } = await d.call('key');
    await d.call('pair');
    w.now += DAY;
    d.doc = finish(d.doc, 2);
    await d.sync();
    expect(kinds(w)).toEqual(['acct', 'key', 'pair', 'snap']);
    await w.api.tidy();
    expect(kinds(w)).toEqual(['acct', 'key', 'snap']);
    w.now += 40 * DAY;
    await w.api.tidy();
    expect(kinds(w)).toEqual(['acct', 'key']);
    expect((await w.device().join(key)).status).toBe(200);

    const next = world({ store: w.store, term: 'FA2099' });
    next.now = w.now + DAY;
    await next.api.tidy();
    expect(kinds(w)).toEqual(['acct', 'key']); // still a record, no longer any of last semester's progress
    expect(JSON.parse(w.store.rows.get(kinds(w) && [...w.store.rows.keys()].find((k) => k.startsWith('acct/'))).json).docs).toEqual({});
    next.now += 60 * DAY;
    await next.api.tidy();
    await next.api.tidy();
    expect(kinds(w)).toEqual([]);
  });

  it('leaves combined records and their keys alone', async () => {
    const w = world();
    const [a, b, c] = [await student(w, 1), await student(w, 2), w.device()];
    const { key } = await b.call('key');
    await b.invite(c);
    await a.invite(b);
    w.now += 50 * DAY;
    await w.api.tidy();
    expect(await kept(c)).toEqual(['1', '2']);
    const d = w.device();
    await d.join(key);
    expect(weeks(d)).toEqual(['1', '2']);
  });

  it('finishes an erase that was cut off halfway', async () => {
    const w = world();
    const [a, b] = [await student(w, 1), await student(w, 2)];
    await b.call('key');
    w.now += DAY;
    b.doc = finish(b.doc, 3);
    await b.sync();
    await a.invite(b);
    const del = w.store.delete;
    w.store.delete = async () => { throw new Error('connection lost'); };
    a.doc = finish(a.doc, 4);
    await a.sync();
    await a.call('key');
    expect((await a.call('erase', { confirm: true })).status).toBe(500);
    w.store.delete = del;
    w.now += 2 * DAY;
    await w.api.tidy();
    expect(kinds(w)).toEqual(['acct', 'acct']);
    for (const [, row] of w.store.rows) expect(JSON.parse(row.json).gone).toBeGreaterThan(0);
  });

  // The host's lists can be a minute behind.
  it('a record that a list does not show yet loses nothing in the nightly run', async () => {
    const store = memoryStore();
    let hidden = null;
    const w = world({ store: { ...store, list: async (prefix) => (await store.list(prefix)).filter((key) => key !== hidden) } });
    const [phone, laptop] = [await student(w, 1), await student(w, 2)];
    const { key } = await phone.call('key');
    const { pass } = laptop;
    await phone.invite(laptop);
    w.now += 2 * DAY;
    phone.doc = finish(phone.doc, 3);
    await phone.sync();
    hidden = `acct/${phone.pass.split('.')[0]}`;
    await w.api.tidy();

    Object.assign(laptop, { pass, cookie: null }); // it never heard that its record was combined
    expect((await laptop.sync()).status).toBe(200);
    expect((await phone.call('copies')).copies.length).toBeGreaterThan(0);
    const newPhone = w.device();
    expect((await newPhone.join(key)).status).toBe(200);
    expect(weeks(newPhone)).toEqual(['1', '2', '3']);
  });

  it('a device that was forgotten in a drawer does not bring back what was deleted', async () => {
    const w = world();
    const [phone, laptop] = [await student(w, 1), w.device()];
    await phone.invite(laptop);
    await phone.call('erase', { confirm: true });
    w.now += 100 * DAY;
    await w.api.tidy();
    expect(await laptop.sync()).toMatchObject({ status: 410, error: 'erased' });
    expect(kinds(w)).toEqual(['acct']); // the empty marker
    w.now += 301 * DAY; // by now no browser has a pass from then
    await w.api.tidy();
    expect(kinds(w)).toEqual([]);
  });

  it('after the promised date everything is gone and saving stops', async () => {
    const w = world({ forgetAfter: T0 + 30 * DAY });
    const d = await student(w, 1);
    await d.call('key');
    for (const key of [`feedback/${TERM}/x`, `stats/${TERM}/week-1/0`]) await w.store.set(key, {}); // feedback.js, stats.js
    w.now += 29 * DAY;
    await w.api.tidy();
    expect((await d.sync()).status).toBe(200);
    expect(kinds(w)).toEqual(expect.arrayContaining(['feedback', 'stats']));
    w.now += 2 * DAY;
    await w.api.tidy();
    expect(w.store.rows.size).toBe(0);
    expect(await d.sync()).toMatchObject({ status: 410, error: 'term-over' });
    expect(w.store.rows.size).toBe(0);
  });
});

it('with records turned off, no progress is taken in, and the rest goes on', async () => {
  const w = world({ withRecords: false, routes: { 'POST feedback': async () => new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } }) } });
  const d = w.device();
  d.doc = finish(d.doc, 1);
  expect(await d.sync()).toMatchObject({ status: 404, error: 'not-found' });
  expect(w.store.rows.size).toBe(0);
  expect((await d.call('feedback')).status).toBe(200);
  expect((await d.call('health', {}, { method: 'GET' })).status).toBe(200);
});
