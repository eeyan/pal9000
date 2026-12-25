// Reads what students submitted, for scripts/verify.js: the zip that the course site
// makes of an assignment's submissions, a folder it was unzipped into, or a text file
// with records in it.
//
// Every submission is a folder named for the student, or, in some downloads, files
// that start with that name:
//
//   20417-88210 - Jordan Rivera - Mar 9, 2027 545 PM/TextSubmission-1.html
//
// The first number is the student's id in the course site. Two students can have the
// same name, never the same id.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import * as cheerio from 'cheerio';
import { Problem } from './pal-api.js';

const FOLDER_RE = /^(\d+)-(\d+)\s-\s(.+?)\s-\s([A-Z][a-z]{2,8}\.?\s\d{1,2},\s\d{4}\s\d{1,2}:?\d{2}\s?[AP]M)(?:\s-\s(.+))?$/;
const TEXT_RE = /\.(html?|txt)$/i;

// Names and words that a student chose, fit to print: on one line, without anything
// that could steer a terminal.
export const plain = (text) => text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();

// → { submissions, others }
//   submissions  [{ id, student, date, text, files }], `files` being the names of
//                what isn't text. id and student are null for a text file that says
//                nothing about who submitted it
//   others       what the zip or folder has besides, by name
export function readSubmissions(path) {
  const found = new Map();
  const others = [];
  for (const { parts, read } of filesOf(path)) {
    const leaf = parts.at(-1);
    const isText = TEXT_RE.test(leaf);
    const folder = parts.map((part) => FOLDER_RE.exec(part)).find(Boolean);
    if (!folder) {
      if (isText && parts.length === 1) found.set(path, { id: null, student: null, date: null, text: read(), files: [] });
      else if (!/^index\.html?$/i.test(leaf)) others.push(plain(leaf)); // the course site's own list
      continue;
    }
    const [name, id, number, student, date, rest] = folder;
    const key = `${id}-${number} ${date}`;
    // "Mar 9, 2027 545 PM", since a folder's name can't have a colon in it.
    const when = date.replace(/\s(\d{1,2}):?(\d{2})\s?([AP]M)$/, ', $1:$2 $3');
    if (!found.has(key)) found.set(key, { id, student: plain(student), date: when, text: '', files: [] });
    const submission = found.get(key);
    if (isText) submission.text += `${read()}\n`;
    else submission.files.push(plain(name === leaf && rest ? rest : leaf));
  }
  if (!found.size) {
    throw new Problem(`${path} has no submissions in it. Their folders are named like "20417-88210 - Jordan Rivera - Mar 9, 2027 545 PM".`);
  }
  return { submissions: [...found.values()], others };
}

// → [{ parts, read }] for a zip, a folder or one file. `parts` are the names on the
// way to a file, starting with `path`'s own, and read() gives its text.
function filesOf(path) {
  const file = (parts, bytes) => ({ parts, read: () => (/\.html?$/i.test(parts.at(-1)) ? htmlToText(decode(bytes())) : decode(bytes())) });
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat) throw new Problem(`There is no file ${path}.`);
  if (stat.isDirectory()) {
    return readdirSync(path, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.startsWith('.'))
      .map((f) => join(f.parentPath, f.name))
      .map((full) => file([basename(path), ...relative(path, full).split(sep)], () => readFileSync(full)));
  }
  if (/\.zip$/i.test(path)) return unzip(path).map(({ name, bytes }) => file([basename(path), ...name.split('/')], bytes));
  if (TEXT_RE.test(path)) return [file([basename(path)], () => readFileSync(path))];
  throw new Problem(`${path} is neither a zip, nor a folder, nor a text file (.txt or .html).`);
}

// The files in a zip as [{ name, bytes }], where bytes() unpacks one. Read here,
// because the Mac's own unzip stops at the first name with an accent in it.
function unzip(path) {
  const zip = readFileSync(path);
  const damaged = new Problem(`${path} is not a complete zip file. Download it again, or unzip it and give the folder instead.`);
  const files = [];
  try {
    const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    if (end < 0) throw damaged;
    let at = zip.readUInt32LE(end + 16);
    for (let n = zip.readUInt16LE(end + 10); n > 0; n -= 1) {
      if (zip.readUInt32LE(at) !== 0x02014b50) throw damaged;
      const [flags, method] = [zip.readUInt16LE(at + 8), zip.readUInt16LE(at + 10)];
      const crc = zip.readUInt32LE(at + 16);
      const [nameLength, extraLength, commentLength] = [28, 30, 32].map((i) => zip.readUInt16LE(at + i));
      const name = decode(zip.subarray(at + 46, at + 46 + nameLength), fromDos);
      const extra = zip.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength);
      const [size, packed, start] = bigNumbers(extra, [zip.readUInt32LE(at + 24), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 42)]);
      if (!name.endsWith('/') && !/^__MACOSX\/|(^|\/)\./.test(name)) files.push({ name, bytes: () => unpack({ name, flags, method, crc, size, packed, start }) });
      at += 46 + nameLength + extraLength + commentLength;
    }
  } catch {
    throw damaged;
  }
  return files;

  function unpack({ name, flags, method, crc, size, packed, start }) {
    if (flags & 1) throw new Problem(`${path} is locked with a password. Unzip it and give the folder instead.`);
    try {
      const data = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
      const raw = zip.subarray(data, data + packed);
      const bytes = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(size, 1) });
      if (crc32(bytes) === crc) return bytes;
    } catch { /* the same as a wrong checksum */ }
    throw new Problem(`${name} in ${path} can't be unpacked. Download the zip again, or unzip it and give the folder instead.`);
  }
}

// Numbers too big for their place in a zip's directory, or not known when it was
// started, are in the entry's extra data: only those, in the same order.
function bigNumbers(extra, numbers) {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2)) {
    if (extra.readUInt16LE(at) !== 1) continue;
    let next = at + 4;
    return numbers.map((n) => {
      if (n !== 0xffffffff) return n;
      next += 8;
      return Number(extra.readBigUInt64LE(next - 8));
    });
  }
  return numbers;
}

// Text is in UTF-8 nearly always, or else in what Windows used before it. For names
// in a zip that is what DOS used.
export function decode(bytes, older = (b) => new TextDecoder('windows-1252').decode(b)) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return older(bytes);
  }
}

const DOS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
const fromDos = (bytes) => Array.from(bytes, (b) => (b < 128 ? String.fromCharCode(b) : DOS[b - 128])).join('');

// HTML as text, with a line break wherever a browser would start a new line. Pictures
// leave a mark, since a screenshot may be all there is. It goes from element to element
// without calling itself: thousands of them inside each other would end that with an
// error, and the check of the whole class with it.
function htmlToText(html) {
  const text = [];
  const todo = [cheerio.load(html).root()[0]];
  while (todo.length) {
    const next = todo.pop();
    if (typeof next === 'string') text.push(next);
    else if (next.type === 'text') text.push(next.data);
    else if (next.name === 'br') text.push('\n');
    else if (next.name === 'img') text.push(' [picture] ');
    else if (!/^(script|style|head)$/.test(next.name)) {
      if (/^(p|div|li|tr|pre|h[1-6])$/.test(next.name)) todo.push('\n');
      if (/^t[dh]$/.test(next.name)) todo.push(' ');
      for (let child = next.lastChild; child; child = child.prev) todo.push(child);
    }
  }
  return text.join('');
}
