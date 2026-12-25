// The parts of the build that Eleventy doesn't do: one address for all scripts
// and styles of a build, the question bank as modules, and the whole site in one
// file for the service worker.
//
// Scripts and styles live under /assets/<stamp>/, and the stamp changes with any
// change to the site. A page can therefore only ever load the scripts it was
// built with; mixing two builds is what once left completions unsigned.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { forStudents, WEEK_FILE_RE } from './bank.js';

// Every file under a folder, as sorted relative paths. Hidden files are left out.
export function filesIn(dir) {
  const out = [];
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = join(d, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.push(relative(dir, path).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

// A short fingerprint of everything that goes into the site.
export function stampOf(root, extra = '') {
  const hash = createHash('sha256').update(extra);
  const add = (dir, files) => { for (const f of files) hash.update(`\n${f}\n`).update(readFileSync(join(dir, f))); };
  add(root, ['eleventy.config.js']);
  add(join(root, 'src'), filesIn(join(root, 'src')));
  const questions = join(root, 'content/questions');
  if (existsSync(questions)) add(questions, readdirSync(questions).filter((f) => WEEK_FILE_RE.test(f)).sort());
  return hash.digest('hex').slice(0, 10);
}

// The question bank as modules, for the pages that need more than one week:
//   bank/index.js  [{ week, title, draft, ids }], for counting
//   bank/all.js    [{ week, title, draft, questions }]
export function bankModules(bank) {
  const js = (x) => `export default ${JSON.stringify(x)};\n`;
  const weeks = bank.weeks.map((w) => ({ ...w, questions: w.questions.map(forStudents) }));
  return {
    'index.js': js(weeks.map(({ week, title, draft, questions }) => ({ week, title, draft, ids: questions.map((q) => q.id) }))),
    'all.js': js(weeks),
  };
}

// The same for one week, as JSON that is safe inside a <script> element.
export function weekData(w) {
  return JSON.stringify({ week: w.week, title: w.title, questions: w.questions.map(forStudents) }).replaceAll('<', '\\u003c');
}

export function writeBank(outDir, bank) {
  mkdirSync(outDir, { recursive: true });
  for (const [name, code] of Object.entries(bankModules(bank))) writeFileSync(join(outDir, name), code);
}

// A page script and everything it imports, so that the page can ask for all of
// it at once instead of discovering it one round trip at a time.
export function importsOf(entry, dir) {
  const found = new Set();
  const visit = (file) => {
    if (found.has(file)) return;
    found.add(file);
    if (!existsSync(join(dir, file))) return; // generated
    for (const [, , path] of readFileSync(join(dir, file), 'utf8').matchAll(/^\s*(import|export)\b[^'"\n]*?(?:\n[^'"]*?)?['"](\.[^'"]+)['"]/gm)) {
      visit(posix.join(posix.dirname(file), path));
    }
  };
  visit(entry);
  return [...found];
}

// The service worker keeps every page and file of its build, so that the whole
// site opens without a connection. Everything that is text comes to it in one piece,
// site.json: { stamp, files: { address: [type, text] } }. A class that opens the site
// together is one address on the internet, and a host that gets thousands of requests
// from one address in a minute may take it for an attack and shut it out.
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', ics: 'text/calendar', webmanifest: 'application/manifest+json' };

export function writeServiceWorker(outDir, source, stamp) {
  const files = {};
  const fonts = [];
  for (const f of filesIn(outDir)) {
    if (/^(sw\.js|404\.html|assets\/icons\/.*)$/.test(f)) continue;
    const [address, kind] = [`/${f.replace(/(^|\/)index\.html$/, '$1')}`, f.split('.').pop()];
    if (kind === 'woff2') fonts.push(address);
    else if (TYPES[kind]) files[address] = [`${TYPES[kind]}; charset=utf-8`, readFileSync(join(outDir, f), 'utf8')];
    else throw new Error(`${f}: the service worker can't store this kind of file yet (TYPES in src/lib/site-build.js)`);
  }
  const all = `assets/${stamp}/site.json`;
  const build = { stamp, all: `/${all}`, files: Object.keys(files), fonts };
  const code = readFileSync(source, 'utf8').replace('const BUILD = null;', `const BUILD = ${JSON.stringify(build)};`);
  if (!code.includes(stamp)) throw new Error('sw.js: the place for the file list is missing');
  mkdirSync(dirname(join(outDir, all)), { recursive: true });
  writeFileSync(join(outDir, all), JSON.stringify({ stamp, files }));
  writeFileSync(join(outDir, 'sw.js'), code);
}

// The same with something changed in it, for servers that change what they send
// (scripts/lib/serve.js, tests/e2e/line.js): `change(address, text)`.
export function changeAll(json, change) {
  const { stamp, files } = JSON.parse(json);
  return JSON.stringify({ stamp, files: Object.fromEntries(Object.entries(files).map(([address, [type, text]]) => [address, [type, String(change(address, text))]])) });
}
