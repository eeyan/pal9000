// The site as it is built, twice: as published, and with the weeks that aren't
// published yet, as in a preview. Each into a folder of its own.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exec, execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import * as cheerio from 'cheerio';
import * as yaml from 'js-yaml';
import site from '../../src/_data/site.js';
import { SETS, WEEKS } from '../../src/assets/js/term.js';
import { loadBank, WEEK_FILE_RE } from '../../src/lib/bank.js';
import { filesIn } from '../../src/lib/site-build.js';

const ROOT = join(import.meta.dirname, '../..');
const sites = {};

async function build(name, preview) {
  const dir = mkdtempSync(join(tmpdir(), 'pal9000-site-'));
  sites[name] = { dir };
  await promisify(exec)(`npx eleventy --output=${dir} --quiet`, { cwd: ROOT, env: { ...process.env, CONTEXT: '', PAL_PREVIEW: preview ? '1' : '' } });
  const files = filesIn(dir);
  const read = (path) => readFileSync(join(dir, path), 'utf8');
  sites[name] = {
    dir, files, read, bank: loadBank(undefined, { drafts: preview }),
    pages: files.filter((f) => f.endsWith('.html')).map((file) => ({ file, $: cheerio.load(read(file)) })),
    stamp: files.find((f) => f.endsWith('/js/app.js')).split('/')[1],
  };
}

beforeAll(() => Promise.all([build('published', false), build('preview', true)]), 60_000);
afterAll(() => { for (const { dir } of Object.values(sites)) rmSync(dir, { recursive: true, force: true }); });

