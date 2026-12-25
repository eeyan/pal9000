// Ways to lose a student's work, or to say "Saved" when it isn't.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { noteOf } from '../../src/assets/js/doc.js';
import { answer, chromium, firefox, open, progress, saved } from './kit.js';
import { answerAll, DAY, idsOf, onDevice, someone } from './semester.js';

const MINUTE = 60_000;
const ids = idsOf(1);
const of = ids.length;
const started = (how) => answerAll(someone(), 'week-1', ids, { at: Date.now() - 60 * MINUTE, mode: 'week', ...how }).doc;

const text = (page, selector) => page.locator(selector).first().textContent();
const at = (page) => text(page, '.quiz-n');
// (On a wide screen PAL adds a few words of its own.)
const lamp = (page) => page.locator('.site-head [data-lamp-text]').evaluate((n) => n.firstChild?.textContent ?? '');
const answers = async (page) => Object.keys(Object.values((await progress(page)).open['week-1'].starts)[0].picks);

// A browser that has nothing left of this student but the cookies: after Safari has
// cleared what scripts stored, or a new app on the home screen.
const cookiesOnly = async (page) => ({ storageState: { cookies: await page.context().cookies(), origins: [] } });

// The page saves now, and not a few seconds after the last answer.
const save = (page) => page.evaluate(async () => {
  const { sync } = await import(new URL('app.js', document.querySelector('script[type="module"][src^="/assets/"]').src));
  await sync.run();
});

// In Settings: the recovery key, put somewhere (the clipboard is that of whoever sits at
// this computer, so it stays out of it), or a new one instead.
const button = (page, name) => page.getByRole('button', { name, exact: true }).last();
const asksForKey = (page) => page.getByText('You have not saved your key yet.').isVisible();
async function keepKey(page) {
  await page.evaluate(() => { navigator.clipboard.writeText = async () => {}; });
  if (!await button(page, 'Copy').isVisible()) await button(page, 'Show my recovery key').click();
  await button(page, 'Copy').click();
  await page.locator('#key').getByText('Copied.').waitFor();
}
async function newKey(page) {
  await button(page, 'Get a new key').click(); // asks whether to
  await button(page, 'Get a new key').click();
}

