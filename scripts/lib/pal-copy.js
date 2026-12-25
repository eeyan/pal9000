// The file that `export` writes and `import` reads: one line about the copy, then
// one line for each row.
//
//   {"format":"pal9000-copy","version":1,"term":"SP2027","from":"https://…","at":1804051830000,"sha256":"…"}
//   ["acct/…",{…}]
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Problem } from './pal-api.js';

const FORMAT = 'pal9000-copy';
const VERSION = 1;
const hash = (text) => createHash('sha256').update(text).digest('hex');

// The file gets its name last, once it is complete, and only if nothing has that
// name yet. So a copy is never half there and never replaces another. → its size
export function writeCopy(file, { term, from, at }, rows) {
  const body = rows.map((row) => `${JSON.stringify(row)}\n`).join('');
  const text = `${JSON.stringify({ format: FORMAT, version: VERSION, term, from, at, sha256: hash(body) })}\n${body}`;
  const draft = `${file}.${process.pid}.part`;
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(draft, text, { flag: 'wx', mode: 0o600, flush: true });
    linkSync(draft, file);
  } catch (err) {
    throw new Problem(err.code === 'EEXIST' ? `${file} exists already and was left as it is. Give another name.` : `Could not write ${file} (${err.code}).`);
  } finally {
    rmSync(draft, { force: true });
  }
  return Buffer.byteLength(text);
}

// → { term, from, at, rows }
export function readCopy(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new Problem(`Could not read ${file} (${err.code}).`);
  }
  const end = text.indexOf('\n');
  const body = text.slice(end + 1);
  let about = null;
  try {
    about = JSON.parse(text.slice(0, end));
  } catch { /* some other file */ }
  if (about?.format !== FORMAT || about.version !== VERSION) throw new Problem(`${file} was not made by "pal.js export".`);
  if (hash(body) !== about.sha256) throw new Problem(`${file} is damaged: part of it is missing or was changed.`);
  return { ...about, rows: body.split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
}
