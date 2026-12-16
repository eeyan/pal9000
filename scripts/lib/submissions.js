// Read hand-in files for scripts/verify.js.
//
// A plain text file is one or many pasted logs with nobody attached to them.
// A .zip is the LMS's bulk download of an assignment's submissions: every
// entry is named for the student who submitted it, so each log found inside
// is tied to that student — the name to enter points against, whatever the
// log's own NAME line says.
//
// Entry names look like
//   "12345-67890 - Jordan Rivera - Dec 15, 2026 545 PM/TextSubmission-….html"
// (as a folder per submission, or flattened with " - " before the file name).
// Text-box submissions arrive as HTML; anything else is an attachment.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import * as cheerio from 'cheerio';

const ENTRY_RE = /^\d+-\d+ - (.+?) - [A-Z][a-z]{2,8}\.? \d{1,2}, \d{4} \d{1,2}:?\d{2} ?[AP]M(?: - (.+))?$/;
const TEXT_EXT_RE = /\.(html?|txt)$/i;

// "id-id - Student Name - date[ - file]" → { student, file }; null if the
// entry isn't named that way (the zip's own index.html, stray files).
export function parseEntryName(name) {
  const m = ENTRY_RE.exec(name);
  return m ? { student: m[1].trim(), file: m[2] ?? null } : null;
}

// HTML → text with the line breaks a pasted log needs (one record per line).
export function htmlToText(html) {
  const $ = cheerio.load(html);
  $('script, style, head').remove();
  $('br').replaceWith('\n');
  $('p, div, li, tr, pre, h1, h2, h3, h4, h5, h6').each((_, el) => { $(el).append('\n'); });
  return $.root().text().replace(/ /g, ' ');
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// → [{ student: string|null, text: string, attachments: string[] }]
// One item per submission (zip) or one for the whole file (plain text).
export function readSubmissions(path) {
  if (!/\.zip$/i.test(path)) return [{ student: null, text: readFileSync(path, 'utf8'), attachments: [] }];

  // Every entry is listed, but only the text ones are extracted: attachments
  // are reported by name, and their file names (screenshots especially) can
  // carry bytes the file system refuses.
  const entries = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter((e) => e && !e.endsWith('/'));
  const bySubmission = new Map(); // entry name → item
  const itemFor = (parts) => {
    // The student is in whichever path part carries the "id-id - name - date" shape.
    const key = parts.find((p) => parseEntryName(p));
    if (!key) return null;
    const hit = parseEntryName(key);
    if (!bySubmission.has(key)) bySubmission.set(key, { student: hit.student, text: '', attachments: [] });
    return { item: bySubmission.get(key), leaf: hit.file ?? parts[parts.length - 1] };
  };
  for (const entry of entries) {
    const found = itemFor(entry.split('/'));
    if (found && !TEXT_EXT_RE.test(found.leaf)) found.item.attachments.push(found.leaf);
  }

  const dir = mkdtempSync(join(tmpdir(), 'pal-subs-'));
  try {
    try {
      execFileSync('unzip', ['-qq', '-o', '-C', path, '*.html', '*.htm', '*.txt', '-d', dir], { stdio: 'pipe' });
    } catch (err) {
      // 11 = nothing matched (a zip of attachments only). Anything else is real.
      if (err.status !== 11) throw new Error(`unzip failed on ${path}: ${String(err.stderr).trim().split('\n')[0]}`);
    }
    for (const file of walk(dir)) {
      const found = itemFor(relative(dir, file).split(sep));
      if (!found) continue;
      const raw = readFileSync(file, 'utf8');
      found.item.text += `\n${/\.html?$/i.test(found.leaf) ? htmlToText(raw) : raw}\n`;
    }
    return [...bySubmission.values()];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Loose "is this the same person" for a typed NAME against the LMS's name:
// same words in any order, ignoring case, accents and punctuation, and
// allowing one side to carry extra words (middle name, second surname).
export function sameStudent(a, b) {
  const words = (s) => new Set(String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const [x, y] = [words(a), words(b)];
  if (x.size === 0 || y.size === 0) return false;
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  return [...small].every((w) => big.has(w));
}
