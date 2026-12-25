// What a program can find out about whether everyone can use the site: names and
// roles for a screen reader, contrast, headings, the size of what is tapped, and
// that everything fits a small screen and large type. What it can't is for people.
import assert from 'node:assert/strict';
import axe from 'axe-core';
import { answer } from './kit.js';
import { answerAll, DAY, finishWeek, idsOf, onDevice, someone } from './semester.js';

const PAGES = [
  '/', '/week-1/', '/week-2/', '/week-3/', '/review/', '/practice-test/#test-1', '/progress/', '/settings/', '/connect/',
  '/feedback/', '/feedback/?question=w01-q01', '/help/', '/privacy/', '/accessibility/', '/offline/', '/no-such-page/',
];

// Two weeks done, one with mistakes, whose questions are due by now.
function busy() {
  const now = Date.now();
  const one = finishWeek(someone(), 1, { at: now - 9 * DAY, missed: 3 });
  return finishWeek(one, 2, { at: now - 8 * DAY, missed: 9 });
}

// The same student with a practice test and a review going on, one question from the end.
function almostThere() {
  const how = { at: Date.now() - DAY / 24, mix: true, left: 1 };
  const inTest = answerAll(busy(), 'test-1', [...idsOf(1), ...idsOf(2)].slice(0, 20), { ...how, missed: idsOf(1).slice(0, 3), mode: 'practice', atEnd: true }).doc;
  return answerAll(inTest, 'review', idsOf(2).slice(0, 8), { ...how, mode: 'review' }).doc;
}

const unfold = (page) => page.evaluate(() => { for (const details of document.querySelectorAll('details')) details.open = true; });

// Every page, as someone new sees it and as someone in the middle of the semester.
async function everywhere(t, device, look) {
  for (const doc of [null, busy()]) {
    const page = await device();
    if (doc) await onDevice(page, doc);
    for (const path of PAGES) {
      await t.open(page, path);
      await unfold(page);
      await look(page, `${path} ${doc ? '(two weeks done)' : '(new)'}`);
    }
  }
  // A question, its explanation after a wrong answer, and a report about it.
  const page = await device();
  await t.open(page, '/week-1/');
  await answer(page, false, { next: false });
  await look(page, 'an explanation');
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await look(page, 'a report about a question');

  // A practice test and a review, each with its result, and the study guide on paper.
  const other = await device();
  await onDevice(other, almostThere());
  await t.open(other, '/practice-test/#test-1');
  await look(other, 'a practice test');
  await other.getByRole('button', { name: 'Start over' }).click();
  await look(other, 'the question whether to start a practice test over');
  await other.getByRole('button', { name: 'Go on with this one' }).click();
  await answer(other, true, { next: false });
  await other.locator('.finish').waitFor();
  await unfold(other);
  await look(other, 'the result of a practice test');
  await t.open(other, '/review/');
  await look(other, 'a review');
  await answer(other);
  await other.locator('.finish').waitFor();
  await unfold(other);
  await look(other, 'the result of a review');
  await t.open(other, '/review/?show=missed');
  await other.emulateMedia({ media: 'print' });
  await other.evaluate(() => dispatchEvent(new Event('beforeprint')));
  await other.locator('#printout h1').waitFor();
  await look(other, 'the study guide on paper');
}

async function problems(page, where) {
  await page.evaluate(axe.source);
  const { violations } = await page.evaluate(() => window.axe.run(document, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], resultTypes: ['violations'],
  }));
  return violations.flatMap((v) => v.nodes.map((n) => `${where}: ${v.id} (${v.help})\n    ${n.html.slice(0, 200)}\n    ${n.failureSummary.split('\n').slice(1).join(' ').trim()}`));
}

const scan = (device) => async function run(t) {
  const found = [];
  await everywhere(t, () => device(t), async (page, where) => found.push(...await problems(page, where)));
  assert.equal(found.join('\n'), '');
};

export default [
  { name: 'no page has a problem that a program can find, on a phone in light colors', browsers: ['chromium'], run: scan((t) => t.phone({ colorScheme: 'light' })) },
  { name: 'no page has a problem that a program can find, on a laptop in dark colors', browsers: ['chromium'], run: scan((t) => t.laptop({ colorScheme: 'dark' })) },
  {
    name: 'every page fits a screen 320 wide, also with the text twice as large',
    browsers: ['chromium', 'webkit'],
    async run(t) {
      const wide = [];
      await everywhere(t, () => t.phone({ viewport: { width: 320, height: 640 } }), async (page, where) => {
        for (const size of ['', '200%']) {
          const over = await page.evaluate((fontSize) => {
            document.documentElement.style.fontSize = fontSize;
            return document.documentElement.scrollWidth - document.documentElement.clientWidth;
          }, size);
          if (over > 0) wide.push(`${where}${size && ', large text'}: ${over} px too wide`);
        }
        await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      });
      assert.deepEqual(wide, []);
    },
  },
];
