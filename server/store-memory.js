// The storage the API expects, kept in memory (tests) or in one file (the dev
// server). Every adapter has these four methods:
//
//   get(key)                      → { value, etag } or null
//   set(key, value, condition?)   → true if written; false if the condition failed
//                                   condition: { ifMatch: etag } or { ifNew: true }
//   delete(key)
//   list(prefix)                  → every key that starts with it
//
// Reads must see the latest finished write, and a conditional write must be
// atomic. The API's promise that saved means saved rests on those two.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export function memoryStore({ file = null } = {}) {
  const rows = new Map(file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []);
  let n = Math.max(0, ...[...rows.values()].map((r) => Number(r.etag)));
  function save() {
    if (!file) return;
    writeFileSync(`${file}.tmp`, JSON.stringify([...rows]));
    renameSync(`${file}.tmp`, file);
  }
  return {
    rows,
    async get(key) {
      const row = rows.get(key);
      return row ? { value: JSON.parse(row.json), etag: row.etag } : null;
    },
    async set(key, value, { ifMatch, ifNew } = {}) {
      const row = rows.get(key);
      if (ifNew && row) return false;
      if (ifMatch !== undefined && row?.etag !== ifMatch) return false;
      n += 1;
      rows.set(key, { json: JSON.stringify(value), etag: String(n) });
      save();
      return true;
    },
    async delete(key) {
      if (rows.delete(key)) save();
    },
    async list(prefix) {
      return [...rows.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}
