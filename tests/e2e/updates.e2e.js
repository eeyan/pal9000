// The site is updated, or stored for offline use, while the connection does what it does
// on a train or in a café, and while someone is in the middle of a week.
import assert from 'node:assert/strict';
import { answer, open, saved } from './kit.js';

const text = (page, selector) => page.locator(selector).first().textContent();
const at = (page) => text(page, '.quiz-n');
const versionOf = (page) => page.evaluate(() => document.querySelector('script[type="module"]').src.split('/')[4]);

async function until(what, fn) {
  const end = Date.now() + 15_000;
  while (!await fn()) {
    if (Date.now() > end) throw new Error(`waited in vain until ${what}`);
    await new Promise((done) => { setTimeout(done, 50); });
  }
}

// The worker that stores the site: is one still at it, and did it get done?
const storing = (page) => page.evaluate(async () => {
  const worker = await navigator.serviceWorker.getRegistration();
  return Boolean(worker?.installing || worker?.waiting);
});
const stored = (page) => page.evaluate(async () => {
  const { active } = await navigator.serviceWorker.ready;
  if (active.state !== 'activated') await new Promise((done) => { active.addEventListener('statechange', done); });
});
const lookForUpdate = (page) => page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
// The page has heard that there is a new version.
const heard = (page) => page.evaluate(() => new Promise((done) => { navigator.serviceWorker.addEventListener('message', () => done(), { once: true }); }));

