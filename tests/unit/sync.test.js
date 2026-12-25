import { describe, it, expect } from 'vitest';
import { addAttempt, isEmpty, keepKey, progressOf, recordAnswer } from '../../src/assets/js/doc.js';
import { DOC_KEY } from '../../src/assets/js/store.js';
import { browser, network } from './client-kit.js';
import { T0, TERM, world } from './server-kit.js';

const DAY = 86_400_000;
const finish = (week, score = 9) => (doc, now) => addAttempt(doc, week, { at: now, score, total: 10 });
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
    b.open().store.update(finish(1));
    const [x, y] = [b.open(), b.open()];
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
    b.open().store.update(finish(1));
    const early = b.storage.map.get(DOC_KEY);
    const y = b.open();
    y.store.update(finish(2));
    b.storage.map.set(DOC_KEY, early); // another tab's write landed on top of y's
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

  it('there, two tabs that both found nothing at first still come together, by the cookie', async () => {
    const b = browser(world());
    b.storage.full = true;
    const [x, y] = [b.open(), b.open()];
    for (const tab of [x, y]) await tab.sync.run();
    x.store.update(finish(1));
    await x.sync.run();
    y.store.update(finish(2));
    await y.sync.run();
    expect([status(y), weeks(y)]).toEqual(['saved', ['1', '2']]);
    const later = b.open();
    await later.sync.start();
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

  // After an update of the site: this tab still has the version from before.
  it('what a newer version of the site has written is left alone, and the page says that it is out of date', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    const newer = JSON.parse(b.storage.getItem(DOC_KEY));
    newer.doc = { ...newer.doc, v: newer.doc.v + 1, more: 'than this version knows' };
    b.storage.setItem(DOC_KEY, JSON.stringify(newer));
    const was = [...b.storage.map];
    b.requests.length = 0;
    for (const page of [tab, b.open()]) {
      page.store.update(finish(2));
      page.store.setName('Jordan Rivera');
      page.sync.wake();
      await page.wait(600_000);
      expect(status(page)).toBe('outdated');
    }
    expect([...b.storage.map]).toEqual(was);
    expect(b.requests).toEqual([]);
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
    expect(tab.store.record).toMatchObject({ devices: 1, key: null });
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

  it('also in a tab that was opened before the first answer, and has slept since', async () => {
    const w = world();
    const b = browser(w);
    const old = b.open();
    await old.sync.start();
    const tab = b.open();
    tab.store.update(finish(1));
    await tab.sync.run();
    b.storage.clear(); // the other tab is closed by now, and this one has heard of nothing
    w.now += 8 * DAY;
    old.sync.wake();
    await old.settle();
    expect([status(old), weeks(old), old.store.asides()]).toEqual(['saved', ['1'], []]);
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
    expect(status(tab)).toBe('unreachable');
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
  it('only what is new is sent, also by a page that is put away, and the server ends up with everything', async () => {
    const w = world();
    const { b, tab } = await student(w, 1, 2);
    const sent = [];
    const { call } = b.wire;
    b.wire.call = (path, body) => { sent.push(body.doc && Object.keys(body.doc.done)); return call(path, body); };
    tab.store.update(finish(3));
    await tab.sync.run();
    tab.store.update(finish(4));
    tab.sync.flush();
    await tab.settle();
    await tab.sync.run(); // nothing new: it only looks
    expect(sent).toEqual([['3'], ['4'], null]);
    expect(status(tab)).toBe('saved');
    expect(weeks(await wiped(b))).toEqual(['1', '2', '3', '4']);
  });

  it('should the server have lost its copy, the next look shows it, and it gets the whole one again', async () => {
    const w = world();
    const { b, tab } = await student(w, 1, 2);
    w.store.rows.clear();
    await tab.wait(60_000);
    tab.sync.wake();
    await tab.settle();
    expect(status(tab)).toBe('saving');
    await tab.wait(20_000);
    expect(status(tab)).toBe('saved');
    expect(weeks(await wiped(b))).toEqual(['1', '2']);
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

  // The laptop was closed while a request was under way, and opened the next morning.
  it('an answer that took long says nothing about the time', async () => {
    const w = world();
    const b = browser(w);
    const tab = b.open();
    const { call } = b.wire;
    b.wire.call = async (...a) => { const res = await call(...a); w.now += 9 * 3_600_000; return res; };
    tab.store.update(finish(1));
    await tab.sync.run();
    expect(status(tab)).toBe('saved');
    expect(tab.store.now()).toBe(w.now);
    // Nor does it undo what a quick one has said before.
    const slow = browser(w, { clockOff: -40 * DAY });
    const wrong = slow.open();
    wrong.store.update(finish(1));
    await wrong.sync.run();
    const quick = slow.wire.call;
    slow.wire.call = async (...a) => { const res = await quick(...a); w.now += 9 * 3_600_000; return res; };
    await wrong.sync.run();
    expect(wrong.store.now()).toBe(w.now);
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
    expect((await laptop.tab.sync.connect(code, { mine: laptop.tab.store.doc })).error).toBeUndefined();
    expect(weeks(laptop.tab)).toEqual(['1', '2']);
    expect(status(laptop.tab)).toBe('saved');
    expect(weeks(await wiped(phone.b))).toEqual(['1', '2']);
  });

  it('an empty device is connected even if the answer to that came too late for the page, or another one looked meanwhile', async () => {
    const w = world();
    const { tab: phone } = await student(w, 1);
    for (const what of ['the page is gone', 'another page looks']) {
      const b = browser(w);
      const [tab, other] = [b.open(), b.open()];
      await tab.sync.start();
      const { code } = await phone.sync.pair();
      const release = b.hold('join');
      const answer = tab.sync.connect(code);
      await tab.settle(); // the cookie is there, and the page doesn't know it yet
      if (what === 'the page is gone') tab.sync.close();
      const page = what === 'the page is gone' ? b.open() : other;
      page.sync.wake();
      await page.settle();
      expect([status(page), weeks(page), page.store.asides()], what).toEqual(['saved', ['1'], []]);
      release();
      await answer;
      expect([weeks(page), page.store.asides()], what).toEqual([['1'], []]);
    }
  });

  it('a wrong code changes nothing', async () => {
    const { tab } = await student(world(), 1);
    const { pass } = tab.store;
    expect((await tab.sync.connect('AAAA-AAAA', { mine: tab.store.doc })).error).toBe('wrong-code');
    expect(tab.store.pass).toBe(pass);
    expect(status(tab)).toBe('saved');
  });

  it('the recovery key works on a new phone', async () => {
    const w = world();
    const { tab } = await student(w, 1);
    const { key } = await tab.sync.recoveryKey();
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
    await second.sync.connect((await tab.sync.pair()).code, { mine: second.store.doc });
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

  it('a tab that hears of that only once the device is connected again does not go by it', async () => {
    const w = world();
    const { tab: phone } = await student(w, 1);
    const { key } = await phone.sync.recoveryKey();
    const b = browser(w);
    const [tab, slow] = [b.open(), b.open()];
    await tab.sync.connect((await phone.sync.pair()).code);
    await slow.sync.run();
    await phone.sync.leaveOthers();
    const release = b.hold('sync');
    slow.sync.run();
    await tab.settle();
    await tab.sync.run();
    expect(status(tab)).toBe('disconnected');
    await tab.sync.connect(key, { mine: tab.store.doc });
    b.ring(tab);
    release();
    await slow.wait(2_000);
    expect([status(tab), status(slow)]).toEqual(['saved', 'saved']);
  });

  // (The pass changes when another device has combined this record with one more.)
  it('nor does a tab go on with what it knew, if the pass has changed while it asked for something', async () => {
    for (const asks of ['a new key', 'the others to be disconnected']) {
      const net = network(world());
      const [phone, tablet] = ['phone', 'tablet'].map((name) => net.browser(name).open());
      const laptop = net.browser('laptop');
      const [tab, other] = [laptop.open(), laptop.open()];
      phone.store.update(finish(1));
      const { name } = await phone.sync.recoveryKey();
      phone.store.update((d) => keepKey(d, name));
      tab.store.update(finish(2));
      await tab.sync.recoveryKey();
      await tablet.sync.connect((await tab.sync.pair()).code);
      await tablet.sync.connect((await phone.sync.pair()).code, { mine: tablet.store.doc });
      laptop.slow = true;
      const answer = asks === 'a new key' ? tab.sync.recoveryKey({ replace: true }) : tab.sync.leaveOthers();
      await net.settle();
      const [request] = net.held;
      laptop.slow = false;
      await other.sync.run();
      tab.store.refresh();
      const knows = () => [tab.store.keyKept, tab.store.record.devices];
      expect(knows(), asks).toEqual([true, 3]);
      await net.step(request); // there
      await net.step(request); // and back
      expect((await answer).error, asks).toBeUndefined();
      await net.settle();
      expect(knows(), asks).toEqual(asks === 'a new key' ? [false, 3] : [true, 1]);
    }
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
      expect([...b.storage.map].filter(([, value]) => value.includes('Ortiz')).map(([key]) => key)).toEqual(['something.else']);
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

  it('what was set aside is dropped only once it is stored where it belongs', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    b.online = false;
    await tab.sync.switchTo(); // week 1 is set aside
    tab.store.update(finish(2));
    // The disk fills up between one step and the next.
    const { setItem } = b.storage;
    let room = Infinity;
    b.storage.setItem = function set(...entry) { room -= 1; if (room < 0) throw new Error('QuotaExceededError'); setItem.apply(this, entry); };
    const aside = () => tab.store.asides().map((a) => Object.keys(a.doc.done).join('+')).sort();
    room = 1; // week 2 can still be set aside, but not week 1 be put in its place
    await tab.sync.switchTo(tab.store.asides()[0]);
    expect(aside()).toEqual(['1', '2']);
    room = 0;
    expect(await tab.sync.takeIn(tab.store.asides().find((a) => a.doc.done[2]))).toEqual({ error: 'not-kept' });
    expect(aside()).toEqual(['1', '2']);
    // It is enough if it is online. And with room again it goes where it belongs.
    b.online = true;
    expect(await tab.sync.takeIn(tab.store.asides().find((a) => a.doc.done[2]))).toEqual({ ok: true });
    expect(aside()).toEqual(['1']);
    room = Infinity;
    expect(await tab.sync.takeIn(tab.store.asides()[0])).toEqual({ ok: true });
    expect(aside()).toEqual([]);
    expect(weeks(b.open())).toEqual(['1', '2']);
  });

  it('what someone else set aside is removed only once all of it is online', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    const phone = browser(w).open();
    await phone.sync.connect((await tab.sync.pair()).code);
    b.online = false;
    tab.store.update(finish(2)); // never sent
    await tab.sync.switchTo();
    tab.store.update(finish(3));
    const remove = () => tab.sync.dropAside(tab.store.asides()[0]);
    expect((await remove()).error).toBe('offline');
    expect(tab.store.asides()).toHaveLength(1);
    b.online = true;
    await tab.sync.run();
    expect(await remove()).toEqual({ ok: true });
    expect(tab.store.asides()).toEqual([]);
    await phone.sync.run();
    expect(weeks(phone)).toEqual(['1', '2']);
    expect(weeks(await wiped(b))).toEqual(['3']); // the cookie is still that of whoever is here now
  });

  it('and not at all if its owner has disconnected this device since, unless nothing is missing', async () => {
    for (const missing of [true, false]) {
      const w = world();
      const { b, tab } = await student(w, 1);
      const phone = browser(w).open();
      await phone.sync.connect((await tab.sync.pair()).code);
      if (missing) {
        b.online = false;
        tab.store.update(finish(2));
      }
      await tab.sync.switchTo();
      b.online = true;
      await phone.sync.leaveOthers();
      const res = await tab.sync.dropAside(tab.store.asides()[0]);
      expect([res.error, tab.store.asides().length], String(missing)).toEqual(missing ? ['disconnected', 1] : [undefined, 0]);
    }
  });

  it('nor if the server has lost the record it belongs to: this may be the last copy', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    await tab.sync.switchTo();
    const [aside] = tab.store.asides();
    expect(aside.saved).toBe(true);
    b.online = false;
    expect((await tab.sync.dropAside(aside)).error).toBe('offline'); // it can't say
    b.online = true;
    w.store.rows.delete(`acct/${aside.pass.split('.')[0]}`);
    expect((await tab.sync.dropAside(aside)).error).toBe('failed');
    expect(tab.store.asides()).toHaveLength(1);
    await tab.sync.switchTo(tab.store.asides()[0]);
    expect(weeks(tab)).toEqual(['1']);
    expect(status(tab)).toBe('saved'); // and is online again
  });

  it('nor if the server\'s copy turns out to have less', async () => {
    const { b, tab } = await student(world(), 1, 2);
    await tab.sync.switchTo();
    const { call } = b.wire;
    b.wire.call = async (path, body) => { const res = await call(path, body); delete res.doc.done[2]; return res; };
    expect((await tab.sync.dropAside(tab.store.asides()[0])).error).toBe('failed');
    expect(tab.store.asides()).toHaveLength(1);
  });

  it('it is known if nobody could open it again after that', async () => {
    const onlyHere = async (before) => {
      const w = world();
      const { tab } = await student(w, 1);
      await before(tab, w);
      await tab.sync.switchTo();
      return tab.store.asides()[0].onlyHere;
    };
    expect(await onlyHere(() => {})).toBe(true);
    expect(await onlyHere((tab) => tab.sync.recoveryKey())).toBe(true); // seen, and not kept
    expect(await onlyHere(async (tab) => { const { name } = await tab.sync.recoveryKey(); tab.store.update((d) => keepKey(d, name)); })).toBe(false);
    expect(await onlyHere(async (tab, w) => { await browser(w).open().sync.connect((await tab.sync.pair()).code); await tab.sync.run(); })).toBe(false);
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

  it('nor does an answer to one of their saves bring it back, however late it comes', async () => {
    const net = network(world());
    const b = net.browser('the laptop');
    const tab = b.open();
    for (const week of [1, 2]) { // Sam, then Jordan
      tab.store.update(finish(week));
      await tab.sync.run();
      await tab.sync.switchTo(tab.store.asides()[0]);
    }
    expect(weeks(tab)).toEqual(['1']);
    b.slow = true;
    tab.store.update(finish(3));
    tab.sync.flush(); // Sam puts the page away
    const [late] = net.held;
    b.slow = false;
    await tab.sync.switchTo(tab.store.asides()[0]);
    await net.step(late); // there
    await net.step(late); // and back
    b.storage.clear();
    const again = b.open();
    await again.sync.run();
    expect(weeks(again)).toEqual(['2']);
  });

  it('and should one bring it to a cleared browser, the next student\'s answers do not go by it', async () => {
    const w = world();
    const net = network(w);
    const b = net.browser('the laptop');
    const sam = b.open();
    sam.store.update(finish(1));
    await sam.sync.run();
    b.cookie = null; // lost. So the next answer brings it again
    b.slow = true;
    sam.store.update(finish(3));
    sam.sync.flush();
    const [late] = net.held;
    b.slow = false;
    b.storage.clear();
    const jordan = b.open();
    await jordan.sync.run();
    expect(status(jordan)).toBe('none');
    jordan.store.update(finish(2));
    await net.step(late); // there
    await net.step(late); // and back
    await net.settle();
    expect(b.cookie).toContain(late.body.pass);
    await jordan.sync.run();
    expect([status(jordan), weeks(jordan)]).toEqual(['saved', ['2']]);
    await jordan.sync.switchTo(jordan.store.asides()[0]);
    expect([status(jordan), weeks(jordan), jordan.store.pass]).toEqual(['saved', ['1', '3'], late.body.pass]);
  });

  it('nor does it show them the last one\'s, if they open the next page before they answer anything', async () => {
    const w = world();
    const { b, tab: sam } = await student(w, 1);
    const { cookie } = b.wire;
    sam.sync.close();
    b.tabs.length = 0;
    b.storage.clear();
    b.wire.cookie = null;
    await b.open().sync.start(); // Jordan's: nothing here
    b.wire.cookie = cookie; // the answer to something that Sam's page had sent
    for (const page of [b.open(), b.open()]) {
      await page.sync.start();
      expect([status(page), weeks(page)]).toEqual(['none', []]);
      expect(page.store.asides().map((a) => [Object.keys(a.doc.done), a.pass, a.unasked])).toEqual([[['1'], sam.store.pass, true]]);
    }
    expect(b.wire.cookie).toBe(null);
  });

  // The browser has cleared its storage, but not the cookie, and that is Sam's. Jordan has
  // a code from their phone.
  async function sharedAndCleared() {
    const w = world();
    const { b } = await student(w, 1);
    const { tab: phone } = await student(w, 2);
    b.storage.clear();
    return { b, tab: b.open(), phone, code: (await phone.sync.pair()).code };
  }

  it('what a cleared browser still opens is shown before anything is combined or deleted, also if that takes several tries', async () => {
    const { b, tab, phone, code } = await sharedAndCleared();
    const { call } = b.wire;
    b.wire.call = (path, body) => (path === 'sync' ? Promise.reject(new TypeError('Failed to fetch')) : call(path, body));
    await tab.sync.run();
    for (const ask of [() => tab.sync.connect(code), tab.sync.erase, tab.sync.recoveryKey, tab.sync.pair]) expect((await ask()).error).toBe('look-first');
    expect(weeks(tab)).toEqual([]);
    b.wire.call = call;
    for (let n = 0; n < 2; n += 1) { // until the student has said whose it is
      expect((await tab.sync.connect(code)).error).toBe('look-first');
      expect(weeks(tab)).toEqual(['1']);
    }
    await tab.sync.switchTo(); // not theirs
    expect((await tab.sync.connect(code)).error).toBeUndefined();
    await phone.sync.run();
    expect([weeks(tab), weeks(phone)]).toEqual([['2'], ['2']]);
    await tab.sync.switchTo(tab.store.asides()[0]);
    expect(weeks(tab)).toEqual(['1']);
  });

  it('nor is it combined or deleted if it arrives between the student\'s decision and the request', async () => {
    for (const decision of ['connect', 'erase']) {
      const { b, tab, phone, code } = await sharedAndCleared();
      const arrives = b.hold('sync');
      tab.sync.run();
      const answer = tab.sync[decision](code); // the page has shown nothing so far
      arrives();
      expect((await answer).error, decision).toBe('look-first');
      expect(weeks(tab), decision).toEqual(['1']);
      await phone.sync.run();
      expect(weeks(phone), decision).toEqual(['2']);
      expect(weeks(await wiped(b)), decision).toEqual(['1']);
    }
  });

  it('nor is what another page has brought back since this one was opened', async () => {
    for (const hasLooked of [true, false]) {
      const w = world();
      const { b, tab: sam } = await student(w, 1);
      const { tab: phone } = await student(w, 2);
      b.storage.clear();
      b.wire.cookie = null;
      const jordan = b.open();
      if (hasLooked) await jordan.sync.start();
      sam.store.refresh(); // this page is still open, and writes what it has
      const { code } = await phone.sync.pair();
      expect((await jordan.sync.connect(code)).error).toBe('look-first');
      expect(weeks(jordan)).toEqual(['1']);
      await jordan.sync.switchTo(); // "Not mine"
      expect((await jordan.sync.connect(code)).error).toBeUndefined();
      await phone.sync.run();
      expect([weeks(jordan), weeks(phone)]).toEqual([['2'], ['2']]);
    }
  });

  it('a yes to "Is it yours?" is about what the page has shown, and about nothing that turns up after that', async () => {
    const { b, tab, code } = await sharedAndCleared();
    tab.store.update(finish(3));
    const mine = tab.store.doc;
    const arrives = b.hold('sync');
    tab.sync.run();
    const answer = tab.sync.connect(code, { mine });
    arrives();
    expect((await answer).error).toBe('look-first');
    expect(weeks(tab)).toEqual(['1', '3']);
    expect((await tab.sync.connect(code, { mine: tab.store.doc })).error).toBeUndefined();
    expect(weeks(tab)).toEqual(['1', '2', '3']);
  });

  it('a device that another tab hands over at the same moment is not called connected', async () => {
    for (const hasHeard of [false, true]) {
      const w = world();
      const { b, tab } = await student(w, 1);
      const { tab: phone } = await student(w, 2);
      const other = b.open();
      const arrives = b.hold('join');
      const answer = tab.sync.connect((await phone.sync.pair()).code, { mine: tab.store.doc });
      await other.sync.switchTo();
      if (hasHeard) b.ring(other);
      arrives();
      expect((await answer).error).toBe('failed');
      expect(weeks(b.open())).toEqual([]);
    }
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
    b.storage.blocked = false;
    blind.store.refresh(); // It can't know whose work it has. It is set aside, and the pages say so.
    expect(weeks(blind)).toEqual(['1']);
    const [aside] = blind.store.asides();
    expect([Object.keys(aside.doc.done), aside.unasked]).toEqual([['2'], true]);
    expect(await blind.sync.takeIn(aside)).toEqual({ ok: true });
    tab.store.refresh();
    expect([weeks(tab), tab.store.pass, tab.store.asides()]).toEqual([['1', '2'], blind.store.pass, []]);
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
    expect(weeks(last)).toEqual(['1', '2']);
    expect(last.store.asides().map((a) => Object.keys(a.doc.done))).toEqual([['5', '6']]);
  });

  // The browser has cleared everything, also the cookie, while a page of Sam's was open
  // somewhere. In a new tab, someone else starts.
  async function clearedWithAPageOpen({ handedOverBefore = false } = {}) {
    const w = world();
    const { b, tab: sam } = await student(w, 1);
    sam.store.setName('Sam Ortiz');
    if (handedOverBefore) for (const _ of [1, 2]) await sam.sync.switchTo(sam.store.asides()[0]);
    const { tab: phone } = await student(w, 2);
    b.storage.clear();
    b.wire.cookie = null;
    const jordan = b.open();
    await jordan.sync.start();
    expect(isEmpty(jordan.store.doc)).toBe(true);
    return { w, b, sam, jordan, phone, code: (await phone.sync.pair()).code };
  }

  it('a page from before the browser was cleared does not take itself for the next student\'s', async () => {
    for (const handedOverBefore of [false, true]) {
      const { b, sam, jordan, phone, code } = await clearedWithAPageOpen({ handedOverBefore });
      expect((await jordan.sync.connect(code)).error).toBeUndefined();
      b.ring(jordan);
      await Promise.all([sam.sync.run(), jordan.sync.run(), phone.sync.run()]);
      expect([jordan, sam, phone].map(weeks)).toEqual([['2'], ['2'], ['2']]);
      // Sam's is still there, under Sam's name, and opens Sam's record.
      const asides = jordan.store.asides();
      expect(asides.map((a) => [a.name, Object.keys(a.doc.done), a.unasked])).toEqual([['Sam Ortiz', ['1'], true]]);
      await jordan.sync.switchTo(asides[0]);
      jordan.store.update(finish(3));
      await jordan.sync.run();
      expect([weeks(jordan), status(jordan)]).toEqual([['1', '3'], 'saved']);
      await phone.sync.run();
      expect(weeks(phone)).toEqual(['2']);
    }
  });

  it('nor does it write over what the next student has begun offline', async () => {
    for (const handedOverBefore of [false, true]) {
      const { b, sam, jordan } = await clearedWithAPageOpen({ handedOverBefore });
      b.online = false;
      jordan.store.update(finish(5));
      b.tabs.splice(b.tabs.indexOf(jordan), 1); // that tab is closed
      sam.store.update(finish(4)); // the old page is used again
      const now = b.open();
      expect([weeks(now), now.store.asides().map((a) => Object.keys(a.doc.done))]).toEqual([['5'], [['1']]]);
    }
  });

  it('nor does an empty page add to what it has not shown yet', async () => {
    for (const does of [(store) => store.update(finish(2)), (store) => store.setName('Jordan Rivera')]) {
      const { b, sam, jordan } = await clearedWithAPageOpen();
      const heard = [];
      jordan.store.subscribe(({ switched }) => heard.push(switched));
      sam.store.refresh(); // brings everything back, and at the same moment Jordan does something
      does(jordan.store);
      expect(heard).toEqual([true]); // the page loads again
      const now = b.open();
      expect([weeks(now), now.store.name, now.store.asides()]).toEqual([['1'], 'Sam Ortiz', []]);
    }
  });

  it('but for the same student, everything comes back together', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    tab.store.update(finish(2)); // not saved online yet
    b.storage.clear(); // the cookie stays
    const next = b.open();
    await next.sync.start();
    next.store.update(finish(3));
    b.ring(next);
    b.ring(tab);
    for (const page of [tab, next, b.open()]) expect([weeks(page), page.store.asides()]).toEqual([['1', '2', '3'], []]);
  });

  it('an answer meant for the last student never reaches the next', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    const release = b.hold('sync');
    tab.store.update(finish(3));
    tab.sync.flush(); // the page went into the background; its answer is slow
    await tab.settle();
    await tab.sync.switchTo();
    release();
    await tab.settle();
    expect(weeks(tab)).toEqual([]);
  });

  it('but one that was meant for this student counts, though the browser has been cleared since', async () => {
    const { b, tab } = await student(world(), 1);
    const release = b.hold('sync');
    tab.store.update(finish(2));
    tab.sync.flush();
    await tab.settle();
    b.storage.clear();
    tab.store.refresh();
    release();
    await tab.settle();
    expect([status(tab), weeks(b.open())]).toEqual(['saved', ['1', '2']]);
  });

  it('and a page whose first look was overtaken by another tab looks again by itself', async () => {
    const b = browser(world());
    const page = b.open();
    const release = b.hold('sync');
    page.sync.start();
    await page.settle();
    const other = b.open();
    other.store.update(finish(1));
    await other.sync.run();
    page.store.refresh();
    release();
    await page.settle();
    await page.wait(1_000);
    expect([status(page), weeks(page)]).toEqual(['saved', ['1']]);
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

  it('and no other page that is still open there brings it back', async () => {
    for (const how of ['leave', 'forget', 'erase']) {
      const w = world();
      const { b, tab } = await student(w, 1);
      tab.store.setName('Sam Ortiz');
      const early = b.open();
      early.store.update(finish(4)); // it doesn't know that another page saves this
      // (Someone else had a turn in between. The page from before has noticed nothing of it.)
      for (const _ of [1, 2]) await tab.sync.switchTo(tab.store.asides()[0]);
      tab.store.update(finish(2));
      const other = b.open();
      await tab.sync.run();
      expect((await tab.sync[how]()).error, how).toBeUndefined();
      for (const page of [other, early]) {
        page.store.refresh();
        page.store.update(finish(3));
        expect([weeks(page), page.store.name, page.store.asides()], how).toEqual([['3'], '', []]);
        page.store.forgetAll();
      }
      expect([...b.storage.map.values()].join(), how).not.toContain('Ortiz');
    }
  });

  // (Where each tab has a process of its own, one can look in the middle of it, and what it
  // writes then arrives afterwards.)
  it('nor one that looks while it is being removed: the entry is never missing', async () => {
    for (const how of ['leave', 'forget', 'erase']) {
      const { b, tab } = await student(world(), 1);
      b.storage.setItem('pal9000.outbox.1', '{}');
      const there = [];
      for (const change of ['setItem', 'removeItem']) {
        const does = b.storage[change];
        b.storage[change] = (...args) => { does.apply(b.storage, args); there.push(b.storage.map.has(DOC_KEY)); };
      }
      expect((await tab.sync[how]()).error, how).toBeUndefined();
      expect([there.length > 1, there.includes(false)], how).toEqual([true, false]);
      expect([...b.storage.map.keys()], how).toEqual([DOC_KEY]);
    }
    // With no room to write over it, it does have to go first.
    const { b, tab } = await student(world(), 1);
    b.storage.full = true;
    expect((await tab.sync.leave()).error).toBeUndefined();
    expect(b.storage.map.size).toBe(0);
  });

  it('but what only another tab has is set aside, and not taken for a part of it', async () => {
    for (const leaves of ['a page from before', 'a page opened since', 'a page from before, though a new one has found nothing']) {
      const { b, tab } = await student(world(), 1);
      const late = b.open();
      b.online = false;
      late.store.update(finish(2));
      b.storage.clear(); // before that was saved online, and the others have noticed nothing
      b.online = true;
      if (leaves.endsWith('nothing')) {
        b.wire.cookie = null;
        await b.open().sync.start();
      }
      const page = leaves === 'a page opened since' ? b.open() : tab;
      await page.sync.start();
      expect([weeks(page), (await page.sync.leave()).error], leaves).toEqual([['1'], undefined]);
      late.store.refresh();
      expect([weeks(late), late.store.unasked], leaves).toEqual([[], true]);
      expect(late.store.asides().map((a) => Object.keys(a.doc.done)), leaves).toEqual([['1', '2']]);
    }
    // Nor what that tab could not store.
    const { b, tab } = await student(world(), 1);
    const late = b.open();
    b.storage.full = true;
    late.store.update(finish(2));
    b.storage.full = false;
    expect((await tab.sync.leave()).error).toBeUndefined();
    late.store.refresh();
    expect(late.store.asides().map((a) => Object.keys(a.doc.done))).toEqual([['1', '2']]);
  });

  it('takes off what the student decided about, and nothing that has turned up since', async () => {
    for (const how of ['leave', 'forget', 'erase']) {
      const w = world();
      const { b, tab } = await student(w, 1);
      const other = b.open();
      // An answer in another tab, before this one has noticed it, or while the request is on its way.
      other.store.update(finish(2));
      if (how === 'erase') tab.store.refresh();
      const arrives = how === 'forget' ? () => {} : b.hold(how);
      const answer = tab.sync[how]();
      await tab.settle();
      other.store.update(finish(3));
      arrives();
      expect((await answer).error, how).toBe('look-first');
      expect(weeks(b.open()), how).toEqual(['1', '2', '3']);
    }
  });

  it('nor anything of the next student\'s, if another tab has handed the device over by then', async () => {
    for (const how of ['leave', 'forget', 'erase']) {
      const w = world();
      const { b, tab } = await student(w, 1);
      const other = b.open();
      const arrives = how === 'forget' ? () => {} : b.hold(how);
      if (how === 'forget') await other.sync.switchTo();
      const answer = tab.sync[how]();
      await tab.settle();
      if (how !== 'forget') await other.sync.switchTo();
      b.online = false;
      other.store.update(finish(5)); // on this device only
      arrives();
      expect((await answer).error, how).toBe('look-first');
      expect(weeks(b.open()), how).toEqual(['5']);
      expect(b.open().store.asides().map((a) => Object.keys(a.doc.done)), how).toEqual([['1']]);
    }
    // Nor if there was no room to set this tab's work aside, so that it still shows it.
    const { b, tab } = await student(world(), 1);
    b.storage.clear();
    const next = b.open();
    next.store.update(finish(5));
    b.storage.full = true;
    tab.store.refresh();
    expect([weeks(tab), tab.store.kept]).toEqual([['1'], false]);
    tab.store.forgetAll();
    b.storage.full = false;
    for (const page of [tab, b.open()]) expect([weeks(page), page.store.asides()]).toEqual([['5'], []]);
  });

  it('says so if the browser does not let it, and has not disconnected the device then', async () => {
    for (const how of ['leave', 'forget', 'erase']) {
      const { b, tab } = await student(world(), 1);
      b.storage.blocked = true; // a setting was changed while the page was open
      expect((await tab.sync[how]()).error, how).toBe('not-removed');
      expect(weeks(tab), how).toEqual(['1']);
      b.storage.blocked = false;
      await tab.sync.run();
      expect(status(tab), how).toBe('saved');
      expect((await tab.sync[how]()).error, how).toBeUndefined();
      expect(weeks(b.open()), how).toEqual([]);
    }
    // A browser that never stored anything has nothing to remove.
    const b = browser(world());
    b.storage.blocked = true;
    const tab = b.open();
    tab.store.update(finish(1));
    expect((await tab.sync.leave()).error).toBeUndefined();
  });

  it('and takes everything of theirs, also what an earlier semester or a damaged file left there', async () => {
    for (const how of ['leave', 'forget']) {
      const { b, tab } = await student(world(), 1);
      tab.store.setName('Sam Ortiz');
      b.storage.setItem('pal9000.name.v1', 'Sam Ortiz');
      b.storage.setItem(`${DOC_KEY}.damaged`, '{"name":"Sam Ortiz"');
      b.storage.setItem('pal9000.aside.FA2020.1600000000000', '{"name":"Sam Ortiz"}');
      b.storage.setItem(`pal9000.aside.${TERM}.${T0}`, '{"name":"Ana Ruiz"}');
      await tab.sync[how]();
      expect([...b.storage.map.values()].join(), how).not.toContain('Ortiz');
      expect([...b.storage.map.values()].join(), how).toContain('Ana Ruiz'); // it is still her semester
      expect(isEmpty(b.open().store.doc), how).toBe(true);
    }
  });
});

// After a crash a browser has what it had written to the disk by then: its storage as it was
// some seconds ago, and the cookie as it was some other seconds ago.
describe('a browser that has crashed', () => {
  // A new student's first two answers, both called saved. Then the browser is back, with its
  // newest cookie, and with the storage from before the first answer or from right after it.
  const TIMES = ['before the first answer', 'after the first answer'];
  async function crashed(when) {
    const b = browser(world());
    const tab = b.open();
    await tab.sync.start();
    const was = [new Map(b.storage.map)];
    tab.store.update(finish(1));
    was.push(new Map(b.storage.map));
    await tab.sync.run();
    tab.store.update(finish(2));
    await tab.sync.run();
    expect(status(tab)).toBe('saved');
    tab.sync.close();
    b.tabs.length = 0;
    b.storage.restore(was[TIMES.indexOf(when)]);
    return b;
  }

  it('gets everything back by the cookie, and nobody is asked anything if there is an answer left to tell by', async () => {
    const b = await crashed('after the first answer');
    const tab = b.open();
    await tab.sync.start();
    expect([status(tab), weeks(tab), tab.store.asides()]).toEqual(['saved', ['1', '2'], []]);
  });

  it('if there is none, it says that something is set aside, and has it back with a tap', async () => {
    const b = await crashed('before the first answer');
    const tab = b.open();
    await tab.sync.start();
    expect([status(tab), weeks(tab), tab.store.unasked]).toEqual(['none', [], true]);
    await tab.sync.switchTo(tab.store.asides()[0]);
    expect([status(tab), weeks(tab), tab.store.asides()]).toEqual(['saved', ['1', '2'], []]);
  });

  it('nothing is lost if the student goes on offline first: what can\'t be told to be theirs is set aside', async () => {
    for (const when of TIMES) {
      const b = await crashed(when);
      const { cookie } = b.wire;
      b.online = false;
      const [tab, other] = [b.open(), b.open()];
      await tab.sync.run();
      tab.store.update(finish(3));
      b.ring(tab);
      b.online = true;
      await Promise.all([tab.sync.run(), other.sync.run()]); // both hear of it at once
      for (const page of [tab, other]) await page.wait(2_000);
      const [aside, ...more] = tab.store.asides();
      expect([status(tab), status(other), Object.keys(aside.doc.done), aside.unasked, more], when).toEqual(['saved', 'saved', ['1', '2'], true, []]);
      expect(cookie, when).toBe(`__Host-pal=${aside.pass}`); // it still opens its record
      // "Is it yours?" "Yes."
      expect((await tab.sync.takeIn(aside)).error, when).toBeUndefined();
      expect([status(tab), weeks(tab), tab.store.asides()], when).toEqual(['saved', ['1', '2', '3'], []]);
    }
  });

  it('nor is anybody asked about the page\'s own first save, if only the answer to that got lost', async () => {
    const w = world();
    const b = browser(w);
    const tab = b.open();
    await tab.sync.start();
    tab.store.update(finish(1));
    b.loseAnswers = true;
    await tab.sync.run();
    b.loseAnswers = false;
    const { cookie } = b.wire;
    tab.store.update(finish(2));
    await tab.sync.run();
    expect([status(tab), weeks(tab), tab.store.asides()]).toEqual(['saved', ['1', '2'], []]);
    expect(cookie).toContain(tab.store.pass); // the same record, and not a second one
  });
});

// The pages ask for the recovery key to be saved until this says that it was. To say so
// too early is worse than anything else they could get wrong about it: then nobody is
// told that a lost phone would take everything with it.
describe('has the recovery key been kept?', () => {
  const RUNS = Number(process.env.CHAOS ?? 1);
  const keep = (tab, { name }) => tab.store.update((d) => keepKey(d, name)); // as key-card.js does

  it('not by being shown: only once the student has put it somewhere, and then on every device', async () => {
    const w = world();
    const { b, tab } = await student(w, 1);
    const laptop = browser(w).open();
    await laptop.sync.connect((await tab.sync.pair()).code);
    const say = async () => { for (const t of [tab, laptop, tab]) await t.sync.run(); return [tab.store.keyKept, laptop.store.keyKept]; };
    expect(await say()).toEqual([false, false]);
    const key = await tab.sync.recoveryKey();
    expect(await say()).toEqual([false, false]);
    expect((await wiped(b)).store.keyKept).toBe(false);
    keep(tab, key);
    expect(await say()).toEqual([true, true]);
    expect((await wiped(b)).store.keyKept).toBe(true);
    const next = await laptop.sync.recoveryKey({ replace: true });
    expect(laptop.store.keyKept).toBe(false);
    keep(laptop, next);
    expect(laptop.store.keyKept).toBe(true); // at once
    await laptop.sync.recoveryKey({ replace: true });
    expect(await say()).toEqual([false, false]);
  });

  it('not if it never reached the student, because the answer got lost', async () => {
    for (const replace of [false, true]) {
      const { b, tab } = await student(world(), 1);
      if (replace) keep(tab, await tab.sync.recoveryKey());
      const before = tab.store.record.key;
      b.loseAnswers = true;
      expect((await tab.sync.recoveryKey({ replace })).error).toBe('offline');
      await tab.settle();
      b.loseAnswers = false;
      await tab.wait(5_000); // it looks again by itself
      expect(tab.store.record.key).toMatch(/^[0-9a-f]{12}$/);
      expect(tab.store.record.key).not.toBe(before);
      expect(tab.store.keyKept).toBe(false);
    }
  });

  it('nor by the name of an older one, if the device has been connected to another record since', async () => {
    const w = world();
    const { tab: phone } = await student(w, 1);
    await phone.sync.recoveryKey(); // looked at, but not put anywhere
    const { b, tab } = await student(w, 2);
    keep(tab, await tab.sync.recoveryKey());
    const other = b.open();
    const release = b.hold('key');
    const shown = other.sync.recoveryKey();
    await other.settle();
    await tab.sync.connect((await phone.sync.pair()).code, { mine: tab.store.doc });
    release();
    await shown;
    expect([other, tab].map((page) => page.store.keyKept)).toEqual([false, false]);
  });

  it('whatever goes wrong on the way, only if one in the student\'s hands works', { timeout: 60_000 * RUNS }, async () => {
    const said = { yes: 0, no: 0 };
    for (let seed = 1; seed <= 40 * RUNS; seed += 1) {
      let s = seed;
      const r = (n) => { s = (s * 48271) % 2147483647; return s % n; };
      const w = world();
      const { b: phone } = await student(w, 1);
      const laptop = browser(w);
      await laptop.open().sync.connect((await phone.tabs[0].sync.pair()).code);
      const hand = [];
      for (let i = 0; i < 14; i += 1) {
        const b = [phone, laptop][r(2)];
        const tab = b.tabs.at(-1);
        const what = r(9);
        if (what === 0) b.online = r(3) > 0;
        else if (what === 1) b.loseAnswers = r(2) === 0;
        else if (what < 5) {
          const key = await tab.sync.recoveryKey({ replace: what === 4 });
          if (!key.error) tab.shown = key;
        } else if (what < 7 && tab.shown) {
          hand.push(tab.shown.key);
          keep(tab, tab.shown);
        } else if (what === 7) await tab.wait(r(2) * 20_000);
        else if (what === 8) {
          tab.sync.close();
          const back = wiped(b);
          await b.tabs.at(-1).wait(5_000); // it asks twice before it gives up
          await back;
        }
      }
      for (const b of [phone, laptop]) [b.online, b.loseAnswers] = [true, false];
      for (const b of [phone, laptop, phone]) await b.tabs.at(-1).sync.run();
      const says = [phone, laptop].map((b) => b.tabs.at(-1).store.keyKept);
      expect(says[0], `seed ${seed}`).toBe(says[1]);
      said[says[0] ? 'yes' : 'no'] += 1;
      if (!says[0]) continue;
      const works = [];
      for (const key of hand) {
        const other = browser(w).open();
        if (!(await other.sync.connect(key)).error) works.push(...weeks(other));
      }
      expect(works, `seed ${seed}`).toContain('1');
    }
    expect(Math.min(said.yes, said.no)).toBeGreaterThan(5);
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
  await phone.sync.connect(key, { mine: phone.store.doc });
  await phone.sync.leave();
  laptop.sync.startOver();
  await laptop.settle();
  await laptop.sync.erase();
  expect(new Set(bodies.map(([path]) => path))).toEqual(new Set(['sync', 'key', 'pair', 'join', 'copies', 'leave', 'erase']));
  // (Not "Sam": three letters turn up by chance in a key.)
  for (const [path, body] of bodies) expect(body, path).not.toMatch(/Jordan|Rivera|Ortiz/);
  for (const [key_, row] of w.store.rows) expect(row.json, key_).not.toMatch(/Jordan|Rivera|Ortiz/);
});
