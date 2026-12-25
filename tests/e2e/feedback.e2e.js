import assert from 'node:assert/strict';
import { answer, drawn, goOn, saved } from './kit.js';

const text = (page, selector) => page.locator(selector).first().textContent();
const focused = (page) => page.evaluate(() => document.activeElement.textContent);
const arrived = (t, what) => [...t.site.store.rows].filter(([key]) => key.startsWith(`${what}/`)).map(([, row]) => JSON.parse(row.json));
const counted = (t) => arrived(t, 'stats').reduce((sum, row) => sum + row.counts.n, 0);
const report = (page, within = page) => within.getByRole('button', { name: 'Report a problem' });
const send = (within) => within.getByRole('button', { name: 'Send', exact: true });
const words = (within) => within.getByRole('textbox', { name: /^Your message/ });

async function until(true_, what) {
  for (let i = 0; i < 100; i += 1) {
    if (true_()) return;
    await new Promise((r) => { setTimeout(r, 100); });
  }
  assert.fail(`never happened: ${what}`);
}

// What reaches the server, as [path, cookie].
function listen(t) {
  const { handle } = t.site.api;
  const heard = [];
  t.site.api.handle = (req, from) => {
    heard.push([new URL(req.url).pathname, req.headers.get('cookie')]);
    return handle(req, from);
  };
  return heard;
}

// Can it be seen and pressed where it is, with nothing lying on top?
const inTheOpen = (locator) => locator.evaluate((node) => {
  const { left, top, right, bottom } = node.getBoundingClientRect();
  return node.contains(document.elementFromPoint((left + right) / 2, top + 2)) && node.contains(document.elementFromPoint((left + right) / 2, bottom - 2));
});

