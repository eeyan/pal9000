// The promise the whole site makes: once a device has been told "saved",
// nothing that happens afterwards loses it. Not two devices saving at once, not
// a function dying halfway, not storage that writes and then doesn't answer,
// not a wiped browser, not a lost phone if there is a recovery key.
//
// Each run is a random semester. Devices often forget everything the moment a
// save is confirmed, so the server can never be rescued by a second upload.
// CHAOS=20 npx vitest run tests/unit/server-chaos.test.js runs twenty times as
// many, and SEED=n repeats one.
//
// A test like this is only worth something if it fails when it should. Each of
// these changes to server/api.js makes it fail: ignoring the compare-and-swap;
// turning a record into a pointer before its progress has moved, or although
// something was saved in between; showing a recovery key before it works; not
// moving a device's session along with its record; not noticing that a record
// has just been combined into a third one.
import { describe, it, expect } from 'vitest';
import { memoryStore } from '../../server/store-memory.js';
import { addAttempt } from '../../src/assets/js/doc.js';
import { world } from './server-kit.js';

const DAY = 86_400_000;

function rng(seed) {
  let s = Math.imul(seed, 2654435761) >>> 0;
  return () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 2 ** 32; };
}

// Storage whose calls take varying time, and fail now and then: before the
// write, or after it, when the caller never hears that it happened.
function stormy(base, r, weather, note) {
  const op = (name) => async (key, value, ...rest) => {
    for (let n = Math.floor(r() * 4); n > 0; n -= 1) await new Promise(setImmediate);
    const roll = r();
    const what = `${name} ${key.slice(0, 12)}${value?.movedTo ? ` → ${value.movedTo.slice(0, 6)}` : ''}${value?.acct ? ` = ${value.acct.slice(0, 6)}` : ''}${value?.key ? ' +key' : ''}`;
    if (roll < weather.rate / 2) { note(`    ${what}: FAILED`); throw new Error('storage: connection lost'); }
    const out = await base[name](key, value, ...rest);
    if (name !== 'get' && !/^snap/.test(key)) note(`    ${what}: ${out ?? 'ok'}${roll < weather.rate ? ', NO ANSWER' : ''}`);
    if (roll < weather.rate) throw new Error('storage: no answer');
    return out;
  };
  return { rows: base.rows, get: op('get'), set: op('set'), delete: op('delete'), list: op('list') };
}

const attempts = (doc) => Object.entries(doc.done).flatMap(([week, list]) => list.map((a) => `${week}@${a.at}`));

