// What the browser tests are made of: the real build, served with the real API,
// opened in real browsers. A device is a browser context of its own, with its own
// storage and cookies.
//
// The browsers come with `npx playwright install`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devices } from 'playwright';

export { chromium, firefox, webkit } from 'playwright';
export { serve } from '../../scripts/lib/serve.js';

const ROOT = join(import.meta.dirname, '../..');

// Build the site, with the weeks that aren't published yet, into a folder of its own.
export function build({ drafts = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pal9000-'));
  const made = spawnSync('npx', ['eleventy', `--output=${dir}`, '--quiet'], { cwd: ROOT, env: { ...process.env, PAL_PREVIEW: drafts ? '1' : '' }, encoding: 'utf8' });
  if (made.status !== 0) throw new Error(made.stderr || made.stdout);
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

// A phone, with about as much of it as is left when Safari shows its bars.
export const PHONE = { ...devices['iPhone 13'], viewport: { width: 390, height: 664 } };
export const LAPTOP = { viewport: { width: 1280, height: 800 } };

// Give the tests of this semester dates, in what the browser is sent. All other dates
// are taken out, so that a scenario runs the same whatever term.js says by now.
//   serve(dir, { rewrite: withDates({ 1: '2027-03-09', 2: '2027-05-25' }) })
export const withDates = (dates) => (path, body) => (!path.endsWith('/js/term.js') ? body
  : body.toString()
    .replace(/\{ set: (\d+),(.*?)testDate: (?:null|'[^']*')(.*?)due: (?:null|'[^']*')/g, (all, set, before, after) => (
      `{ set: ${set},${before}testDate: ${dates[set] ? `'${dates[set]}'` : null}${after}due: null`))
    .replace(/export const OPENS = \{[^}]*\}/, 'export const OPENS = {}'));

// The page has drawn what it knows about the student.
export const drawn = (page) => page.waitForFunction(() => document.documentElement.dataset.ready === '');

export async function open(page, url) {
  await page.goto(url);
  await drawn(page);
}

// Which answer is right, for the question on screen.
const answerKey = (page) => page.evaluate(async () => {
  const id = document.querySelector('.ask').id.replace(/-ask$/, '');
  const week = document.getElementById('week-data');
  const script = document.querySelector('script[type="module"][src^="/assets/"]').src;
  const questions = week ? JSON.parse(week.textContent).questions : (await import(new URL('bank/all.js', script))).default.flatMap((w) => w.questions);
  return questions.find((q) => q.id === id).answer;
});

const DOUBLE_TAP = 450; // the page ignores a second tap that comes too soon

// Answer the question on screen, rightly or wrongly, and go on to the next one.
export async function answer(page, right = true, { next = true } = {}) {
  const key = await answerKey(page);
  await page.locator(right ? `.option input[value="${key}"]` : `.option input:not([value="${key}"])`).first().check({ force: true });
  await page.waitForTimeout(DOUBLE_TAP);
  await page.locator('.dock .btn').click();
  if (next) await goOn(page);
}
export async function goOn(page) {
  await page.waitForTimeout(DOUBLE_TAP);
  await page.locator('.dock .btn').click();
}

// What PAL says to an answer.
export const RIGHT = 'Affirmative. That’s right.';
export const WRONG = 'I’m sorry. That’s not it.';

// Until the header says that everything is on the server.
export const saved = (page) => page.waitForFunction(() => [...document.querySelectorAll('[data-lamp-text]')].some((n) => /^Saved\b/.test(n.textContent)), null, { timeout: 20_000 });

// What the page holds of the student's progress.
export const progress = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => /^pal9000\.doc\.\w+$/.test(k));
  return key ? JSON.parse(localStorage.getItem(key)).doc : null;
});

// Safari's clean-up: everything a script has stored is gone, cookies stay. (The page
// may not store anything after that: it would write its copy back as it is left.)
export const wipe = (page) => page.evaluate(async () => {
  Storage.prototype.setItem = () => {};
  localStorage.clear();
  sessionStorage.clear();
  for (const name of await caches.keys()) await caches.delete(name);
  for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
});
