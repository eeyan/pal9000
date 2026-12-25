import assert from 'node:assert/strict';
import { readRecord } from '../../src/assets/js/completion.js';
import { addAttempt, emptyDoc, moveOnInSitting, pickInSitting, startSitting } from '../../src/assets/js/doc.js';
import { SETS, TERM } from '../../src/assets/js/term.js';
import { loadBank } from '../../src/lib/bank.js';
import { answer, drawn, saved, withDates } from './kit.js';

const [first] = SETS;
const [one, two] = first.weeks;
const of = first.weeks.length;
const NAME = 'Mei-Ling Vasquez';
const DAY = 86_400_000;

const dates = withDates({ 1: '2027-03-09', 2: '2027-05-25' });
const MARCH_5 = Date.parse('2027-03-05T12:00-05:00');
const MARCH_10 = Date.parse('2027-03-10T09:00-05:00');

const text = (page, selector) => page.locator(selector).first().textContent();
const press = (page, name) => page.getByRole('button', { name }).click();

// ---------- a student's progress ----------

const bank = loadBank(undefined, { drafts: true }).weeks;
const questionsOf = (week) => bank.find((w) => w.week === week).questions;
const nothing = emptyDoc(TERM.id);

function finished(doc, week, at, { wrong = 0 } = {}) {
  const total = questionsOf(week).length;
  return addAttempt(doc, week, { at, score: total - wrong, total });
}

// Every question but the last one, answered rightly.
function almostFinished(doc, week, at) {
  const key = `week-${week}`;
  const questions = questionsOf(week);
  return questions.slice(0, -1).reduce(
    (d, q, i) => moveOnInSitting(pickInSitting(d, key, q.id, q.answer, at + i * 1000), key, at + i * 1000 + 500),
    startSitting(doc, key, { ids: questions.map((q) => q.id) }, at),
  );
}

// Adds to what the device of an open page has, through the site's own store.
const give = (page, doc, name = '') => page.evaluate(async ([more, called]) => {
  const script = document.querySelector('script[type="module"][src^="/assets/"]').src;
  const [{ store }, { merge }] = await Promise.all(['app.js', 'doc.js'].map((file) => import(new URL(file, script))));
  store.update((mine) => merge(mine, more));
  if (called) store.setName(called);
}, [doc, name]);

// A page that opens with all this on the device already.
async function openWith(t, page, path, doc, name) {
  await t.open(page, '/help/');
  await give(page, doc, name);
  await t.open(page, path);
}

// → a function that reads the clipboard. Chromium has one of its own here. In the
// others it could be the one of this computer, with something of its owner on it.
async function clipboardOf(t, page) {
  if (t.engine === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    return () => page.evaluate(() => navigator.clipboard.readText());
  }
  await page.addInitScript(() => { navigator.clipboard.writeText = async (words) => { window.clipboard = words; }; });
  return () => page.evaluate(() => window.clipboard);
}

