import { describe, it, expect } from 'vitest';
import { addAttempt, isEmpty, progressOf, recordAnswer } from '../../src/assets/js/doc.js';
import { DOC_KEY } from '../../src/assets/js/store.js';
import { browser } from './client-kit.js';
import { T0, world } from './server-kit.js';

const DAY = 86_400_000;
const finish = (week, score = 9) => (doc, now) => addAttempt(doc, week, { at: now, score, total: 10 }, now);
const weeks = (tab) => Object.keys(progressOf(tab.store.doc));
const status = (tab) => tab.sync.state.status;
// A browser with these weeks finished and saved, and one tab open.
async function student(w, ...done) {
  const b = browser(w);
  const tab = b.open();
  for (const week of done) tab.store.update(finish(week));
  await tab.sync.run();
  return { b, tab };
}
// What a browser gets back after its storage was cleared.
async function wiped(b) {
  b.storage.clear();
  const tab = b.open();
  await tab.sync.start();
  return tab;
}

describe('the device\'s own copy', () => {
  it('is there after a reload', () => {
    const b = browser(world());
    b.open().store.update(finish(1));
    expect(weeks(b.open())).toEqual(['1']);
  });

  it('two tabs add to it without overwriting each other', () => {
    const b = browser(world());
    const [x, y] = [b.open(), b.open()];
    x.store.update(finish(1));
    y.store.update(finish(2));
    x.store.update(finish(3));
    y.store.setName('Jordan Rivera');
    x.store.update(finish(4));
    expect(weeks(b.open())).toEqual(['1', '2', '3', '4']);
    expect(b.open().store.name).toBe('Jordan Rivera');
    b.ring(x);
    expect(weeks(y)).toEqual(['1', '2', '3', '4']);
  });

  it('writes that crossed each other are put back together', () => {
    const b = browser(world());
    const [x, y] = [b.open(), b.open()];
    x.store.update(finish(1));
    const early = b.storage.map.get(DOC_KEY);
    y.store.update(finish(2));
    b.storage.map.set(DOC_KEY, early); // x's write landed on top of y's
    y.store.refresh();
    expect(weeks(b.open())).toEqual(['1', '2']);
  });

  it('something unreadable is set aside, not overwritten', () => {
    const b = browser(world());
    b.storage.setItem(DOC_KEY, '{"half a docum');
    const tab = b.open();
    tab.store.update(finish(1));
    expect(b.storage.getItem(`${DOC_KEY}.damaged`)).toBe('{"half a docum');
    expect(weeks(b.open())).toEqual(['1']);
  });

  it('storage cleared while the page is open is written back', () => {
    const b = browser(world());
    const tab = b.open();
    tab.store.update(finish(1));
    b.storage.clear();
    tab.store.update(finish(2));
    expect(weeks(b.open())).toEqual(['1', '2']);
  });

  it('a browser that stores nothing still works, says so, and saves to the server for as long as the page is open', async () => {
    const w = world();
    const b = browser(w);
    b.storage.blocked = true;
    const tab = b.open();
    tab.store.update(finish(1));
    expect(tab.store.kept).toBe(false);
    await tab.sync.run();
    tab.store.update(finish(2));
    await tab.sync.run();
    expect(status(tab)).toBe('saved');
    expect([...w.store.rows.keys()].filter((k) => k.startsWith('acct/')).length).toBe(1);
    // It can't come back by itself, which is why the page asks to keep the key.
    const { key } = await tab.sync.recoveryKey();
    const later = b.open();
    await later.sync.start();
    expect(weeks(later)).toEqual([]);
    await later.sync.connect(key);
    expect(weeks(later)).toEqual(['1', '2']);
  });

  it('a full disk stops nothing: the way back is still there', async () => {
    const { b, tab } = await student(world(), 1);
    b.storage.full = true;
    tab.store.update(finish(2));
    expect(tab.store.kept).toBe(false);
    await tab.sync.run();
    const later = b.open();
    await later.sync.run();
    expect(weeks(later)).toEqual(['1', '2']);
  });

  it('a browser that accepts a write and drops it is not believed, from before the first answer', () => {
    const b = browser(world());
    b.storage.setItem = () => {};
    expect(b.open().store.kept).toBe(false);
  });

  it('looking around leaves nothing behind', () => {
    const b = browser(world());
    expect(b.open().store.kept).toBe(true);
    expect(b.storage.length).toBe(0);
  });
});

