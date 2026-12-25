import { afterEach, describe, it, expect, vi } from 'vitest';
import { blobStore, quickFetch } from '../../server/store-blobs.js';
import { memoryStore } from '../../server/store-memory.js';
import { fakeHost } from './blobs-kit.js';

// The adapter as it runs on the host, without the pauses.
const onHost = (host, options) => blobStore(() => host.client({ fetch: quickFetch({ fetch: host.fetch, pause: () => {} }), ...options }));
// Something goes wrong with the first request that fits, and only that one.
const once = (what, fits = 'PUT') => {
  let done = false;
  return ({ method }) => {
    if (done || method !== fits) return null;
    done = true;
    return what;
  };
};

afterEach(() => vi.restoreAllMocks());

describe.each([
  ['in memory', () => memoryStore()],
  ['on the host', () => onHost(fakeHost())],
])('what the API relies on, %s', (_, make) => {
  it('a record comes back as it was saved, and one that never was is null', async () => {
    const store = make();
    const record = { id: 'a', sessions: { x: { seen: 1 } }, docs: { SP2027: 'c2VhbGVk' }, key: null };
    expect(await store.get('acct/a')).toBeNull();
    expect(await store.set('acct/a', record, { ifNew: true })).toBe(true);
    expect((await store.get('acct/a')).value).toEqual(record);
    await store.delete('acct/a');
    await store.delete('acct/a'); // twice does no harm
    expect(await store.get('acct/a')).toBeNull();
  });

  it('of several devices saving over the same version, exactly one gets through', async () => {
    const store = make();
    await store.set('acct/a', { n: 0 });
    for (let round = 0; round < 20; round += 1) {
      const { etag } = await store.get('acct/a');
      const said = await Promise.all([1, 2, 3, 4].map((n) => store.set('acct/a', { n, round }, { ifMatch: etag })));
      expect(said.filter(Boolean)).toHaveLength(1);
      expect((await store.get('acct/a')).value.n).toBe(said.indexOf(true) + 1);
    }
  });

  it('even if they save the very same thing', async () => {
    const store = make();
    await store.set('count', { n: 0 });
    const { etag } = await store.get('count');
    const said = await Promise.all([1, 2, 3].map(() => store.set('count', { n: 1 }, { ifMatch: etag })));
    expect(said.filter(Boolean)).toHaveLength(1);
  });

  it('a record is never created on top of another', async () => {
    const store = make();
    const said = await Promise.all(['a', 'b', 'c'].map((who) => store.set('acct/a', { who }, { ifNew: true })));
    expect(said.filter(Boolean)).toHaveLength(1);
    expect(await store.set('acct/a', { who: 'd' }, { ifNew: true })).toBe(false);
  });

  it('a save to a record that was deleted in the meantime is turned down and doesn\'t bring it back', async () => {
    const store = make();
    await store.set('acct/a', { n: 1 });
    const { etag } = await store.get('acct/a');
    await store.delete('acct/a');
    expect(await store.set('acct/a', { n: 2 }, { ifMatch: etag })).toBe(false);
    expect(await store.get('acct/a')).toBeNull();
  });

  it('a list has every row under a prefix and no other', async () => {
    const store = make();
    for (const key of ['snap/b/1', 'snap/a/2', 'snap/a/1', 'snapshot', 'acct/a']) await store.set(key, {});
    expect(await store.list('snap/')).toEqual(['snap/a/1', 'snap/a/2', 'snap/b/1']);
    expect(await store.list('none/')).toEqual([]);
    expect(await store.list('')).toHaveLength(5);
  });
});