describe.each(['published', 'preview'])('%s', (name) => {
  const each = (fn) => { for (const page of sites[name].pages) fn(page.$, page.file); };
  const has = (path) => {
    const clean = decodeURIComponent(path.split(/[?#]/)[0]).slice(1);
    return sites[name].files.includes(clean.endsWith('/') || clean === '' ? `${clean}index.html` : clean);
  };

  it('no link, script, style or picture leads nowhere', () => {
    each(($, file) => {
      const urls = $('[href], [src]').map((_, el) => $(el).attr('href') ?? $(el).attr('src')).get();
      for (const url of urls.filter((u) => u.startsWith('/') && !u.startsWith('/api/'))) expect(has(url), `${file} → ${url}`).toBe(true);
    });
  });

  it('every page has one heading, a title of its own, and ids that are used once', () => {
    const titles = [];
    each(($, file) => {
      expect($('h1').length, file).toBe(1);
      expect($('html').attr('lang'), file).toBe('en');
      expect($('main').length, file).toBe(1);
      titles.push($('title').text());
      const ids = $('[id]').map((_, el) => $(el).attr('id')).get();
      expect(ids.filter((id, i) => ids.indexOf(id) !== i), file).toEqual([]);
    });
    expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([]);
  });

  it('nothing on a page is stopped by the security policy the host sends', () => {
    const policy = /Content-Security-Policy = "(.*)"/.exec(readFileSync(join(ROOT, 'netlify.toml'), 'utf8'))[1];
    each(($, file) => {
      expect($('script:not([src]):not([type="application/json"])').length, `${file}: script in the page`).toBe(0);
      expect($('style, [style]').length, `${file}: style in the page`).toBe(0);
      expect($('script[src^="http"], link[rel="stylesheet"][href^="http"]').length, `${file}: code from elsewhere`).toBe(0);
      const counter = $('meta[name="visits"]').attr('data-to');
      if (counter) expect(/connect-src ([^;]*)/.exec(policy)[1], file).toContain(new URL(counter).origin);
      $('*').each((_, el) => { expect(Object.keys(el.attribs).filter((a) => a.startsWith('on')), file).toEqual([]); });
    });
  });

  it('a page only ever asks for scripts and styles of its own build', () => {
    each(($, file) => {
      const urls = $('script[src^="/assets/"], link[rel="modulepreload"], link[rel="stylesheet"]').map((_, el) => $(el).attr('src') ?? $(el).attr('href')).get();
      expect(urls.length, file).toBeGreaterThan(1);
      for (const url of urls) expect(url, file).toMatch(new RegExp(`^/assets/${sites[name].stamp}/`));
    });
  });

  it('works offline: the service worker knows every page and file, and nothing that isn\'t there', () => {
    const { stamp, all, files, fonts } = JSON.parse(/const BUILD = (.*?);\s*\/\//.exec(sites[name].read('sw.js'))[1]);
    const known = [...files, ...fonts];
    for (const path of known) expect(has(path), path).toBe(true);
    const pages = sites[name].files.filter((f) => f.endsWith('index.html')).map((f) => `/${f.replace(/index\.html$/, '')}`);
    const code = sites[name].files.filter((f) => /^assets\/.*\.(js|css|woff2)$/.test(f)).map((f) => `/${f}`);
    expect([...pages, ...code].filter((path) => !known.includes(path))).toEqual([]);

    const piece = JSON.parse(sites[name].read(all.slice(1)));
    expect([piece.stamp, Object.keys(piece.files)]).toEqual([stamp, files]);
    for (const [path, [type, text]] of Object.entries(piece.files)) {
      expect(text, path).toBe(sites[name].read(path.endsWith('/') ? `${path.slice(1)}index.html` : path.slice(1)));
      if (path.endsWith('/')) expect(type, path).toBe('text/html; charset=utf-8');
    }
  });

  it('pages that can carry a code in their address leave the visit counter out', () => {
    each(($, file) => expect($('meta[name="visits"]').length, file).toBe(/^(connect|settings)\//.test(file) ? 0 : 1));
  });

  it('has a page for each of its weeks, linked from Practice under the right test', () => {
    const { bank, pages } = sites[name];
    const $home = pages.find((p) => p.file === 'index.html').$;
    for (const s of SETS) {
      const linked = $home(`[data-set="${s.set}"] [data-week]`).map((_, el) => Number($home(el).attr('data-week'))).get();
      expect(linked).toEqual(bank.weeks.map((w) => w.week).filter((n) => s.weeks.includes(n)));
    }
    for (const w of bank.weeks) {
      expect(WEEKS).toContain(w.week);
      const { $ } = pages.find((p) => p.file === `week-${w.week}/index.html`);
      expect(JSON.parse($('#week-data').text()).questions.map((q) => q.id)).toEqual(w.questions.map((q) => q.id));
    }
  });
});

it('nothing of an unpublished week, a rejected question or one waiting for a check is published', () => {
  const { files, read } = sites.published;
  const dir = join(ROOT, 'content/questions');
  const held = [];
  for (const f of readdirSync(dir).filter((x) => WEEK_FILE_RE.test(x))) {
    const doc = yaml.load(readFileSync(join(dir, f), 'utf8'));
    for (const q of doc.questions ?? []) if (doc.published === false || q.check || !['accepted', 'edited'].includes(q.status)) held.push(q.id);
  }
  const all = files.filter((f) => /\.(html|js|json)$/.test(f)).map(read).join('\n');
  expect(held.filter((id) => all.includes(`"${id}"`))).toEqual([]);
});

it('the old address sends everybody on to the new one, and takes its service worker away', () => {
  const rules = readFileSync(join(ROOT, 'netlify.toml'), 'utf8').split('[[redirects]]').slice(1)
    .map((rule) => Object.fromEntries([...rule.matchAll(/^ {2}(\w+) = (.+)$/gm)].map(([, name, value]) => [name, JSON.parse(value)])));
  // The host goes by the first rule that fits.
  expect(rules).toEqual([
    { from: 'https://pal9000.netlify.app/sw.js', to: '/sw-gone.js', status: 200, force: true },
    { from: 'https://pal9000.netlify.app/*', to: `${site.origin}/:splat`, status: 302, force: true },
  ]);
  const { files, read } = sites.published;
  expect(files).toContain('sw-gone.js');
  expect(read('sw.js')).not.toContain('sw-gone.js'); // nothing to store for offline use
});

it('the app can be installed, and a link to it has a picture', () => {
  const { read, dir, pages } = sites.published;
  const manifest = JSON.parse(read('manifest.webmanifest'));
  expect(manifest).toMatchObject({ id: '/', start_url: '/', display: 'standalone' });
  for (const icon of manifest.icons) expect(existsSync(join(dir, icon.src)), icon.src).toBe(true);
  for (const s of manifest.shortcuts) expect(existsSync(join(dir, s.url, 'index.html')), s.url).toBe(true);
  expect(existsSync(join(dir, new URL(pages[0].$('meta[property="og:image"]').attr('content')).pathname))).toBe(true);
});

// The words students read, in the pages and in the scripts that fill them in.
it('the site says nothing of grades, or of the companies behind it', () => {
  const { pages, files, read } = sites.published;
  const words = pages.filter((p) => !p.file.startsWith('week-')).map((p) => p.$('body').text());
  const strings = files.filter((f) => /\/js\/[^/]+\.js$/.test(f)).map((f) => read(f).replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, ''));
  for (const text of [...words, ...strings]) {
    expect(text.match(/extra[- ]credit|\bgrad(?:e|es|ed|ing)\b|netlify|umami|resend|cloudflare/gi) ?? []).toEqual([]);
  }
});

it('course material and uncurated questions are not in git', () => {
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
  expect(tracked.filter((f) => f.startsWith('content/sources/') && f !== 'content/sources/README.md')).toEqual([]);
  expect(tracked.filter((f) => f.endsWith('.candidates.yaml'))).toEqual([]);
});