describe('saving to the server', () => {
  it('happens by itself a few seconds after an answer', async () => {
    const tab = browser(world()).open();
    await tab.sync.start();
    expect(status(tab)).toBe('none');
    tab.store.update((d, now) => recordAnswer(d, 'w01-q01', { correct: true, mode: 'week' }, now));
    expect(status(tab)).toBe('saving');
    await tab.wait(5_000);
    expect(status(tab)).toBe('saved');
    expect(tab.store.dirty).toBe(false);
    expect(tab.store.record).toMatchObject({ devices: 1, key: false });
  });

  it('does not wait forever for someone who answers quickly', async () => {
    const b = browser(world());
    const tab = b.open();
    await tab.sync.start();
    b.requests.length = 0;
    for (let i = 0; i < 8; i += 1) {
      tab.store.update((d, now) => recordAnswer(d, `w01-q0${i + 1}`, { correct: true, mode: 'week' }, now));
      await tab.wait(3_000);
    }
    expect(b.requests.length).toBeGreaterThanOrEqual(1);
    expect(b.requests.length).toBeLessThan(4);
  });

  it('brings everything back when the browser wiped its storage', async () => {
    const w = world();
    const { b } = await student(w, 1);
    w.now += 8 * DAY;
    const back = await wiped(b);
    expect(weeks(back)).toEqual(['1']);
    expect(status(back)).toBe('saved');
  });

  it('a lost cookie changes nothing', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    const { pass } = tab.store;
    b.wire.wipeCookie();
    tab.store.update(finish(2));
    await tab.sync.run();
    expect(status(tab)).toBe('saved');
    expect(tab.store.pass).toBe(pass);
    expect(weeks(await wiped(b))).toEqual(['1', '2']);
  });

  it('works offline, says so, and catches up when the connection returns', async () => {
    const b = browser(world());
    const tab = b.open();
    b.online = false;
    tab.store.update(finish(1));
    await tab.wait(5_000);
    expect(status(tab)).toBe('offline');
    b.online = true;
    tab.sync.wake();
    await tab.settle();
    expect(status(tab)).toBe('saved');
  });

  it('keeps trying on its own', async () => {
    const b = browser(world());
    const tab = b.open();
    b.online = false;
    tab.store.update(finish(1));
    await tab.wait(60_000);
    b.online = true;
    await tab.wait(300_000);
    expect(status(tab)).toBe('saved');
  });

  it('a save whose answer got lost is not called saved, and sending it again does no harm', async () => {
    const b = browser(world());
    const tab = b.open();
    b.loseAnswers = true;
    tab.store.update(finish(1));
    await tab.sync.run();
    expect(status(tab)).toBe('offline');
    expect(tab.store.dirty).toBe(true);
    b.loseAnswers = false;
    await tab.wait(10_000);
    expect(status(tab)).toBe('saved');
    expect(tab.store.doc.done[1].length).toBe(1);
  });

  it('never says saved unless the server\'s copy really has everything', async () => {
    const b = browser(world());
    const tab = b.open();
    const real = b.wire.call;
    b.wire.call = async (...a) => { const r = await real(...a); return { ...r, doc: r.doc ? { ...r.doc, done: {} } : null }; };
    tab.store.update(finish(1));
    await tab.sync.run();
    expect(status(tab)).not.toBe('saved');
    expect(tab.store.dirty).toBe(true);
  });

  it('a change made while a save is under way is sent too', async () => {
    const b = browser(world());
    const tab = b.open();
    tab.store.update(finish(1));
    const real = b.wire.call;
    b.wire.call = async (...a) => { tab.store.update(finish(2)); b.wire.call = real; return real(...a); };
    await tab.sync.run();
    expect(status(tab)).toBe('saving');
    await tab.wait(5_000);
    expect(status(tab)).toBe('saved');
    expect(weeks(await wiped(b))).toEqual(['1', '2']);
  });

  it('a page put away mid-set sends what it has', async () => {
    const b = browser(world());
    const tab = b.open();
    tab.store.update(finish(1));
    tab.sync.flush();
    await tab.settle();
    expect(weeks(await wiped(b))).toEqual(['1']);
  });

  // Browsers let only a small request outlive its page, and a semester grows large.
  it('a page put away sends only what is new, and the server ends up with everything', async () => {
    const w = world();
    const { b, tab } = await student(w, 1, 2, 3);
    let sent;
    const { call } = b.wire;
    b.wire.call = (path, body) => { sent = body.doc; return call(path, body); };
    tab.store.update(finish(4));
    tab.sync.flush();
    await tab.settle();
    expect(Object.keys(sent.done)).toEqual(['4']);
    expect(status(tab)).toBe('saved');
    expect(weeks(await wiped(b))).toEqual(['1', '2', '3', '4']);
  });

  it('should the server have lost its copy by then, it gets the whole one after all', async () => {
    const w = world();
    const { b, tab } = await student(w, 1, 2);
    w.store.rows.clear();
    tab.store.update(finish(3));
    tab.sync.flush();
    await tab.settle();
    expect(status(tab)).not.toBe('saved');
    await tab.wait(20_000);
    expect(status(tab)).toBe('saved');
    expect(weeks(await wiped(b))).toEqual(['1', '2', '3']);
  });

  it('a page that comes up empty asks a second time before it believes that', async () => {
    const w = world();
    const { b } = await student(w, 1);
    b.storage.clear();
    const { call } = b.wire;
    b.wire.call = async (...request) => { b.wire.call = call; throw new Error('HTTP 500'); };
    const tab = b.open();
    const ready = tab.sync.start({ patience: 6_000 });
    await tab.settle();
    expect(isEmpty(tab.store.doc)).toBe(true);
    await tab.wait(1_000);
    await ready;
    expect(weeks(tab)).toEqual(['1']);
    // With no answer at all it doesn't wait for one forever.
    b.storage.clear();
    b.online = false;
    const offline = b.open();
    const opened = offline.sync.start({ patience: 6_000 });
    await offline.wait(6_000);
    await opened;
    expect(status(offline)).toBe('offline');
  });

  it('a clock that was ahead and is set right does not hide what other devices have added', async () => {
    const w = world();
    const b = browser(w, { clockOff: 400 * DAY });
    const tab = b.open();
    tab.store.update(finish(1));
    await tab.sync.run();
    expect(Math.abs(tab.store.now() - w.now)).toBeLessThan(1000);
    const other = browser(w).open();
    await other.sync.connect((await tab.sync.pair()).code);
    other.store.update(finish(2));
    await other.sync.run();
    // The same browser, with the right date from now on.
    const right = Object.assign(browser(w), { storage: b.storage, wire: b.wire }).open();
    expect(right.store.now()).toBe(w.now);
    await right.sync.start();
    expect(weeks(right)).toEqual(['1', '2']);
  });

  it('a device with the wrong date uses the server\'s time from then on', async () => {
    const w = world();
    const tab = browser(w, { clockOff: -40 * DAY }).open();
    await tab.sync.start();
    expect(Math.abs(tab.store.now() - w.now)).toBeLessThan(1000);
    tab.store.update(finish(1));
    expect(progressOf(tab.store.doc)[1].at).toBeGreaterThan(T0 - DAY);
  });

  it('with the server\'s copy turned off for the site, it never asks', async () => {
    const b = browser(world(), { serverCopy: false });
    const tab = b.open();
    await tab.sync.start();
    tab.store.update(finish(1));
    await tab.wait(600_000);
    expect(status(tab)).toBe('device');
    expect(b.requests).toEqual([]);
    expect(weeks(b.open())).toEqual(['1']);
  });

  it('after the semester is over it says so and stops asking', async () => {
    const w = world({ forgetAfter: T0 + DAY });
    const { b, tab } = await student(w, 1);
    w.now += 2 * DAY;
    tab.store.update(finish(2));
    await tab.wait(10_000);
    expect(status(tab)).toBe('over');
    b.requests.length = 0;
    await tab.wait(600_000);
    expect(b.requests).toEqual([]);
    expect(weeks(b.open())).toEqual(['1', '2']);
  });
});

