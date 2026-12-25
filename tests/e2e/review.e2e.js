import assert from 'node:assert/strict';
import { noteIds, noteOf, setNote, sitting } from '../../src/assets/js/doc.js';
import { answer, drawn, goOn, progress, saved, WRONG } from './kit.js';
import { DAY, finishWeek, idsOf, onDevice, questions, someone } from './semester.js';

const text = (page, selector) => page.locator(selector).first().textContent();
const press = (page, name) => page.getByRole('button', { name }).click();
const follow = (page, name) => page.getByRole('link', { name }).click();

// The questions of the study guide that are in the list.
const cards = (page) => page.locator('.look:visible');

const NOON = new Date().setHours(12, 0, 0, 0);
const daysAgo = (n) => NOON - n * DAY;

// Ten questions of week 2 are due, the other five in some days.
const tenDue = () => finishWeek(someone(), 2, { at: daysAgo(3), missed: 10 });

// Three questions of week 1 were missed, and two of week 2.
const twoWeeks = () => finishWeek(finishWeek(someone(), 1, { at: daysAgo(6), missed: 3 }), 2, { at: daysAgo(5), missed: 2 });

export default [
  {
    name: 'a review of eight with one missed: the header counts down, and the end says what comes back when',
    serve: { clock: () => NOON },
    async run(t) {
      const page = await t.phone();
      await page.clock.install({ time: NOON });
      await onDevice(page, tenDue());
      await t.open(page, '/review/');
      assert.deepEqual([await text(page, '#due p'), await text(page, '#due-count')], ['10 questions due today, 8 at a time.', '10 due today']);
      await press(page, 'Start review');
      assert.equal(await page.locator('#study-guide').count(), 0);
      for (let i = 1; i <= 8; i += 1) {
        assert.equal(await text(page, '.quiz-n'), `Question ${i} of 8`);
        await answer(page, i !== 3);
      }
      assert.equal(await text(page, '.quiz-n'), 'Second try, 1 of 1');
      await answer(page);
      const theEnd = async () => {
        await page.getByText('1 question will come back tomorrow.').waitFor();
        assert.equal(await text(page, '.score'), '7 of 8 correct on the first try');
        assert.equal(await text(page, '#due-count'), '2 due today');
        assert.equal(await page.getByRole('button', { name: 'Review 2 more' }).count(), 1);
      };
      await theEnd();
      await page.reload();
      await drawn(page);
      await theEnd();

      // On the next visit the old result is not in the way.
      await t.open(page, '/');
      await t.open(page, '/review/');
      assert.equal(await text(page, '#due p'), '2 questions due today.');
      await press(page, 'Start review');
      for (let i = 0; i < 2; i += 1) await answer(page);
      await page.getByText('All correct. Your next review is tomorrow.').waitFor();
      assert.equal(await page.locator('#due-count').isVisible(), false);
      assert.equal(await page.locator('.report.just-done').count(), 1);
      await follow(page, 'Study guide');
      assert.equal(await text(page, '#due p'), 'Nothing to review today. 15 questions are scheduled. The next is due tomorrow.');

      // Back at the result, its lamps are on already.
      await page.goBack();
      await page.locator('.report').waitFor();
      assert.equal(await page.locator('.report.just-done').count(), 0);
    },
  },
  {
    name: 'the browser is closed in the middle of a review, and the review goes on where it stopped, on another device too',
    async run(t) {
      const page = await t.phone();
      await onDevice(page, tenDue());
      await t.open(page, '/review/');
      await press(page, 'Start review');
      for (let i = 0; i < 2; i += 1) await answer(page);
      await answer(page, false, { next: false }); // the explanation of question 3 is on screen
      const asked = await text(page, '.ask');
      await saved(page);
      const again = await page.context().newPage();
      await page.close();
      const connected = { cookies: await again.context().cookies(), origins: [] };
      for (const other of [again, await t.laptop({ storageState: connected })]) {
        await t.open(other, '/review/');
        assert.deepEqual([await text(other, '.quiz-n'), await text(other, '.ask'), await text(other, '.verdict')], ['Question 3 of 8', asked, WRONG]);
      }
      await goOn(again);
      assert.equal(await text(again, '.quiz-n'), 'Question 4 of 8');
    },
  },
  {
    name: 'the filters of the study guide are in the address, so that a link leads to them, and Back and Forward go through them',
    async run(t) {
      const page = await t.laptop();
      await onDevice(page, twoWeeks());
      const all = idsOf(1).length + idsOf(2).length;
      const week = page.getByLabel('Week', { exact: true });
      const shows = async (n, address) => assert.deepEqual([await cards(page).count(), page.url()], [n, `${t.site.url}${address}`]);
      await t.open(page, '/review/?show=missed&week=2');
      assert.equal(await week.inputValue(), '2');
      await shows(2, '/review/?show=missed&week=2');
      await week.selectOption('');
      await shows(5, '/review/?show=missed');
      await follow(page, /^All/);
      await shows(all, '/review/');
      await page.goBack();
      await shows(5, '/review/?show=missed');
      await page.goBack();
      await shows(2, '/review/?show=missed&week=2');
      assert.equal(await week.inputValue(), '2');
      await page.goForward();
      await shows(5, '/review/?show=missed');

      // A star that is taken off again leaves the question where it is.
      await cards(page).first().locator('summary').first().click();
      await cards(page).first().getByRole('button', { name: 'Star this question' }).click();
      await follow(page, /^Starred/);
      await shows(1, '/review/?show=starred');
      await cards(page).first().getByRole('button', { name: 'Starred' }).click();
      await shows(1, '/review/?show=starred');
      assert.equal(await text(page, '[data-show="starred"] .n'), '0');
      await cards(page).first().getByRole('button', { name: 'Star this question' }).waitFor();
      await page.goBack();
      await page.goForward();
      await shows(0, '/review/?show=starred');
      await page.getByText('No starred questions.').waitFor();
    },
  },
  {
    name: 'practicing from the list asks what is in the list, and Back leads to the same list',
    async run(t) {
      const page = await t.phone();
      await onDevice(page, twoWeeks());
      await t.open(page, '/review/?show=missed&week=1');
      await press(page, 'Practice these 3 questions');
      await answer(page);
      assert.deepEqual(sitting(await progress(page), 'practice').ids.toSorted(), idsOf(1).slice(0, 3));
      await page.goBack();
      assert.equal(await cards(page).count(), 3);
      await press(page, 'Continue');
      assert.equal(await text(page, '.quiz-n'), 'Question 2 of 3');
      for (let i = 0; i < 2; i += 1) await answer(page);
      assert.equal(await text(page, '.score'), '3 of 3 correct on the first try');
      await follow(page, 'Study guide');
      assert.equal(page.url(), `${t.site.url}/review/?show=missed&week=1`);
      assert.equal(await cards(page).count(), 3);
    },
  },
  {
    name: 'a note that is being typed is not lost, and keeps the cursor, when a question from another tab joins the list',
    async run(t) {
      const page = await t.laptop();
      await onDevice(page, twoWeeks());
      await t.open(page, '/review/');
      const before = await cards(page).count();
      const card = cards(page).nth(1);
      await card.locator('summary').first().click();
      await card.getByText('Write a note').click();
      await card.getByLabel('Your note on this question').pressSequentially('Compare with ');
      const tab = await page.context().newPage();
      await t.open(tab, '/week-3/');
      await answer(tab);
      await page.waitForFunction((n) => document.querySelectorAll('.look').length === n, before + 1);
      await page.keyboard.type('week 3');
      assert.equal(await card.getByLabel('Your note on this question').inputValue(), 'Compare with week 3');
      await follow(page, /^With notes/);
      await page.waitForFunction(() => document.querySelector('[data-show="notes"] .n').textContent === '1');
      const doc = await progress(page);
      assert.deepEqual(noteIds(doc).map((id) => noteOf(doc, id)), ['Compare with week 3']);
    },
  },
  {
    name: 'a note that was written elsewhere while this page was open is never replaced by what is typed here',
    async run(t) {
      const id = idsOf(1)[0];
      const page = await t.laptop();
      await onDevice(page, setNote(twoWeeks(), id, 'cost', daysAgo(1)));
      const field = (on) => on.locator(`#${id}-note`);
      const show = async (on) => { await t.open(on, '/review/'); await on.locator(`#look-${id} summary`).first().click(); };
      const stored = async () => noteOf(await progress(page), id);
      await show(page);
      const tab = await page.context().newPage();
      await show(tab);

      // Written there, and only then does someone go to the field here: it has the latest.
      await field(tab).fill('cost, or focus');
      await tab.waitForTimeout(1000);
      await page.bringToFront();
      await field(page).click();
      assert.equal(await field(page).inputValue(), 'cost, or focus');

      // Written there while the cursor is already in the field here: both are kept.
      await field(tab).fill('focus');
      await tab.waitForTimeout(1000);
      await field(page).press('End');
      await field(page).pressSequentially('?');
      await page.waitForTimeout(1000);
      await field(page).pressSequentially('!');
      await page.waitForTimeout(1000);
      assert.equal(await stored(), 'focus\n\ncost, or focus?!');
      await show(page);
      assert.equal(await field(page).inputValue(), 'focus\n\ncost, or focus?!');
    },
  },
  {
    name: 'on paper there is every question of the list in full, with the note, in black on white, and nothing to press',
    async run(t) {
      const page = await t.phone({ colorScheme: 'dark' });
      await onDevice(page, setNote(twoWeeks(), idsOf(1)[0], 'As in class:\nfirst the reason', daysAgo(1)));
      await t.open(page, '/review/?show=missed&week=1');
      await page.evaluate(() => { window.print = () => { window.printed = document.querySelectorAll('#printout section').length; }; });
      await press(page, 'Print');
      assert.equal(await page.evaluate(() => window.printed), 3);
      await page.emulateMedia({ media: 'print' });
      const paper = await page.locator('body').innerText();
      assert.match(paper, /^Study guide\n+CIS 9000.*3 missed questions from week 1\./);
      for (const id of idsOf(1).slice(0, 3)) {
        const q = questions.get(id);
        for (const part of [q.stem, ...q.options.map((o) => o.text), ...Object.values(q.feedback)]) assert.ok(paper.includes(part), part);
      }
      assert.match(paper, /Your note: As in class:\nfirst the reason/);
      assert.deepEqual(await page.locator(':is(a, button, input, select, summary):visible').allTextContents(), []);
      const colors = await page.evaluate(() => ['#printout', '#printout h1', '#printout .right'].map((s) => getComputedStyle(document.querySelector(s)).color));
      assert.deepEqual([...new Set(colors)], ['rgb(0, 0, 0)']);
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgba(0, 0, 0, 0)');
    },
  },
  {
    name: 'without a connection both pages open and ask their questions, and the answers are saved online later',
    local: true,
    async run(t) {
      const page = await t.phone();
      await onDevice(page, tenDue());
      await t.open(page, '/');
      await saved(page);
      await page.evaluate(() => navigator.serviceWorker.ready); // which has the whole site then
      t.site.down = true;
      await t.open(page, '/review/');
      await press(page, 'Start review');
      await answer(page);
      assert.equal(await text(page, '.quiz-n'), 'Question 2 of 8');
      await t.open(page, '/practice-test/#test-1');
      await press(page, 'Start practice test');
      await answer(page, true, { next: false });
      assert.equal(await text(page, '.quiz-n'), 'Question 2 of 20');
      t.site.down = false;
      await page.evaluate(() => dispatchEvent(new Event('online')));
      await saved(page);
    },
  },
];