// A browser that its own settings forbid to keep any site data. That can only be said
// before it starts, so it isn't one of the runner's.
async function forgetful(engine) {
  if (engine === 'firefox') {
    const browser = await firefox.launch({ firefoxUserPrefs: { 'network.cookie.cookieBehavior': 2 } });
    return { page: await browser.newPage(), close: () => browser.close() };
  }
  const dir = mkdtempSync(join(tmpdir(), 'pal9000-'));
  mkdirSync(join(dir, 'Default'));
  writeFileSync(join(dir, 'Default/Preferences'), JSON.stringify({ profile: { default_content_setting_values: { cookies: 2 } } }));
  const context = await chromium.launchPersistentContext(dir, { channel: 'chromium' }); // (the small one has no settings)
  return {
    page: context.pages()[0],
    async close() {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// A question that has been taken out of the bank, in the page of its week and in the scripts.
const without = (id) => (path, body) => {
  if (path.endsWith('/bank/index.js')) return body.replace(new RegExp(`,?"${id}"`), '');
  return body.replace(/(id="week-data"[^>]*>)(.*?)(<\/script>)/s, (all, start, json, end) => {
    const week = JSON.parse(json);
    return start + JSON.stringify({ ...week, questions: week.questions.filter((q) => q.id !== id) }).replaceAll('<', '\\u003c') + end;
  });
};

export default [
  {
    name: 'answers given after the browser had forgotten everything, with the server out of reach, add to those from before',
    local: true,
    async run(t) {
      const before = await t.phone();
      await onDevice(before, started({ left: of - 5 }));
      await t.open(before, '/week-1/');
      await saved(before);

      const page = await t.phone(await cookiesOnly(before));
      const { handle } = t.site.api;
      t.site.api.handle = async () => Response.json({ error: 'busy' }, { status: 503 });
      await t.open(page, '/week-1/');
      assert.match(await text(page, '[data-notice="saving"]'), /your earlier answers are not lost/);
      await answer(page);
      await answer(page);
      t.site.api.handle = handle;
      await saved(page);
      assert.deepEqual([await at(page), await text(page, '.quiz-note')], [`Question 6 of ${of}`, 'Your earlier answers have been added.']);
      assert.deepEqual(await answers(page), ids.slice(0, 5));
    },
  },
  {
    name: 'the page is closed right after an answer and in the middle of a note, and both are on the next device',
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/week-1/');
      await answer(page);
      await saved(page);
      await answer(page, true, { next: false });
      await page.getByText('Write a note').click();
      await page.getByLabel('Your note on this question').pressSequentially('as in class');
      const cookies = await cookiesOnly(page);
      await page.context().newPage(); // or the browser would be gone, too
      await page.close();
      const laptop = await t.laptop(cookies);
      await t.open(laptop, '/week-1/');
      const note = async () => noteOf(await progress(laptop), ids[1]);
      for (let i = 0; i < 10 && !await note(); i += 1) { // what was sent last may still be on its way
        await laptop.waitForTimeout(500);
        await save(laptop);
      }
      assert.deepEqual([await answers(laptop), await note()], [ids.slice(0, 2), 'as in class']);
    },
  },
  {
    name: 'whatever happens on the way to the server, the page says "Saved" only when everything is there',
    local: true,
    async run(t) {
      const [line, page] = [await t.line(), await t.phone()];
      await open(page, `${line.url}/week-1/`);
      for (const mood of ['lose', 'drop', 'cut', 'portal', 500]) {
        line.trouble = (path) => (path.startsWith('/api/') ? mood : null);
        await answer(page);
        await save(page);
        assert.ok(['Offline', 'Not saved online yet'].includes(await lamp(page)), `${mood}: ${await lamp(page)}`);
        // Good again for a moment. (The first time not: then the browser has never heard from the server.)
        if (mood === 'lose') continue;
        line.trouble = () => null;
        await save(page);
        assert.equal(await lamp(page), 'Saved');
        const laptop = await t.laptop(await cookiesOnly(page));
        await t.open(laptop, '/');
        assert.deepEqual(await progress(laptop), await progress(page), mood);
        await laptop.context().close();
      }
    },
  },
  {
    name: 'a recovery key that never arrived does not count as kept, neither the first one nor one that took the place of another',
    local: true,
    async run(t) {
      const line = await t.line();
      let page = await t.phone();
      await onDevice(page, started({ left: 1 }));
      await open(page, `${line.url}/week-1/`);
      await answer(page);
      await saved(page);
      const onKeys = (what) => (path) => (path === '/api/key' ? what : null);

      // The answer gets lost.
      line.trouble = onKeys('lose');
      await button(page, 'Show my recovery key').click();
      await page.getByText('There is no connection right now.').waitFor();
      line.trouble = () => null;
      await save(page);
      assert.match(await text(page, '[data-saved-line]'), /Only this browser can open it until you save your recovery key\.$/);
      await open(page, `${line.url}/settings/`);
      await keepKey(page);
      assert.equal(await asksForKey(page), false);

      // So does the one with a new key, and the old key has stopped working by then.
      line.trouble = onKeys('lose');
      await newKey(page);
      await page.getByText('do not count on your old key').waitFor();
      await page.getByText('You have not saved your key yet.').waitFor({ timeout: 2_000 });
      assert.equal(await button(page, 'Copy').isVisible(), false);
      line.trouble = () => null;
      await open(page, `${line.url}/settings/`);
      await keepKey(page);
      assert.equal(await asksForKey(page), false);

      // Or the page is closed while it waits, and the server has done its part.
      line.trouble = onKeys({ wait: 2_000 });
      const { rows } = t.site.store;
      const old = [...rows.keys()].find((row) => row.startsWith('key/'));
      await newKey(page);
      while (rows.has(old)) await page.waitForTimeout(50);
      const next = await page.context().newPage();
      await page.close();
      page = next;
      await open(page, `${line.url}/settings/`);
      await save(page);
      assert.equal(await asksForKey(page), true);
    },
  },
  {
    name: 'a recovery key that was only looked at: after the browser has cleared its storage, the page still says that it is not saved',
    async run(t) {
      const page = await t.phone();
      await onDevice(page, started({ left: 3 }));
      await t.open(page, '/settings/');
      await saved(page);
      await button(page, 'Show my recovery key').click();
      await page.locator('#key .code').waitFor();
      const cleared = async () => {
        await saved(page);
        const again = await t.phone(await cookiesOnly(page));
        await t.open(again, '/settings/');
        return again;
      };
      assert.equal(await asksForKey(await cleared()), true);
      await keepKey(page);
      assert.equal(await asksForKey(await cleared()), false);
    },
  },
  {
    name: 'the browser clears everything, the cookie too, while a page is open, and the server does not answer: the next page gets it all back from that one',
    local: true,
    async run(t) {
      const [line, page] = [await t.line(), await t.laptop()];
      await onDevice(page, started({ left: 3 }));
      await open(page, `${line.url}/progress/`);
      await saved(page);
      const had = await answers(page);
      await page.context().clearCookies();
      await page.evaluate(() => localStorage.clear());
      line.trouble = (path) => (path.startsWith('/api/') ? 'drop' : null);
      const next = await page.context().newPage();
      await open(next, `${line.url}/week-1/`);
      await next.getByText(`Question ${of - 2} of ${of}`).waitFor();
      assert.deepEqual(await answers(next), had);
    },
  },
  {
    name: 'the browser crashes in a student\'s first minutes and has forgotten them, and the server is out of reach at first: what was saved is set aside, and added with a tap',
    local: true,
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/week-1/');
      const early = await page.evaluate(() => ({ ...localStorage }));
      await answer(page);
      await answer(page);
      await saved(page);
      await page.goto('about:blank');
      await page.addInitScript((was) => {
        if (sessionStorage.crashed) return;
        localStorage.clear();
        for (const [key, value] of Object.entries(was)) localStorage.setItem(key, value);
        sessionStorage.crashed = 'yes';
      }, early);
      const { handle } = t.site.api;
      t.site.api.handle = async () => Response.json({ error: 'busy' }, { status: 503 });
      await t.open(page, '/week-1/');
      assert.equal(await at(page), `Question 1 of ${of}`);
      await answer(page, false);
      t.site.api.handle = handle;
      await saved(page);
      assert.match(await text(page, '[data-notice="aside"]'), /^Some progress on this device was set aside, because it may be someone else’s\./);
      await page.getByRole('link', { name: 'Look at it in Settings' }).click();
      await page.waitForURL(/settings/);
      await button(page, 'Add it to my progress').click(); // asks whether to
      await button(page, 'Add it to my progress').click();
      await page.getByText('Added to your progress.').waitFor();
      await saved(page);
      const laptop = await t.laptop(await cookiesOnly(page));
      await t.open(laptop, '/week-1/');
      assert.equal(await at(laptop), `Question 3 of ${of}`);
    },
  },
  {
    name: 'a browser that takes everything and keeps nothing: the page says so, and the answers come back from the server',
    async run(t) {
      const page = await t.phone();
      await page.addInitScript(() => { Storage.prototype.setItem = () => {}; });
      await t.open(page, '/week-1/');
      assert.match(await text(page, '[data-notice="storage"]'), /^This browser does not let this site store anything\./);
      await answer(page);
      await answer(page);
      assert.match(await text(page, '[data-notice="storage"]'), /Stay on this page until you see “Saved” at the top\.$/);
      await saved(page);
      await page.reload();
      await page.getByText(`Question 3 of ${of}`).waitFor();
    },
  },
  {
    name: 'a browser that is set to keep no site data: nothing is called saved, and the page says that the work goes with it',
    browsers: ['chromium', 'firefox'],
    local: true,
    async run(t) {
      const { page, close } = await forgetful(t.engine);
      try {
        await t.open(page, '/week-1/');
        await answer(page);
        await answer(page);
        await save(page);
        assert.equal(await lamp(page), 'Not saved');
        assert.match(await text(page, '[data-notice="storage"]'), /your work is lost when you close this page\. Use another browser\.$/);
        assert.equal(t.site.store.rows.size, 0);
      } finally {
        await close();
      }
    },
  },
  {
    name: 'the last question of a week leaves the bank when it is the only one left: the week has a result all the same',
    browsers: ['firefox'],
    local: true,
    async run(t) {
      const [line, page] = [await t.line(), await t.phone()];
      await onDevice(page, started({ left: 1 }));
      await open(page, `${line.url}/week-1/`);
      assert.equal(await at(page), `Question ${of} of ${of}`);
      line.change = without(ids.at(-1));
      line.publish();
      await open(page, `${line.url}/`);
      assert.match(await text(page, '#next-text'), /Every question is answered\./);
      await open(page, `${line.url}/week-1/`);
      assert.match(await text(page, '.score'), new RegExp(`^${of - 1} of ${of - 1}`));
      const [result] = (await progress(page)).done[1];
      assert.deepEqual([result.score, result.total], [of - 1, of - 1]);
    },
  },
  {
    name: 'a week begun with the clock a day ahead gets a result with the right date',
    browsers: ['chromium'],
    local: true,
    async run(t) {
      const page = await t.phone();
      await page.clock.install({ time: Date.now() + DAY });
      await onDevice(page, started({ at: Date.now() + DAY - 60 * MINUTE, left: 2 }));
      const { handle } = t.site.api;
      t.site.api.handle = async () => Response.json({ error: 'busy' }, { status: 503 });
      await t.open(page, '/week-1/');
      await answer(page);
      t.site.api.handle = handle;
      await saved(page);
      await answer(page);
      const [result] = (await progress(page)).done[1];
      assert.ok(Math.abs(result.at - Date.now()) < MINUTE, `${(result.at - Date.now()) / 3_600_000} hours off`);
    },
  },
];