export default [
  {
    name: 'from an empty device to a submitted record that the instructor can read, and back',
    async run(t) {
      const page = await t.phone();
      const clipboard = await clipboardOf(t, page);
      await t.open(page, '/progress/#test-1'); // as from the assignment
      await page.getByRole('link', { name: `Start week ${one}` }).click();
      await drawn(page);
      // All answers but the last arrive from another device, which saves time here.
      const total = questionsOf(one).length;
      await give(page, almostFinished(nothing, one, Date.now() - DAY));
      await answer(page);
      await t.open(page, '/progress/#test-1');
      assert.equal(await text(page, '#test-1 .test-count'), `1 of ${of} done`);

      const name = page.getByLabel('Your name');
      await name.fill('Ana 2');
      await press(page, 'Save name');
      assert.equal(await text(page, '.problem:visible'), 'Enter only your name, in letters.');
      await name.fill('Ana María López');
      await name.press('Enter');
      await page.getByText('Name on your record: Ana María López').waitFor();

      await press(page, 'Copy completion record');
      await page.locator('.told', { hasText: `Copied. Now paste it into the assignment on ${TERM.lms}.` }).waitFor();
      const copied = await clipboard();
      assert.equal(copied, await text(page, '.record'));
      const read = readRecord(copied);
      assert.deepEqual([read.name, read.test, read.none, read.unreadable], ['Ana María López', first.set, first.weeks.slice(1), []]);
      assert.deepEqual(read.weeks.map((w) => [w.week, w.score, w.total, w.changed]), [[one, total, total, false]]);

      await press(page, 'I have submitted this');
      const done = /^Submitted on \w+ \d+\. Undo$/;
      assert.match(await text(page, '#test-1 .test-line'), done);
      assert.equal(await page.locator('.record').count(), 0);
      await page.reload();
      await drawn(page);
      assert.match(await text(page, '#test-1 .test-line'), done);
      await press(page, 'Undo');
      assert.match(await text(page, '#test-1 .test-line'), /^(Date to be announced|Submit by .+)$/);

      // Another name makes another record, and until it is saved there is none to copy.
      await press(page, 'Change name');
      assert.equal(await page.getByRole('button', { name: 'Copy completion record' }).count(), 0);
      await name.fill('Ana López');
      await name.press('Enter');
      const again = readRecord(await text(page, '.record'));
      assert.deepEqual([again.name, again.weeks.length, again.unreadable], ['Ana López', 1, []]);
    },
  },
  {
    name: 'one more week complete after submitting brings the steps back, until the record with it is submitted',
    serve: { rewrite: dates, clock: () => MARCH_5 },
    async run(t) {
      const page = await t.phone();
      await page.clock.install({ time: MARCH_5 });
      await page.addInitScript(() => {
        navigator.canShare = () => true;
        navigator.share = async (what) => { window.shared = what.text; };
      });
      const share = async () => {
        await press(page, 'Share');
        await page.locator('.told', { hasText: 'Shared. Now paste it' }).waitFor();
        return readRecord(await page.evaluate(() => window.shared)).weeks.map((w) => w.score);
      };
      const line = () => text(page, '#test-1 .test-line');

      // All weeks are finished: the first two with too few right answers, the others with one wrong.
      const [a, b, c, ...rest] = first.weeks.map((week) => questionsOf(week).length);
      const others = [c, ...rest.map((n) => n - 1)];
      const wrong = (week) => ([one, two].includes(week) ? 6 : 1);
      await openWith(t, page, '/progress/', first.weeks.reduce((d, week) => finished(d, week, MARCH_5 - DAY, { wrong: wrong(week) }), nothing), NAME);
      assert.equal(await text(page, '#test-1 .test-count'), `${of - 2} of ${of} done`);
      assert.equal(await page.locator('#test-1 .notice').count(), 0);
      await press(page, 'I have submitted this');
      assert.equal(await line(), 'Submitted on March 5. Undo');
      assert.equal(await page.locator('.record').count(), 0);

      // A better score in a week that was complete is no reason to submit again.
      await give(page, finished(nothing, first.weeks[2], MARCH_5));
      assert.equal(await line(), 'Submitted on March 5. Undo');

      await give(page, finished(nothing, one, MARCH_5));
      assert.equal(await line(), 'Submit again by Tuesday, March 9');
      assert.equal(await text(page, '#test-1 .notice'), 'Your record has changed since you submitted it. Submit it again by Tuesday, March 9.');
      assert.deepEqual(await share(), [a, b - 6, ...others]);

      // One more, between sending the record and saying so. What was submitted is the one that was sent.
      await give(page, finished(nothing, two, MARCH_5));
      assert.equal(await text(page, '.told'), 'Your record has changed since you copied it. Copy it again.');
      await press(page, 'I have submitted this');
      assert.equal(await line(), 'Submit again by Tuesday, March 9');
      assert.deepEqual(await share(), [a, b, ...others]);
      await press(page, 'I have submitted this');
      assert.equal(await line(), 'Submitted on March 5. Undo');
    },
  },
  {
    name: 'a week finished in another tab shows up without disturbing a name that is half typed',
    async run(t) {
      const page = await t.laptop();
      const yesterday = Date.now() - DAY;
      await openWith(t, page, '/progress/#test-1', almostFinished(finished(nothing, one, yesterday), two, yesterday));
      const name = page.getByLabel('Your name');
      await name.pressSequentially('Mei-g');
      await name.press('ArrowLeft');

      const tab = await page.context().newPage();
      await t.open(tab, `/week-${two}/`);
      await answer(tab, true, { next: false });

      await page.locator('#test-1 .test-count', { hasText: `2 of ${of} done` }).waitFor();
      await page.keyboard.type('Lin');
      assert.equal(await name.inputValue(), 'Mei-Ling');
      await name.press('Enter');
      const read = readRecord(await text(page, '.record'));
      assert.deepEqual([read.name, read.weeks.map((w) => w.week)], ['Mei-Ling', [one, two]]);
    },
  },
  {
    name: 'the day after the test, the next one comes first, and the last record can still be shown',
    serve: { rewrite: dates, clock: () => MARCH_10 },
    async run(t) {
      const page = await t.laptop();
      await page.clock.install({ time: MARCH_10 });
      await openWith(t, page, '/progress/#test-1', finished(nothing, one, MARCH_5), NAME);
      assert.deepEqual(await page.locator('.test').evaluateAll((all) => all.map((x) => x.id)), ['test-2', 'test-1']);
      assert.equal(await text(page, '#test-2 .test-line'), 'Submit by Tuesday, May 25');
      assert.equal(await page.locator('#test-2-body').isVisible(), false);
      assert.equal(await text(page, '#test-1 .test-line'), 'Closed Tuesday, March 9');
      await page.getByText('The last day to submit was Tuesday, March 9. If you did not submit your record, ask your instructor.').waitFor();
      assert.equal(await page.locator('.record').isVisible(), false);
      await press(page, 'Show my record');
      assert.deepEqual(readRecord(await page.locator('.record').innerText()).weeks.map((w) => w.week), [one]);
    },
  },
  {
    name: 'a cleared browser without a connection is not told that nothing was done, and a second look brings it back',
    local: true,
    async run(t) {
      const before = await t.phone();
      await t.open(before, '/help/');
      await give(before, finished(nothing, one, Date.now() - DAY));
      await saved(before);
      // What Safari leaves of a browser after a week away: the cookies.
      const page = await t.phone();
      await page.context().addCookies(await before.context().cookies());
      await before.close();

      const { handle } = t.site.api;
      t.site.api.handle = async () => new Response('<h1>Sign in to the Wi-Fi</h1>', { headers: { 'Content-Type': 'text/html' } });
      await t.open(page, '/progress/');
      await page.getByText('This page could not look for your saved progress').waitFor();
      assert.deepEqual([await text(page, '.test-count'), await text(page, '.week-state')], ['', '']);
      const again = page.getByRole('button', { name: 'Try again' });
      await again.press('Enter');
      await page.getByText('That did not work. Try again in a moment.').waitFor();

      t.site.api.handle = handle;
      await again.press('Enter');
      await page.locator('#test-1 .test-count', { hasText: `1 of ${of} done` }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
    },
  },
  {
    name: 'where copying is not allowed, the whole record is selected, to copy by hand',
    async run(t) {
      const page = await t.phone();
      await page.addInitScript(() => {
        navigator.clipboard.writeText = () => Promise.reject(new Error('not allowed'));
        document.execCommand = () => false;
      });
      await openWith(t, page, '/progress/#test-1', finished(nothing, one, Date.now() - DAY), NAME);
      await press(page, 'Copy completion record');
      await page.getByText('Copying did not work. Select the text and copy it.').waitFor();
      assert.equal((await page.evaluate(() => String(getSelection()))).trim(), await text(page, '.record'));
    },
  },
  {
    name: 'nothing sticks out of a 320 pixel phone, with text of any size',
    serve: { rewrite: dates, clock: () => MARCH_5 },
    async run(t) {
      const page = await t.phone({ viewport: { width: 320, height: 640 } });
      await page.clock.install({ time: MARCH_5 });
      const doc = finished(finished(nothing, one, MARCH_5 - DAY), two, MARCH_5 - DAY, { wrong: 6 });
      await openWith(t, page, '/progress/#test-1', doc, 'Konstantina Papadopoulou-Vandenberghe');
      for (const size of ['100%', '200%']) {
        await page.evaluate((s) => { document.documentElement.style.fontSize = s; }, size);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, `text at ${size}`);
      }
    },
  },
  {
    name: 'without a copy online, the page does not speak of one',
    browsers: ['chromium'],
    serve: { rewrite: (path, body) => (path.endsWith('/js/term.js') ? body.toString().replace('SERVER_COPY = true', 'SERVER_COPY = false') : body) },
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/progress/#test-1');
      const words = () => page.locator('main').innerText();
      assert.match(await words(), /Already finished some weeks\?/);
      assert.doesNotMatch(await words(), /connect|online|saved progress/i);
      await give(page, finished(nothing, one, Date.now() - DAY));
      assert.match(await words(), /Finished one on another device/);
      assert.doesNotMatch(await words(), /connect|online|saved progress/i);
    },
  },
  {
    name: 'the address from last semester leads here',
    async run(t) {
      const page = await t.phone();
      await page.goto(`${t.site.url}/systems/`, { waitUntil: 'commit' });
      await page.waitForURL('**/progress/');
      await drawn(page);
      assert.equal(await text(page, 'h1'), 'Progress');
    },
  },
];