describe('more than one device', () => {
  it('a code from one connects the other, and both then have everything', async () => {
    const w = world();
    const [phone, laptop] = [await student(w, 1), await student(w, 2)];
    const { code } = await phone.tab.sync.pair();
    expect((await laptop.tab.sync.connect(code)).error).toBeUndefined();
    expect(weeks(laptop.tab)).toEqual(['1', '2']);
    expect(status(laptop.tab)).toBe('saved');
    expect(weeks(await wiped(phone.b))).toEqual(['1', '2']);
  });

  it('a wrong code changes nothing', async () => {
    const { tab } = await student(world(), 1);
    const { pass } = tab.store;
    expect((await tab.sync.connect('AAAA-AAAA')).error).toBe('wrong-code');
    expect(tab.store.pass).toBe(pass);
    expect(status(tab)).toBe('saved');
  });

  it('the recovery key works on a new phone', async () => {
    const w = world();
    const { tab } = await student(w, 1);
    const { key } = await tab.sync.recoveryKey();
    expect(tab.store.record.key).toBe(true);
    const phone = browser(w).open();
    await phone.sync.connect(key);
    expect(weeks(phone)).toEqual(['1']);
  });

  it('a device disconnected from elsewhere keeps its progress, says so, and can go either way', async () => {
    const w = world();
    const { tab } = await student(w, 1);
    const other = browser(w);
    const lost = other.open();
    await lost.sync.connect((await tab.sync.pair()).code);
    await tab.sync.leaveOthers();
    lost.store.update(finish(2));
    await lost.wait(10_000);
    expect(status(lost)).toBe('disconnected');
    expect(weeks(lost)).toEqual(['1', '2']);
    // Connected again in one tab, every tab goes on.
    const second = other.open();
    await second.sync.start();
    expect(status(second)).toBe('disconnected');
    await second.sync.connect((await tab.sync.pair()).code);
    other.ring(second);
    await lost.settle();
    expect(status(lost)).toBe('saved');
    // Or as a record of its own.
    await tab.sync.leaveOthers();
    lost.store.update(finish(3));
    await lost.wait(10_000);
    await lost.sync.startOver();
    expect(status(lost)).toBe('saved');
    await tab.sync.run();
    expect(weeks(tab)).toEqual(['1', '2']);
  });

  it('an erased record leaves the decision about this device\'s copy to the student', async () => {
    const w = world();
    const { tab } = await student(w, 1);
    const other = browser(w).open();
    await other.sync.connect((await tab.sync.pair()).code);
    expect((await tab.sync.erase()).error).toBeUndefined();
    expect(isEmpty(tab.store.doc)).toBe(true);
    expect(status(tab)).toBe('none');
    other.store.update(finish(2));
    await other.wait(10_000);
    expect(status(other)).toBe('erased');
    expect(weeks(other)).toEqual(['1', '2']);
    await other.sync.forget();
    expect(isEmpty(other.store.doc)).toBe(true);
    await other.sync.run();
    expect(status(other)).toBe('none');
  });

  it('keeping everything on this device only deletes the server\'s copy, and can be undone', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    expect((await tab.sync.setLocalOnly(true)).error).toBeUndefined();
    expect(status(tab)).toBe('device');
    tab.store.update(finish(2));
    b.requests.length = 0;
    const next = b.open();
    await next.sync.start();
    await next.wait(60_000);
    expect(b.requests).toEqual([]);
    expect(weeks(next)).toEqual(['1', '2']);
    expect([...w.store.rows.values()].every((row) => JSON.parse(row.json).gone)).toBe(true);
    await next.sync.setLocalOnly(false);
    expect(status(next)).toBe('saved');
    b.ring(next);
    await tab.settle();
    expect(status(tab)).toBe('saved');
    expect(weeks(await wiped(b))).toEqual(['1', '2']);
  });

  it('deleting everything takes all of this student\'s off the device, and nothing of anyone else\'s', async () => {
    const w = world();
    for (const mode of ['online', 'offline', 'device only']) {
      const { b, tab } = await student(w, 1);
      tab.store.setName('Jordan Rivera');
      await tab.sync.switchTo(); // Sam's turn on a shared laptop
      tab.store.update(finish(2));
      tab.store.setName('Sam Ortiz');
      await tab.sync.run();
      b.storage.setItem('pal9000.name.v1', 'Sam Ortiz'); // from the fall
      b.storage.setItem(`${DOC_KEY}.damaged`, '{"name":"Sam Ortiz"');
      b.storage.setItem('something.else', 'Sam Ortiz');
      if (mode === 'device only') await tab.sync.setLocalOnly(true);
      if (mode !== 'online') b.online = false;
      const res = await tab.sync.erase();
      if (mode === 'offline') { // what is online would stay, so nothing is said to be deleted
        expect(res.error).toBe('offline');
        expect(weeks(tab)).toEqual(['2']);
        continue;
      }
      expect(res).toEqual({ ok: true });
      const next = b.open();
      expect(isEmpty(next.store.doc)).toBe(true);
      expect(next.store.asides().map((a) => a.name)).toEqual(['Jordan Rivera']);
      expect([...b.storage.map].filter(([, value]) => value.includes('Sam')).map(([key]) => key)).toEqual(['something.else']);
    }
  });

  it('an earlier version of the record can be brought back', async () => {
    const w = world();
    const { tab } = await student(w, 1);
    w.now += DAY;
    tab.store.update(finish(2));
    await tab.sync.run();
    const [name] = (await tab.sync.copies()).copies;
    expect(Object.keys((await tab.sync.copy(name)).doc.done)).toEqual(['1']);
  });
});