describe('when the host misbehaves', () => {
  it.each(['unanswered', '502 done'])('a save that went through still counts as saved (%s)', async (trouble) => {
    const host = fakeHost();
    const store = onHost(host);
    host.trouble = once(trouble);
    expect(await store.set('acct/a', { n: 1 }, { ifNew: true })).toBe(true);
    const { etag } = await store.get('acct/a');
    host.trouble = once(trouble);
    expect(await store.set('acct/a', { n: 2 }, { ifMatch: etag })).toBe(true);
    expect((await store.get('acct/a')).value).toEqual({ n: 2 });
  });

  it.each(['refused', 'late', 500])('a try that fails is made again (%s)', async (trouble) => {
    const host = fakeHost();
    const store = onHost(host);
    for (const method of ['PUT', 'GET', 'DELETE']) {
      host.trouble = once(trouble, method);
      expect(await store.set('acct/a', { n: 1 })).toBe(true);
      expect((await store.get('acct/a')).value).toEqual({ n: 1 });
      expect(await store.list('acct/')).toEqual(['acct/a']);
      await host.settled; // a write without a condition that shows up after this would bring the row back
      await store.delete('acct/a');
      expect(await store.get('acct/a')).toBeNull();
    }
  });

  it('another device\'s save isn\'t mistaken for this one\'s, or this one\'s work would be dropped', async () => {
    const host = fakeHost();
    const store = onHost(host);
    await store.set('acct/a', { weeks: [1] });
    const { etag } = await store.get('acct/a');
    host.trouble = once('refused'); // the phone's request breaks, and while it is sent again the laptop saves
    const phone = store.set('acct/a', { weeks: [1, 2] }, { ifMatch: etag });
    const laptop = store.set('acct/a', { weeks: [1, 2] }, { ifMatch: etag });
    expect(await Promise.all([phone, laptop])).toEqual([false, true]);
  });

  it('a request that shows up late can\'t undo what was saved after it', async () => {
    const host = fakeHost();
    const store = onHost(host);
    await store.set('acct/a', { weeks: [1] });
    host.trouble = once('late');
    expect(await store.set('acct/a', { weeks: [1, 2] }, { ifMatch: (await store.get('acct/a')).etag })).toBe(true);
    expect(await store.set('acct/a', { weeks: [1, 2, 3] }, { ifMatch: (await store.get('acct/a')).etag })).toBe(true);
    await host.settled;
    expect((await store.get('acct/a')).value.weeks).toEqual([1, 2, 3]);
  });

  it('an outage is reported as one after three tries, instead of leaving a student waiting', async () => {
    const host = fakeHost();
    const store = onHost(host);
    await store.set('acct/a', { n: 1 });
    const { etag } = await store.get('acct/a');
    host.trouble = () => 503;
    host.requests.length = 0;
    for (const call of [
      () => store.get('acct/a'), () => store.list('acct/'), () => store.delete('acct/a'),
      () => store.set('acct/a', { n: 2 }), () => store.set('acct/a', { n: 2 }, { ifMatch: etag }), () => store.set('acct/b', {}, { ifNew: true }),
    ]) await expect(call()).rejects.toThrow('no answer from the storage: HTTP 503');
    expect(host.requests).toHaveLength(6 * 3);
    host.trouble = () => null;
    expect((await store.get('acct/a')).value).toEqual({ n: 1 });
  });

  it('a connection that hangs is dropped after a few seconds', async () => {
    const waits = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      waits.push(ms);
      return AbortSignal.abort(new DOMException('', 'TimeoutError'));
    });
    const hang = (url, { signal }) => new Promise((_, no) => { if (signal.aborted) no(signal.reason); else signal.addEventListener('abort', () => no(signal.reason)); });
    const store = blobStore(() => fakeHost().client({ fetch: quickFetch({ fetch: hang, pause: (ms) => waits.push(ms) }) }));
    await expect(store.get('acct/a')).rejects.toThrow('no answer from the storage: TimeoutError');
    expect(waits).toEqual([4000, 100, 4000, 500, 4000]);
  });

  it('a class saves through a storm, and everyone who was told "saved" is', async () => {
    const host = fakeHost();
    const store = onHost(host);
    host.trouble = () => (Math.random() < 0.3 ? ['refused', 'unanswered', 'late', 500, '502 done', 409][Math.floor(Math.random() * 6)] : null);
    const told = [];
    await Promise.all(Array.from({ length: 60 }, async (_, who) => {
      for (let tries = 0; tries < 200; tries += 1) {
        try {
          const row = await store.get(`acct/${who % 6}`);
          const next = { saved: [...(row?.value.saved ?? []), who] };
          if (await store.set(`acct/${who % 6}`, next, row ? { ifMatch: row.etag } : { ifNew: true })) { told.push(who); return; }
        } catch { /* told that it failed */ }
      }
    }));
    host.trouble = () => null;
    await host.settled;
    const saved = new Set((await Promise.all([0, 1, 2, 3, 4, 5].map((n) => store.get(`acct/${n}`)))).flatMap((row) => row.value.saved));
    expect(told).toHaveLength(60);
    expect(told.filter((who) => !saved.has(who))).toEqual([]);
  });
});

describe('what the host\'s client leaves to its caller', () => {
  it('a save without a version to compare with is refused, instead of wiping out the record', async () => {
    const host = fakeHost();
    const store = onHost(host);
    await store.set('acct/a', { weeks: [1, 2, 3] });
    host.requests.length = 0;
    for (const ifMatch of [undefined, null, '']) await expect(store.set('acct/a', {}, { ifMatch })).rejects.toThrow('without a version');
    expect(host.requests).toEqual([]);
    expect((await store.get('acct/a')).value).toEqual({ weeks: [1, 2, 3] });
  });

  it('a device that just saved never gets an older version back', async () => {
    const host = fakeHost(); // it refuses a read that may be out of date
    const store = onHost(host, { consistency: 'eventual' });
    host.trouble = once('unanswered');
    expect(await store.set('acct/a', { n: 1 }, { ifNew: true })).toBe(true);
    expect((await store.get('acct/a')).value).toEqual({ n: 1 });
  });

  it('a list is complete however many pages it takes', async () => {
    const host = fakeHost();
    const store = onHost(host);
    const keys = Array.from({ length: 25 }, (_, i) => `snap/a/${String(i).padStart(2, '0')}`);
    for (const key of keys) await store.set(key, {});
    host.pageSize = 4;
    host.requests.length = 0;
    expect(await store.list('snap/')).toEqual(keys);
    expect(host.requests).toHaveLength(7);
  });

  it('a key that would lead to another student\'s row, or that the host can\'t take, never gets there', async () => {
    const host = fakeHost();
    const store = onHost(host);
    for (const key of ['', '/acct/a', 'acct/', 'acct//a', 'acct/../key/a', 'acct/./a', 'acct/a?b', 'acct/a#b', 'acct/%2e%2e/a', 'acct/é', `acct/${'a'.repeat(596)}`]) {
      await expect(store.get(key), key).rejects.toThrow('not a key');
      await expect(store.set(key, {}), key).rejects.toThrow('not a key');
      await expect(store.delete(key), key).rejects.toThrow('not a key');
    }
    expect(host.requests).toEqual([]);
    expect(await store.set(`acct/${'a'.repeat(595)}`, {})).toBe(true);
  });

  it('the permission to use the storage is asked for each time, because it doesn\'t last', async () => {
    const host = fakeHost();
    let asked = 0;
    const store = blobStore(() => { asked += 1; return host.client(); });
    await store.set('acct/a', {});
    await store.get('acct/a');
    await store.list('acct/');
    await store.delete('acct/a');
    expect(asked).toBe(4);
  });
});
