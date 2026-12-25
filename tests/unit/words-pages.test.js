// Help, Privacy and Accessibility: that students can read them, and that what they
// say is true. Checked for every way the site can be set up in term.js.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import nunjucks from 'nunjucks'; // the engine that Eleventy brings along
import { FEWEST } from '../../server/stats.js';
import term from '../../src/_data/term.js';
import { emptyDoc, INTERVALS_DAYS } from '../../src/assets/js/doc.js';
import { PRACTICE_TEST_DAYS } from '../../src/assets/js/status.js';
import { GOAL, TERM } from '../../src/assets/js/term.js';

const ROOT = join(import.meta.dirname, '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

const DATE = { forgetAfter: '2027-06-30', forgetAfterLong: 'Wednesday, June 30, 2027' };
const NO_DATE = { forgetAfter: null, forgetAfterLong: null };
const SETUPS = {
  online: { serverCopy: true, ...DATE },
  'online, no date yet': { serverCopy: true, ...NO_DATE },
  'device only': { serverCopy: false, ...DATE },
  'device only, no date yet': { serverCopy: false, ...NO_DATE },
};
const PAGES = ['help', 'privacy', 'accessibility'];

const engine = new nunjucks.Environment(null, { autoescape: true, throwOnUndefined: true });
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

// → { $, pieces }: the page, and the text of each heading, paragraph and list item
function render(page, setup) {
  const template = read(`src/${page}.njk`).split(/^---$/m)[2];
  const $ = cheerio.load(engine.renderString(template, { term: { ...term(), ...SETUPS[setup] } }));
  return { $, pieces: $('h1, h2, h3, p, li').map((_, el) => oneLine($(el).text())).get() };
}

describe.each(PAGES.flatMap((page) => Object.keys(SETUPS).map((setup) => [page, setup])))('%s, %s', (page, setup) => {
  const { $, pieces } = render(page, setup);

  it('has no sentence that is too long for someone reading in a second language', () => {
    const sentences = pieces.flatMap((text) => text.split(/(?<=[.?!:])\s+/));
    expect(sentences.length).toBeGreaterThan(10);
    expect(sentences.filter((s) => s.split(' ').length > 30)).toEqual([]);
  });

  it('names no company behind the site, and says nothing of grades', () => {
    const banned = /netlify|umami|resend|cloudflare|hetzner|github|google|amazon|\bgrad(?:e|es|ed|ing)\b|\bpoints\b|\bcredits?\b/i;
    expect(pieces.filter((text) => banned.test(text))).toEqual([]);
  });

  it('has its headings in order, and nothing empty', () => {
    expect($('h1').length).toBe(1);
    expect($('h1, h2, h3').first().is('h1')).toBe(true);
    expect($('h2:not([id])').length).toBe(0);
    expect(pieces.filter((text) => !text)).toEqual([]);
    expect($('ul, ol').filter((_, el) => $(el).children('li').length === 0).length).toBe(0);
  });

  it('a link to a part of a page leads there', () => {
    for (const href of $('a[href*="#"]').map((_, el) => $(el).attr('href')).get()) {
      const [, there, id] = /^(?:\/([\w-]+)\/)?#([\w-]+)$/.exec(href);
      expect((there ? cheerio.load(read(`src/${there}.njk`)) : $)(`#${id}`).length, href).toBe(1);
    }
  });

  if (!SETUPS[setup].serverCopy) {
    it('does not speak of a copy online when there is none', () => {
      expect(pieces.filter((text) => /recovery key|show code|connect this device|connecting|online cop|class totals|\blocked/i.test(text))).toEqual([]);
      expect($('a[href^="/connect/"], a[href="/settings/#key"], a[href="/settings/#devices"]').length).toBe(0);
    });
  }
});

it('the list at the top of Help has every question that the page answers', () => {
  const { $ } = render('help', 'online');
  const list = $('nav a').map((_, el) => `${$(el).attr('href')} ${$(el).text()}`).get();
  expect(list).toEqual($('h2').map((_, el) => `#${$(el).attr('id')} ${$(el).text()}`).get());
});

it('Help gives the numbers that the site goes by', () => {
  const help = render('help', 'online').pieces.join('\n');
  const [first, second, third] = INTERVALS_DAYS;
  expect(help).toContain(`at least ${Math.round(GOAL * 100)}% of your answers`);
  expect(help).toContain(`comes back after ${first} day, then ${second}, then ${third}.`);
  expect(help).toContain(`comes back once, after ${third} days.`);
  expect(PRACTICE_TEST_DAYS, '"two weeks before each test"').toBe(14);
});

describe('docs/PRIVACY-FACTS.md', () => {
  // Its tables: a sentence from the page, what makes it true, what checks it.
  const parts = read('docs/PRIVACY-FACTS.md').split(/^## /m).slice(1);
  const rows = parts.flatMap((part) => {
    const setups = {
      'In every case': ['online', 'device only'], 'With a copy online': ['online'], 'With everything on the device': ['device only'], 'Before there is a date': ['online, no date yet'],
    }[part.split('\n')[0]];
    return part.split('\n').filter((line) => /^\| (?!On the page|---)/.test(line)).map((line) => {
      const [, claim, because, checked] = line.split(/\s*\|\s*/);
      return { claim: claim.replaceAll('{lms}', TERM.lms).replaceAll('{school}', TERM.school).replaceAll('{date}', DATE.forgetAfterLong), because, checked, setups };
    });
  });
  const claimsFor = (setup) => rows.filter((r) => r.setups.includes(setup)).map((r) => r.claim);

  it.each(Object.keys(SETUPS))('every claim is on the Privacy page word for word: %s', (setup) => {
    const { pieces } = render('privacy', setup);
    expect(claimsFor(setup).filter((claim) => !pieces.some((text) => text.includes(claim)))).toEqual([]);
  });

  it.each(['online', 'device only'])('the Privacy page claims nothing else: %s', (setup) => {
    const { $ } = render('privacy', setup);
    const claims = claimsFor(setup).sort((a, b) => b.length - a.length); // a short one can be part of a long one
    const others = $('p, li').map((_, el) => claims.reduce((text, claim) => text.replace(claim, ''), oneLine($(el).text())).trim()).get();
    expect(others.filter((text) => text && !text.endsWith(':'))).toEqual([]);
  });

  it('the files and tests it names are there', () => {
    const missing = new Set();
    for (const { because, checked } of rows) {
      for (const [, path] of `${because} ${checked}`.matchAll(/`((?:docs|scripts|server|src|tests)\/[\w./-]+)`/g)) if (!existsSync(join(ROOT, path))) missing.add(path);
      for (const [, path, names] of checked.matchAll(/`(tests\/[\w./-]+)` ((?:“[^”]+”(?:, )?)+)/g)) {
        const source = existsSync(join(ROOT, path)) ? read(path).replaceAll('\\\'', '\'') : '';
        for (const [, name] of names.matchAll(/“([^”]+)”/g)) if (!source.includes(name)) missing.add(`${path}: ${name}`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});

// What the Privacy page lists as saved is the whole document. Something new in it
// belongs in that list too.
it('nothing is saved that the Privacy page does not mention', () => {
  expect(Object.keys(emptyDoc(TERM.id)).sort()).toEqual(['days', 'done', 'handed', 'keys', 'notes', 'open', 'review', 'seen', 'stars', 'term', 'tests', 'v']);
});

it('the numbers on the Privacy page are the ones in the code', () => {
  const privacy = render('privacy', 'online').pieces.join('\n');
  const days = (path, name) => new RegExp(`const ${name} = (\\d+)(?:;| \\* 86_400_000;)`).exec(read(path))?.[1];
  expect(privacy).toContain(`when at least ${FEWEST} students have finished the week`);
  expect(privacy).toContain(`each is deleted after ${days('server/api.js', 'COPY_DAYS')} days`);
  expect(privacy).toContain(`up to ${days('server/api.js', 'PASS_DAYS')} days after your last visit`);
  expect(privacy).toContain(`waits on your device for up to ${days('src/assets/js/outbox.js', 'KEEP_MS')} days`);
});

it('no page asks for an email address or a password', () => {
  const pages = readdirSync(join(ROOT, 'src')).filter((f) => f.endsWith('.njk')).map((f) => `src/${f}`);
  const scripts = readdirSync(join(ROOT, 'src/assets/js')).filter((f) => f.endsWith('.js')).map((f) => `src/assets/js/${f}`);
  expect([...pages, ...scripts].filter((path) => /(type|autocomplete)["']?\s*[:=]\s*["'](email|tel|password|username|current-password|new-password)/.test(read(path)))).toEqual([]);
});