describe('a shared device', () => {
  it('the next student starts with nothing, and neither ever sees the other\'s progress', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    tab.store.setName('Jordan Rivera');
    await tab.sync.switchTo();
    expect(weeks(tab)).toEqual([]);
    expect(tab.store.name).toBe('');
    tab.store.update(finish(2));
    await tab.sync.run();
    expect(weeks(tab)).toEqual(['2']);
    expect(weeks(await wiped(b))).toEqual(['2']);
  });

  it('switching back brings the first one\'s record, with what other devices added since', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    tab.store.setName('Jordan Rivera');
    const phone = browser(w).open();
    await phone.sync.connect((await tab.sync.pair()).code);
    await tab.sync.switchTo();
    tab.store.update(finish(2));
    phone.store.update(finish(3));
    await phone.sync.run();
    await tab.sync.switchTo(tab.store.asides()[0]);
    expect(weeks(tab)).toEqual(['1', '3']);
    expect(tab.store.name).toBe('Jordan Rivera');
    expect(tab.store.asides().map((a) => Object.keys(a.doc.done))).toEqual([['2']]);
    tab.store.update(finish(4));
    await tab.sync.run();
    await phone.sync.run();
    expect(weeks(phone)).toEqual(['1', '3', '4']);
    expect(weeks(await wiped(b))).toEqual(['1', '3', '4']);
  });

  it('all of that works offline too, and still nothing gets mixed up', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    const phone = browser(w).open();
    await phone.sync.connect((await tab.sync.pair()).code);
    b.online = false;
    await tab.sync.switchTo(); // the cookie is still the first student's
    tab.store.update(finish(2));
    b.online = true;
    tab.sync.wake();
    await tab.settle();
    expect(weeks(tab)).toEqual(['2']);
    b.online = false;
    await tab.sync.switchTo(tab.store.asides()[0]);
    expect(weeks(tab)).toEqual(['1']);
    tab.store.update(finish(5));
    b.online = true;
    await tab.wait(60_000);
    expect(status(tab)).toBe('saved');
    await phone.sync.run();
    expect(weeks(phone)).toEqual(['1', '5']); // the same record as before, not a new one
  });

  it('the last student\'s cookie is taken off the device at the first chance', async () => {
    const { b, tab } = await student(world(), 1);
    await tab.sync.switchTo();
    await tab.sync.run();
    expect(b.wire.cookie).toBeNull();
    expect(weeks(await wiped(b))).toEqual([]);
  });

  it('a second tab does not write the last student\'s progress back', async () => {
    const w = world();
    const { b, tab: x } = await student(w, 1);
    const y = b.open();
    let told = false;
    y.store.subscribe((e) => { told ||= Boolean(e.switched); });
    await x.sync.switchTo();
    y.store.update(finish(2));
    expect(told).toBe(true);
    expect(weeks(b.open())).toEqual([]);
  });

  it('a tab that was opened while storage could not be read never drops its work', async () => {
    const { b, tab } = await student(world(), 1);
    b.storage.blocked = true;
    const blind = b.open();
    blind.store.update(finish(2));
    await blind.sync.run(); // saved, but to a record that nothing else leads to
    b.storage.blocked = false;
    blind.store.refresh();
    await blind.sync.run();
    expect(blind.store.pass).toBe(tab.store.pass);
    expect(weeks(await wiped(b))).toEqual(['1', '2']);
    // After a hand-over it can't know whose work it has. It is set aside.
    await tab.sync.switchTo();
    tab.store.update(finish(3));
    b.storage.blocked = true;
    const other = b.open();
    other.store.update(finish(4));
    await other.sync.run();
    b.storage.blocked = false;
    other.store.refresh();
    expect(weeks(other)).toEqual(['3']);
    await other.sync.switchTo(other.store.asides().find((a) => a.doc.done[4]));
    expect(weeks(other)).toEqual(['4']);
    expect(status(other)).toBe('saved');
    // And if there's no room for that, the tab holds on to it until there is.
    b.storage.blocked = true;
    const last = b.open();
    last.store.update(finish(5));
    Object.assign(b.storage, { blocked: false, full: true });
    last.store.refresh();
    last.store.update(finish(6));
    expect(weeks(last)).toEqual(['5', '6']);
    expect(last.store.kept).toBe(false);
    b.storage.full = false;
    last.store.refresh();
    expect(weeks(last)).toEqual(['4']);
    expect(last.store.asides().map((a) => Object.keys(a.doc.done))).toContainEqual(['5', '6']);
  });

  it('an answer meant for the last student never reaches the next', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    let release;
    const real = b.wire.call;
    b.wire.call = async (path, ...rest) => {
      const res = await real(path, ...rest);
      if (path === 'sync') await new Promise((r) => { release = r; });
      return res;
    };
    tab.store.update(finish(3));
    tab.sync.flush(); // the page went into the background; its answer is slow
    await tab.settle();
    b.wire.call = real;
    await tab.sync.switchTo();
    release();
    await tab.settle();
    expect(weeks(tab)).toEqual([]);
  });

  it('taking the progress off a device waits until everything is saved', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    b.online = false;
    tab.store.update(finish(2));
    expect((await tab.sync.leave()).error).toBe('not-saved');
    expect(weeks(tab)).toEqual(['1', '2']);
    b.online = true;
    expect((await tab.sync.leave()).error).toBeUndefined();
    expect(weeks(tab)).toEqual([]);
    expect(weeks(await wiped(b))).toEqual([]);
  });
});