export default [
  {
    name: 'a message written without a connection is not called sent; it arrives by itself later, once, and does not say whose it is',
    local: true,
    async run(t) {
      const heard = listen(t);
      const page = await t.phone();
      await t.open(page, '/week-1/');
      await answer(page);
      await saved(page);
      await page.getByRole('link', { name: 'Send feedback' }).click();
      await drawn(page);
      await send(page).click();
      assert.equal(await text(page, '.problem'), 'Write a few words first.');
      await page.getByRole('radio', { name: 'Something does not work' }).check();
      await words(page).fill('The answers do not react when I tap them.');
      await page.context().setOffline(true);
      await send(page).click();
      await page.getByText('Saved on this device. It will be sent when you are connected.').waitFor();
      assert.match(await focused(page), /^Saved on this device/);
      await page.context().setOffline(false);
      await until(() => arrived(t, 'feedback').length, 'the message arrives, with nothing more to do');
      await t.open(page, '/');
      await page.waitForTimeout(500);
      const [message, ...more] = arrived(t, 'feedback');
      assert.deepEqual(more, []);
      assert.partialDeepStrictEqual(message, { kind: 'site', about: 'broken', text: 'The answers do not react when I tap them.', page: '/week-1/' });
      assert.notDeepEqual(await page.context().cookies(), []); // there is one that could have come along
      assert.ok(heard.every(([path, cookie]) => path !== '/api/feedback' || cookie === null));
    },
  },
  {
    name: 'a problem is reported right under the question, and neither the place nor what was typed is lost',
    local: true,
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/week-1/');
      await answer(page, false, { next: false });
      const [id, pick] = await page.evaluate(() => [document.querySelector('.ask').id.replace('-ask', ''), document.querySelector('.option input:checked').value]);
      await report(page).click();
      assert.ok(await inTheOpen(send(page)), 'the whole form can be seen, down to the button');
      await send(page).click();
      assert.equal(await text(page, '.feedback-form .problem'), 'Choose what the problem is, or write it.');
      await words(page).fill('I think mine is right as well.');
      await page.getByRole('button', { name: 'Cancel' }).click();
      assert.equal(await words(page).count(), 0);
      assert.equal(await focused(page), 'Report a problem');
      await report(page).click();
      assert.equal(await words(page).inputValue(), 'I think mine is right as well.');
      await page.getByRole('radio', { name: 'The answer looks wrong' }).check();
      await send(page).click();
      const thanks = page.getByText('Sent. Thank you.');
      await thanks.waitFor();
      assert.equal(await focused(page), 'Sent. Thank you.');
      assert.ok(await inTheOpen(thanks), 'the thanks can be seen');
      assert.partialDeepStrictEqual(arrived(t, 'feedback'), [{ kind: 'question', about: 'wrong', text: 'I think mine is right as well.', question: id, pick, mixed: false, page: '/week-1/' }]);
      assert.match(await text(page, '.quiz-n'), /^Question 1 of/);
      await goOn(page);
      assert.match(await text(page, '.quiz-n'), /^Question 2 of/);
    },
  },
  {
    name: 'a problem can be reported with the keyboard alone',
    browsers: ['chromium', 'firefox'],
    local: true,
    async run(t) {
      const page = await t.laptop();
      await t.open(page, '/week-1/');
      await answer(page, true, { next: false });
      await report(page).focus();
      for (const key of ['Enter', 'Tab', 'ArrowDown', 'Tab']) await page.keyboard.press(key);
      await page.keyboard.type('In the second sentence.');
      for (const key of ['Tab', 'Enter']) await page.keyboard.press(key);
      await page.getByText('Sent. Thank you.').waitFor();
      assert.partialDeepStrictEqual(arrived(t, 'feedback'), [{ about: 'unclear', text: 'In the second sentence.' }]);
      await page.keyboard.press('Tab');
      assert.equal(await focused(page), 'Next question');
    },
  },
  {
    name: 'the end of a week: each question has a form of its own, and the first tries are added to the class totals once, after the page is left',
    local: true,
    async run(t) {
      const heard = listen(t);
      const page = await t.phone();
      await t.open(page, '/week-1/');
      const of = await page.locator('.sheet.small .dot').count();
      for (let i = 0; i < of; i += 1) await answer(page, i !== 1);
      await answer(page);
      await page.locator('.finish-title').waitFor();

      const cards = page.locator('.look');
      for (const n of [1, 2]) {
        await cards.nth(n).locator('summary').first().click();
        await report(page, cards.nth(n)).click();
        await words(cards.nth(n)).fill(`About card ${n}`);
      }
      await send(cards.nth(2)).click();
      await cards.nth(2).getByText('Sent. Thank you.').waitFor();
      assert.equal(await words(cards.nth(1)).inputValue(), 'About card 1');
      assert.partialDeepStrictEqual(arrived(t, 'feedback'), [{ text: 'About card 2', question: (await cards.nth(2).getAttribute('id')).replace('look-', '') }]);

      await saved(page);
      assert.equal(counted(t), 0);
      await page.goto('about:blank');
      await until(() => counted(t), 'the answers are counted');
      const [{ counts }] = arrived(t, 'stats').filter((row) => row.counts.n);
      assert.equal(Object.keys(counts.questions).length, of);
      assert.ok(heard.every(([path, cookie]) => path !== '/api/stats' || cookie === null), 'they come without the cookie');

      if (t.engine !== 'chromium') return; // once is enough for the rest
      await t.open(page, '/week-1/');
      await page.getByRole('button', { name: 'Take week 1 again' }).click();
      for (let i = 0; i < of; i += 1) await answer(page);
      await page.locator('.finish-title').waitFor();
      const before = heard.length;
      await t.open(page, '/');
      await saved(page);
      await page.waitForTimeout(500);
      assert.equal(counted(t), 1);
      assert.deepEqual(heard.slice(before).filter(([path]) => path === '/api/stats'), []);
    },
  },
  {
    name: 'a link about one question shows which one it is, and the message says so too',
    local: true,
    async run(t) {
      const page = await t.phone();
      await t.open(page, '/feedback/?question=w01-q02');
      assert.match(await text(page, '#message .panel'), /^About a question from week 1: “.{20,}”$/);
      await page.getByRole('radio', { name: 'There is a typo' }).check();
      await send(page).click();
      await page.getByText('Sent. Thank you.').waitFor();
      assert.partialDeepStrictEqual(arrived(t, 'feedback'), [{ kind: 'question', about: 'typo', question: 'w01-q02', pick: null }]);
      await page.getByRole('button', { name: 'Write another message' }).click();
      assert.ok(await page.getByRole('radio', { name: 'The answer looks wrong' }).evaluate((node) => node === document.activeElement));
      await t.open(page, '/feedback/?question=w01-q99');
      assert.equal(await page.getByText('What is it about?').count(), 1);
    },
  },
];
