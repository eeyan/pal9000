import assert from 'node:assert/strict';
import { addTest, merge, pickInSitting, sitting, startSitting } from '../../src/assets/js/doc.js';
import { answer, drawn, progress, saved, withDates } from './kit.js';
import { answerAll, DAY, finishWeek, idsOf, onDevice, questions, someone } from './semester.js';

const PAGE = '/practice-test/#test-1';
const KEY = 'test-1';

const text = (page, selector) => page.locator(selector).first().textContent();
const press = (page, name) => page.getByRole('button', { name }).click();
const next = (page, right = true) => answer(page, right, { next: false });

const NOON = new Date().setHours(12, 0, 0, 0);
const APRIL_10 = Date.parse('2027-04-10T12:00-04:00');

// Twenty questions, four from each week, and a practice test with some of them.
const TWENTY = [1, 2, 3, 4, 5].flatMap((week) => idsOf(week).slice(0, 4));
const taken = (ids, how = {}) => answerAll(someone(), KEY, ids, { at: Date.now() - 2 * DAY, mode: 'practice', atEnd: true, mix: true, ...how });

export default [
  {
    name: 'a whole practice test: nothing is given away before the end, the result adds up, and the completion record stays as it was',
    serve: { clock: () => NOON },
    async run(t) {
      const page = await t.phone();
      await page.clock.install({ time: NOON });
      await onDevice(page, finishWeek(someone(), 1, { at: NOON - 3 * DAY, missed: 2 }));
      await t.open(page, PAGE);
      const { done } = await progress(page);
      assert.match(await text(page, '#test p'), /^20 questions from weeks 1 to 5, mixed\./);
      await press(page, 'Start practice test');
      for (let i = 1; i <= 20; i += 1) {
        assert.equal(await text(page, '.quiz-n'), `Question ${i} of 20`);
        await next(page, ![2, 5, 11, 12, 19, 20].includes(i));
        assert.equal(await page.locator('.verdict').count(), 0);
        if (i !== 10) continue;
        await page.reload();
        await drawn(page);
      }
      assert.equal(await text(page, '.score'), '14 of 20 correct');
      const weeks = (await page.locator('.by-week td').allTextContents()).map((cell) => cell.split(' of ').map(Number));
      assert.deepEqual([0, 1].map((i) => weeks.reduce((sum, cell) => sum + cell[i], 0)), [14, 20]);
      await page.getByText('The 6 questions you missed will come back for review tomorrow.').waitFor();
      const after = await progress(page);
      assert.deepEqual(after.done, done);
      assert.deepEqual(Object.values(after.tests).map((r) => [r.score, r.total, r.label]), [[14, 20, KEY]]);

      await press(page, 'Take another practice test');
      await next(page);
      const asked = sitting(after, KEY).ids;
      assert.deepEqual(sitting(await progress(page), KEY).ids.filter((id) => asked.includes(id)), []);
    },
  },
  {
    name: 'a practice test that was left goes on, on another device too; starting over asks first, and is another test',
    async run(t) {
      const page = await t.phone();
      await onDevice(page, taken(TWENTY, { left: 15 }).doc);
      await t.open(page, PAGE);
      const onScreen = async (where) => [await text(where, '.quiz-n'), await text(where, '.quiz fieldset')];
      const here = await onScreen(page);
      assert.equal(here[0], 'Question 6 of 20');
      await saved(page);
      const laptop = await t.laptop({ storageState: { cookies: await page.context().cookies(), origins: [] } });
      await t.open(laptop, PAGE);
      assert.deepEqual(await onScreen(laptop), here);

      await press(laptop, 'Start over');
      await laptop.getByText('You have answered 5 of 20 questions. If you start over, you get a new test and cannot come back to this one.').waitFor();
      assert.equal(await laptop.locator('.quiz').isVisible(), false);
      await press(laptop, 'Go on with this one');
      assert.deepEqual(await onScreen(laptop), here);
      await press(laptop, 'Start over');
      await press(laptop, 'Start over');
      assert.equal(await text(laptop, '.quiz-n'), 'Question 1 of 20');
      await next(laptop);
      await saved(laptop);
      await page.clock.setFixedTime(Date.now() + 90_000); // a page that opens a moment later doesn't ask again
      await page.reload();
      await drawn(page);
      assert.deepEqual(await onScreen(page), await onScreen(laptop));
      assert.equal(await text(page, '.quiz-n'), 'Question 2 of 20');
    },
  },
  {
    name: 'a practice test that is not open yet says when it opens, with a link to the one that is, and Back comes back',
    serve: { rewrite: withDates({ 1: '2027-03-09', 2: '2027-05-25' }), clock: () => APRIL_10 },
    async run(t) {
      const page = await t.phone();
      await page.clock.install({ time: APRIL_10 });
      await t.open(page, '/practice-test/');
      const notYet = async () => {
        await page.getByText('This practice test opens on Tuesday, May 11, 2 weeks before the final exam.').waitFor();
        assert.equal(await text(page, 'h1'), 'Practice test for the final exam');
        assert.equal(await page.getByRole('button', { name: 'Start practice test' }).count(), 0);
      };
      await notYet();
      await page.getByRole('link', { name: 'Practice test for Test 1' }).click();
      await page.getByRole('button', { name: 'Start practice test' }).waitFor();
      assert.equal(await text(page, 'h1'), 'Practice test for Test 1');
      await page.goBack();
      await notYet();
    },
  },
  {
    name: 'the last result can be looked at again, also after a reload, but the next visit begins at the start',
    serve: {}, // on a real site this practice test may not be open yet
    async run(t) {
      const page = await t.laptop();
      const { doc, right: score, total, at } = taken(TWENTY, { missed: TWENTY.slice(0, 5) });
      await onDevice(page, addTest(doc, { at, score, total, label: KEY }));
      const start = () => page.getByRole('button', { name: 'Start practice test' }).waitFor();
      await t.open(page, PAGE);
      await start();
      assert.match(await text(page, '.rows li'), /: 15 of 20Look back$/);
      await press(page, 'Look back');
      assert.equal(await text(page, '.score'), '15 of 20 correct');
      assert.equal(await page.locator('.look').count(), 20);
      await page.reload();
      await drawn(page);
      assert.equal(await text(page, '.score'), '15 of 20 correct');
      await t.open(page, '/');
      await t.open(page, PAGE);
      await start();
      assert.equal(Object.keys((await progress(page)).tests).length, 1);
    },
  },
  {
    name: 'what two devices did without knowing of each other: two tests come one after the other, the last one first, and two halves of one make a result',
    async run(t) {
      const page = await t.phone();
      await onDevice(page, merge(taken(idsOf(1), { left: 2 }).doc, taken(idsOf(2), { left: 1, at: Date.now() - DAY }).doc));
      await t.open(page, PAGE);
      const [one, two] = [idsOf(1).length, idsOf(2).length];
      assert.equal(await text(page, '.quiz-n'), `Question ${two} of ${two}`);
      await next(page);
      assert.equal(await text(page, '.score'), `${two} of ${two} correct`);
      await press(page, 'Go on with your other practice test');
      assert.equal(await text(page, '.quiz-n'), `Question ${one - 1} of ${one}`);
      for (let i = 0; i < 2; i += 1) await next(page);
      assert.equal(await text(page, '.score'), `${one} of ${one} correct`);
      assert.equal(await page.locator('.rows li').count(), 1);
      assert.equal(await page.getByRole('button', { name: 'Take another practice test' }).count(), 1);
      assert.deepEqual(Object.values((await progress(page)).tests).map((r) => r.score).toSorted((a, b) => a - b), [one, two]);

      const at = Date.now() - DAY;
      const begun = startSitting(someone(), KEY, { ids: TWENTY, atEnd: true, mix: true }, at);
      const half = (ids) => ids.reduce((doc, id, i) => pickInSitting(doc, KEY, id, questions.get(id).answer, at + 60_000 * (i + 1)), begun);
      const other = await t.phone();
      await onDevice(other, merge(half(TWENTY.slice(0, 10)), half(TWENTY.slice(10))));
      await t.open(other, PAGE);
      assert.equal(await text(other, '.score'), '20 of 20 correct');
      assert.deepEqual(Object.values((await progress(other)).tests).map((r) => [r.score, r.total]), [[20, 20]]);
    },
  },
];
