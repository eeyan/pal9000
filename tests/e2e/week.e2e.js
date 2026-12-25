import assert from 'node:assert/strict';
import { answer, drawn, goOn, progress, saved, wipe } from './kit.js';

const text = (page, selector) => page.locator(selector).first().textContent();

export default [
  {
    name: 'a week from the first question to the result, with a second try at what was missed',
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/');
      await page.getByRole('link', { name: 'Start week 1' }).click();
      await drawn(page);
      const of = await page.locator('.sheet.small .dot').count();
      await answer(page, false);
      for (let i = 1; i < of; i += 1) await answer(page, true);
      assert.equal(await text(page, '.quiz-n'), 'Second try, 1 of 1');
      await answer(page, true);
      assert.equal(await text(page, '.finish-title'), 'Week 1 complete');
      assert.match(await text(page, '.score'), new RegExp(`^${of - 1} of ${of}`));
      const [attempt] = (await progress(page)).done[1];
      assert.deepEqual([attempt.score, attempt.total], [of - 1, of]);
    },
  },
  {
    name: 'the browser is closed in the middle of a week, and the week goes on where it stopped',
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/week-1/');
      for (let i = 0; i < 3; i += 1) await answer(page, i !== 1);
      await answer(page, true, { next: false }); // the explanation of question 4 is on screen
      const again = await page.context().newPage();
      await page.close();
      await t.open(again, '/week-1/');
      assert.match(await text(again, '.quiz-n'), /^Question 4 of/);
      assert.equal(await text(again, '.verdict'), 'Correct');
      await goOn(again);
      assert.match(await text(again, '.quiz-n'), /^Question 5 of/);
    },
  },
  {
    name: 'the browser clears its storage, and everything is back on the next visit without a question',
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/week-1/');
      for (let i = 0; i < 3; i += 1) await answer(page, true);
      await saved(page);
      const before = await progress(page);
      await wipe(page);
      await t.open(page, '/week-1/');
      assert.match(await text(page, '.quiz-n'), /^Question 4 of/);
      assert.deepEqual(await progress(page), before);
    },
  },
];