async function semester(seed, diary) {
  const note = (line) => diary.push(line);
  const r = rng(seed);
  const pick = (xs) => xs[Math.floor(r() * xs.length)];
  const weather = { rate: 0.1 };
  const w = world({ store: stormy(memoryStore(), r, weather, note) });

  // What each student was promised, and the keys they wrote down. Connecting two
  // devices makes one student out of two.
  const somebody = () => ({ promised: new Set(), keys: new Set() });
  const devices = Array.from({ length: 4 }, (_, i) => ({ i, d: w.device(), who: somebody() }));
  const on = (x) => x.d.pass?.slice(0, 6) ?? x.d.cookie?.slice(11, 17) ?? 'nothing';
  let clock = 0;

  // The server said yes to `sent`: from here on, losing any of it is a failure.
  function confirmed(x, sent) {
    for (const a of sent) x.who.promised.add(a);
    const forget = r() < 0.6;
    if (forget) x.d.wipeStorage();
    note(`${x.i} on ${on(x)} was told these are saved: ${sent.join(' ') || 'none'}${forget ? ', and forgot them' : ''}`);
  }
  function becomeOne(x, other) {
    if (x.who === other) return;
    const both = { promised: new Set([...x.who.promised, ...other.promised]), keys: new Set([...x.who.keys, ...other.keys]) };
    for (const who of [x.who, other]) for (const z of devices) if (z.who === who) z.who = both;
    for (const n of notebook) if (n.who === other || n.who === x.who) n.who = both;
    x.who = both;
  }
  const notebook = []; // recovery keys written down, which outlive every device

  async function connect(y, code, owner) {
    const sent = attempts(y.d.doc);
    const res = await y.d.join(code);
    if (res.status === 200) {
      becomeOne(y, owner);
      confirmed(y, sent);
    }
    return res;
  }

  async function pair(x, y) {
    note(`${x.i} on ${on(x)} invites ${y.i} on ${on(y)}`);
    const { code } = await x.d.call('pair');
    if (code) await connect(y, code, x.who);
  }

  async function act(x) {
    const { d } = x;
    const roll = r();
    if (roll < 0.6) {
      clock += 1;
      const at = w.now + clock;
      d.doc = addAttempt(d.doc, 1 + Math.floor(r() * 11), { at, score: 1, total: 2 }, at);
      const sent = attempts(d.doc);
      note(`${x.i} on ${on(x)} saves ${sent.join(' ')}`);
      const res = await d.sync();
      if (res.status === 200) confirmed(x, sent);
      if (res.error === 'disconnected') expect(x.left, `seed ${seed}: a device was locked out`).toBe(true);
    } else if (roll < 0.7) {
      note(`${x.i} on ${on(x)} asks for a recovery key`);
      const { key } = await d.call('key');
      if (key) {
        note(`${x.i} wrote down ${key.slice(0, 6)}`);
        notebook.push({ key, who: x.who });
      }
    } else if (roll < 0.76 && notebook.length) {
      const n = pick(notebook);
      note(`${x.i} on ${on(x)} types in ${n.key.slice(0, 6)}`);
      await connect(x, n.key, n.who);
    } else if (roll < 0.9) {
      const what = roll < 0.84 ? 'storage' : 'cookie';
      note(`${x.i} on ${on(x)} loses its ${what}`);
      if (what === 'storage') d.wipeStorage(); else d.wipeCookie();
      // Either one leads back. With both gone, only another device or a key does.
      if (!d.cookie && !d.pass) x.who = somebody();
    } else if (roll < 0.94) {
      note(`${x.i} on ${on(x)} disconnects`);
      // Its owner said so; the record stays with their other devices and keys.
      const res = await d.call('leave');
      x.who = somebody();
      x.left = true;
      if (res.status === 200) { d.wipeEverything(); x.left = false; }
    } else {
      note(`${x.i} on ${on(x)} loses everything`);
      d.wipeEverything();
      x.who = somebody();
    }
  }

  for (let step = 0; step < 12; step += 1) {
    w.now += Math.floor(r() * 3 * 3_600_000);
    note(`--- ${step}`);
    const order = [...devices].sort(() => r() - 0.5);
    if (r() < 0.3) {
      const [x, y, ...rest] = order;
      await Promise.all([pair(x, y), ...(r() < 0.4 ? [pair(...rest)] : rest.map(act))]);
    } else {
      await Promise.all(order.filter(() => r() < 0.7).map(act));
    }
    if (r() < 0.15) {
      w.now += DAY;
      await w.api.tidy().catch(() => {});
    }
  }

  // The storm passes. Every device that still has its record, and every key
  // anyone wrote down, must bring back everything that was promised.
  weather.rate = 0;
  w.now += DAY;
  await w.api.tidy();
  const check = (doc, who, how) => {
    const have = new Set(attempts(doc));
    for (const a of who.promised) expect(have.has(a), `seed ${seed}: ${a} was confirmed, then lost (${how})`).toBe(true);
  };
  for (const x of devices) {
    if (x.left || !(x.d.cookie || x.d.pass)) continue;
    const { pass } = x.d;
    x.d.wipeStorage();
    if (!x.d.cookie) x.d.pass = pass;
    expect((await x.d.sync()).status, `seed ${seed}: device ${x.i} can no longer save`).toBe(200);
    check(x.d.doc, x.who, `device ${x.i}`);
  }
  for (const { key, who } of notebook) {
    const phone = w.device();
    expect((await phone.join(key)).status, `seed ${seed}: the key ${key.slice(0, 6)} does not work`).toBe(200);
    check(phone.doc, who, `key ${key.slice(0, 6)}`);
  }
  return devices.reduce((n, x) => n + x.who.promised.size, 0) + notebook.length;
}

describe('saved means saved', () => {
  it('through conflicts, crashes, wipes, lost phones, pairing and combining', async () => {
    const runs = 100 * Number(process.env.CHAOS ?? 1);
    const first = Number(process.env.SEED ?? Math.floor(Math.random() * 1e9)); // new ground every time; a failure names its seed
    let checked = 0;
    for (let seed = first; seed < first + runs; seed += 1) {
      const diary = [];
      try {
        checked += await semester(seed, diary);
      } catch (err) {
        err.message = `${err.message}\n${diary.join('\n')}`;
        throw err;
      }
    }
    expect(checked).toBeGreaterThan(runs * 3); // the runs really did confirm things
  }, 60_000 * Number(process.env.CHAOS ?? 1));
});
