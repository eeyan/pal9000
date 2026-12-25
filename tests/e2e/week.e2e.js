import assert from 'node:assert/strict';
import { answer, drawn, goOn, progress, RIGHT, saved, wipe } from './kit.js';

const text = (page, selector) => page.locator(selector).first().textContent();

// Every week opens on the evening of March 1, and now it is the morning of that day.
const MARCH_1 = Date.parse('2027-03-01T08:00-05:00');
const opening = (path, body) => (!path.endsWith('/js/term.js') ? body
  : body.toString().replace(/export const OPENS = \{[^}]*\}/, `export const OPENS = { ${Array.from({ length: 15 }, (_, i) => `${i + 1}: '2027-03-01T18:00'`)} }`));

export default [
  {
    name: 'before the first week opens, the Practice page says so, offers nothing to press, and nobody is asked for work from elsewhere',
    serve: { rewrite: opening, clock: () => MARCH_1 },
    async run(t) {
      const page = await t.phone({ timezoneId: 'America/New_York' });
      await page.clock.install({ time: MARCH_1 });
      await t.open(page, '/');
      assert.equal(await text(page, 'h1'), 'Good morning. No week is open yet.');
      assert.equal(await text(page, '.week-state'), 'Opens March 1');
      assert.equal(await page.locator('main a.btn, a.week[href]').count(), 0);
      const elsewhere = () => page.getByText(/Already (started|finished)/).filter({ visible: true }).count();
      assert.equal(await elsewhere(), 0);
      await t.open(page, '/progress/');
      assert.equal(await elsewhere(), 0);
    },
  },
  {
    name: 'a week from the first question to the result, with a second try at what was missed',
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/');
      assert.match(await text(page, 'h1'), /^Good (morning|afternoon|evening)\. Ready to practice\?$/);
      assert.equal(await page.getByText('Already started on another device?').isVisible(), true);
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
      assert.equal(await text(again, '.verdict'), RIGHT);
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