const turn = (page, hidden) => page.evaluate((away) => {
  Object.defineProperty(document, 'hidden', { value: away, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const putAway = (page) => turn(page, true);
const comeBack = (page) => turn(page, false);

// The whole site in one piece, which the worker asks for.
const allOfIt = (path) => path.endsWith('/site.json');

// A phone that has been here before: the whole site is stored on it, and one answer.
async function visited(t) {
  const [line, page] = [await t.line(), await t.phone()];
  const go = (path) => open(page, line.url + path);
  await go('/week-1/');
  await answer(page);
  await saved(page);
  await stored(page);
  return { line, page, go };
}

export default [
  {
    name: 'a sign-in page that answers while the site is being stored does not end up in place of its files',
    local: true,
    async run(t) {
      const [line, page] = [await t.line(), await t.phone()];
      line.trouble = () => (line.asked.includes('/sw.js') ? 'portal' : null);
      await open(page, `${line.url}/week-1/`);
      await until('the worker has asked for the files', () => line.asked.some(allOfIt));
      await until('it has given up', async () => !await storing(page));

      line.trouble = () => null;
      await open(page, `${line.url}/`);
      await stored(page);
      line.trouble = () => 'drop';
      await open(page, `${line.url}/week-2/`);
      assert.match(await at(page), /^Question 1 of/);
      // Firefox says so when a font turns out to be the sign-in page. The next page asks for it again.
      t.errors.splice(0, t.errors.length, ...t.errors.filter((e) => !/downloadable font: rejected/.test(e)));
    },
  },
  {
    name: 'between two stations only one page is waited for; once the connection is back, at most one old page is shown',
    local: true,
    async run(t) {
      const { line, page, go } = await visited(t);
      line.trouble = () => 'stall';
      await go('/week-2/');
      for (const path of ['/', '/week-1/']) {
        const from = Date.now();
        await go(path);
        assert.ok(Date.now() - from < 2_000, `${path} took ${Date.now() - from} ms`);
      }
      assert.match(await at(page), /^Question 2 of/);

      line.publish();
      line.trouble = (path) => (path === '/sw.js' ? 'drop' : null); // no new worker to help
      await go('/week-1/');
      await go('/week-1/');
      assert.equal(await versionOf(page), line.stamp);
      assert.match(await at(page), /^Question 2 of/);
    },
  },
  {
    name: 'a new version whose scripts never arrive: the one before comes back by itself, with the answers',
    browsers: ['webkit'],
    local: true,
    async run(t) {
      const { line, page } = await visited(t);
      const before = line.stamp;
      line.publish();
      line.trouble = (path) => (path.includes(line.stamp) || path === '/sw.js' ? 'stall' : null);
      await page.goto(`${line.url}/week-1/`, { waitUntil: 'commit' });
      await page.getByText('Question 2 of').waitFor({ timeout: 20_000 });
      assert.equal(await versionOf(page), before);
      const expected = /too slow|Cannot load/;
      t.errors.splice(0, t.errors.length, ...t.errors.filter((e) => !expected.test(e)));
    },
  },
  {
    name: 'a new version leaves an answer that is chosen alone, and takes over when the page is put away',
    local: true,
    async run(t) {
      const { line, page } = await visited(t);
      const before = line.stamp;
      await page.locator('.option input').nth(2).check({ force: true });
      line.publish();
      const news = heard(page);
      await lookForUpdate(page);
      await news;
      await putAway(page);
      await comeBack(page);
      assert.deepEqual([await versionOf(page), await page.locator('.option input:checked').count()], [before, 1]);

      await page.locator('.dock .btn').click();
      const verdict = await text(page, '.verdict');
      await Promise.all([page.waitForEvent('load'), putAway(page)]);
      await until('the page is drawn', () => page.locator('.verdict').count());
      assert.deepEqual([await versionOf(page), await at(page), await text(page, '.verdict')], [line.stamp, (await at(page)).replace(/\d+/, '2'), verdict]);
    },
  },
  {
    name: 'a new version of which only a part arrived, and then no connection: the whole site still opens',
    local: true,
    async run(t) {
      const { line, page, go } = await visited(t);
      const before = line.stamp;
      line.publish();
      line.trouble = (path) => (allOfIt(path) ? 'cut' : null);
      const from = line.asked.length;
      await lookForUpdate(page).catch(() => {}); // (some browsers say that it failed, some don't)
      await until('the worker has given up', async () => line.asked.slice(from).some(allOfIt) && !await storing(page));

      line.trouble = () => 'drop';
      await go('/review/');
      await go('/week-1/');
      assert.equal(await versionOf(page), before);
      assert.match(await at(page), /^Question 2 of/);
      line.trouble = () => null;
      await go('/week-1/');
      await stored(page);
      assert.equal(await versionOf(page), line.stamp);
    },
  },
  {
    name: 'the site has moved: the old address sends a phone on to the same page, and opens nothing old in a tunnel',
    local: true,
    async run(t) {
      const { line, page } = await visited(t);
      line.movedTo = t.site.url;
      const from = line.asked.length;
      await open(page, `${line.url}/week-2/?a=1#main`);
      assert.equal(page.url(), `${t.site.url}/week-2/?a=1#main`);

      // The browser looks for a new worker a moment after the visit.
      await until('the old address was asked for its worker', () => line.asked.slice(from).includes('/sw.js'));
      line.trouble = () => 'drop';
      await until('nothing stored opens there', () => page.goto(`${line.url}/week-1/`).then(() => false, () => true));
    },
  },
  {
    name: 'a new version does not reload a page that has answers nobody else has, because the storage is full',
    browsers: ['chromium'],
    local: true,
    async run(t) {
      const { line, page } = await visited(t);
      await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
      line.trouble = (path) => (path.startsWith('/api/') ? 500 : null);
      await answer(page);
      line.publish();
      const news = heard(page);
      await lookForUpdate(page);
      await news;
      await putAway(page);
      await comeBack(page);
      assert.match(await at(page), /^Question 3 of/);

      line.trouble = () => null;
      await saved(page);
      await page.clock.setFixedTime(Date.now() + 90_000); // so that it asks the server again
      await Promise.all([page.waitForEvent('load'), putAway(page)]);
      await page.getByText('Question 3 of').waitFor();
      assert.equal(await versionOf(page), line.stamp);
    },
  },
];
