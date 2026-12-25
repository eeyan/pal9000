// For the instructor: how the storage is doing, a copy of it to keep somewhere
// else, and a trial of whether it can be trusted. api.js asks for the admin token
// before anything here runs.
//
// Nothing here can open a record. The summary is numbers about all of them
// together, and the copy has each one sealed, as it is stored.

import { each, HttpError, json, startOf } from './api.js';

const DAY = 86_400_000;
const PAGE_MAX = 3 * 1024 * 1024; // characters; the host refuses an answer over 6 MB
const AT_ONCE = 50;

// Two kinds of rows are left out of all this. Some class totals rest on one or two
// students, and server/stats.js is careful not to show those. And a pairing code is
// good for 15 minutes, but short: from a file that lies around for months somebody
// could work it out, and open the record with it.
const inCopy = (key) => !/^(stats|pair)\//.test(key);

// [key, value] of each row, read fifty at a time.
async function* rowsOf(keys, read) {
  for (let i = 0; i < keys.length; i += AT_ONCE) {
    const some = keys.slice(i, i + AT_ONCE);
    const values = await Promise.all(some.map(read));
    for (const [n, value] of values.entries()) if (value) yield [some[n], value]; // null: deleted since it was listed
  }
}

// ---------- summary ----------

// Of a record, only the days are known on which it was made and on which each device
// last used it.
async function summary({ store, read, now, term }) {
  const today = startOf(now);
  const thisWeek = (day) => today - day < 7 * DAY;
  const records = { all: 0, today: 0, thisWeek: 0, newThisWeek: 0, withKey: 0, onSeveralDevices: 0, combined: 0, deleted: 0 };
  const stored = { rows: 0, bytes: 0 };
  let first = null;
  let latest = null;
  for await (const [key, row] of rowsOf((await store.list('')).filter(inCopy), read)) {
    stored.rows += 1;
    stored.bytes += Buffer.byteLength(JSON.stringify(row));
    if (!key.startsWith('acct/')) continue;
    if (row.gone || row.movedTo) {
      records[row.gone ? 'deleted' : 'combined'] += 1;
      continue;
    }
    const visits = Object.values(row.sessions).map((s) => s.seen);
    const seen = Math.max(row.created, ...visits);
    records.all += 1;
    if (seen === today) records.today += 1;
    if (thisWeek(seen)) records.thisWeek += 1;
    if (thisWeek(row.created)) records.newThisWeek += 1;
    if (row.key) records.withKey += 1;
    if (visits.filter((at) => now - at < 45 * DAY).length > 1) records.onSeveralDevices += 1; // as the student's own page counts them
    first = Math.min(first ?? row.created, row.created);
    latest = Math.max(latest ?? seen, seen);
  }
  return json(200, { ok: true, term, now, records, first, latest, stored, tidied: await read('meta/tidy') });
}

// ---------- the copy ----------

// { after } → { rows: [[key, value], …], next, tooLarge }: the rows that follow the
// key `after`, as many as fit. With `next` as the new `after` comes the next page,
// until it is null. A row that is too large for any answer is only named.
async function exportRows({ body, store, read, term }) {
  const { after = '' } = body;
  const keys = (await store.list('')).filter((key) => key > after && inCopy(key));
  const page = { rows: [], next: null, tooLarge: [] };
  let size = 0;
  let last = after;
  for await (const [key, value] of rowsOf(keys, read)) {
    const length = JSON.stringify(value).length;
    if (length > PAGE_MAX) {
      page.tooLarge.push(key);
    } else if (size + length > PAGE_MAX) {
      page.next = last;
      break;
    } else {
      page.rows.push([key, value]);
      size += length;
    }
    last = key;
  }
  return json(200, { ok: true, term, ...page });
}

// { rows, check } → { added: [key, …], same, newer, withdrawn }, the last three as
// numbers of rows.
//
// A row is only added where there is none. One that exists is never replaced: it is
// the one in use, so it is at least as new as the copy. That way a copy can be put
// back at any time, even twice, and no student goes back to an earlier day. With
// `check` nothing is written, and `added` is what would be.
async function importRows({ body, store, read }) {
  const { rows, check = false } = body;
  if (!Array.isArray(rows) || !rows.every((r) => Array.isArray(r) && typeof r[0] === 'string' && r[1])) throw new HttpError(400, 'bad-rows');
  const added = [];
  const count = { same: 0, newer: 0, withdrawn: 0 };
  await each(rows, async ([key, value]) => {
    const there = await read(key);
    if (there) count[JSON.stringify(there) === JSON.stringify(value) ? 'same' : 'newer'] += 1;
    else if (await isWithdrawn(key, value, read)) count.withdrawn += 1;
    else if (check || await store.set(key, value, { ifNew: true })) added.push(key);
    else count.newer += 1;
  });
  return json(200, { ok: true, added, ...count });
}

// Some rows are missing on purpose: a recovery key that was replaced must not work
// again, and nothing comes back of a record that its owner deleted. The record
// itself, which is still there, tells.
async function isWithdrawn(key, value, read) {
  const [kind, id] = key.split('/');
  if (kind === 'snap') return Boolean((await read(`acct/${id}`))?.gone);
  if (kind === 'key') {
    const record = await read(`acct/${value.acct}`);
    return record !== null && record.key?.tag !== id;
  }
  return !inCopy(key);
}

// ---------- can the storage be trusted? ----------

// "Saved" rests on what store-memory.js asks of any storage, and only the host's
// own can show that it does that. So here five writers change one row at the same
// moment, ten times over. Each is told that its change is saved, and then every
// change has to be there. → { changes, lost, ms }, with the time a read takes.
async function check({ store, swap, read }) {
  const key = 'meta/check';
  let [changes, lost] = [0, 0];
  for (let round = 0; round < 10; round += 1) {
    await store.delete(key);
    const marks = Array.from({ length: 5 }, () => crypto.randomUUID());
    await Promise.all(marks.map((mark) => swap(key, (row) => ({ marks: [...(row?.marks ?? []), mark] }))));
    const row = await read(key);
    changes += marks.length;
    lost += marks.filter((mark) => !row?.marks.includes(mark)).length;
  }
  const start = performance.now();
  for (let n = 0; n < 10; n += 1) await read(key);
  const ms = Math.round((performance.now() - start) / 10);
  await store.delete(key);
  return json(200, { ok: true, changes, lost, ms });
}

export const adminRoutes = {
  'POST admin/summary': summary,
  'POST admin/export': exportRows,
  'POST admin/import': importRows,
  'POST admin/check': check,
};