it('the name for the completion record is in nothing that is sent', async () => {
  const w = world();
  const bodies = [];
  const watched = () => {
    const b = browser(w);
    const { call } = b.wire;
    b.wire.call = (path, body) => { bodies.push([path, JSON.stringify(body)]); return call(path, body); };
    return b;
  };
  const [laptop, phone] = [watched().open(), watched().open()];
  laptop.store.setName('Jordan Rivera');
  laptop.store.update(finish(1));
  await laptop.sync.run();
  const { key } = await laptop.sync.recoveryKey();
  phone.store.setName('Jordan Rivera');
  await phone.sync.connect((await laptop.sync.pair()).code);
  await phone.sync.copies();
  await phone.sync.leaveOthers();
  await phone.sync.switchTo();
  phone.store.setName('Sam Ortiz');
  phone.store.update(finish(2));
  await phone.sync.run();
  await phone.sync.connect(key);
  await phone.sync.leave();
  laptop.sync.startOver();
  await laptop.settle();
  await laptop.sync.erase();
  expect(new Set(bodies.map(([path]) => path))).toEqual(new Set(['sync', 'key', 'pair', 'join', 'copies', 'leave', 'erase']));
  for (const [path, body] of bodies) expect(body, path).not.toMatch(/Jordan|Rivera|Sam|Ortiz/);
  for (const [key_, row] of w.store.rows) expect(row.json, key_).not.toMatch(/Jordan|Rivera|Sam|Ortiz/);
});
