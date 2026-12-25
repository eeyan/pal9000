// One student with more than one device, and answers given on them while they couldn't
// hear of each other. Whatever comes in afterwards: every answer counts, and nothing
// moves under the eyes of someone who is reading or has chosen an answer.
import assert from 'node:assert/strict';
import { answer, drawn, goOn, progress, saved } from './kit.js';
import { answerAll, DAY, finishWeek, idsOf, onDevice, questions, someone } from './semester.js';

const MINUTE = 60_000;
const ONE = 'week-1';
const ids = idsOf(1);
const of = ids.length;
const ago = (minutes) => Date.now() - minutes * MINUTE;

const text = (page, selector) => page.locator(selector).first().textContent();
const press = (page, name) => page.getByRole('button', { name }).click();
const at = (page) => text(page, '.quiz-n');
const chosen = (page) => page.locator('.option input:checked:enabled').getAttribute('value', { timeout: 1_000 });
const shownAnswers = (page) => page.locator('.option input').evaluateAll((all) => all.map((x) => x.value).join(''));

// Something from the week before, so that there is a record to share.
const known = () => finishWeek(someone(), 2, { at: Date.now() - 3 * DAY });
const started = (doc, how) => answerAll(doc, ONE, ids, { mode: 'week', ...how }).doc;

// Devices of one student, a phone and then laptops, each with a document of its own and
// opened at `path`. None has heard of the others yet, and none has a connection.
async function apart(t, path, ...docs) {
  const first = await t.laptop();
  await onDevice(first, known());
  await t.open(first, '/help/');
  await saved(first);
  const cookies = await first.context().cookies();
  await first.context().close();

  const { handle } = t.site.api;
  t.site.api.handle = async () => Response.json({ error: 'busy' }, { status: 503 });
  const pages = await Promise.all(docs.map(async (doc, i) => {
    const page = await (i ? t.laptop : t.phone)({ storageState: { cookies, origins: [] } });
    await onDevice(page, doc);
    await t.open(page, path);
    await page.context().setOffline(true);
    return page;
  }));
  t.site.api.handle = handle;
  return pages;
}

// Back in reach of the server, one after the other.
async function reconnect(...pages) {
  for (const page of pages) {
    await page.context().setOffline(false);
    await saved(page);
  }
}

// The page asks the server for what is new. (By itself it does that when it opens or
// comes back, and not within a minute of the last time.)
const look = (page) => page.evaluate(async () => {
  const { sync } = await import(new URL('app.js', document.querySelector('script[type="module"][src^="/assets/"]').src));
  await sync.run();
});

export default [
  {
    name: 'what was answered in a tunnel counts, though the week was finished and begun again on the laptop meanwhile',
    browsers: ['webkit'],
    local: true,
    async run(t) {
      const finished = finishWeek(known(), 1, { at: ago(90), missed: of - 5 });
      const [phone, laptop] = await apart(t, '/week-1/', started(known(), { at: ago(60), left: 2 }), started(finished, { at: ago(20), mix: true, left: of - 1 }));
      await reconnect(laptop, phone);
      assert.equal(await at(phone), `Question ${of - 1} of ${of}`);
      await answer(phone);
      await answer(phone);
      assert.match(await text(phone, '.score'), new RegExp(`^${of} of ${of}`));
    },
  },
  {
    name: 'three devices that began the same week apart make one week of it, and end up with the same',
    local: true,
    async run(t) {
      const docs = [3, 5, 1].map((n, i) => started(known(), { at: ago(60 - i), missed: i ? [] : [ids[1]], left: of - n }));
      const all = await apart(t, '/week-1/', ...docs);
      await reconnect(...all);
      await Promise.all(all.map(look));
      assert.deepEqual(await Promise.all(all.map(at)), Array(3).fill(`Question 6 of ${of}`));

      const [phone, laptop] = all;
      for (let i = 5; i < of; i += 1) await answer(phone);
      await answer(phone); // the second try at the one that was missed
      assert.match(await text(phone, '.score'), new RegExp(`^${of - 1} of ${of}`));
      await saved(phone);
      await laptop.reload();
      await drawn(laptop);
      await look(laptop);
      assert.deepEqual(await progress(laptop), await progress(phone));
    },
  },
  {
    name: 'an answer that is chosen stays, though an explanation is open on the laptop',
    browsers: ['chromium'],
    local: true,
    async run(t) {
      const [phone, laptop] = await apart(t, '/week-1/', started(known(), { at: ago(9), left: of - 4 }), started(known(), { at: ago(8), left: of - 1 }));
      await answer(laptop, false, { next: false });
      await phone.locator('.option input').nth(1).check({ force: true });
      const before = [await at(phone), await chosen(phone)];
      await reconnect(laptop, phone);
      assert.deepEqual([await at(phone), await chosen(phone)], before);
      await answer(phone);
      assert.equal(await at(phone), `Question 6 of ${of}`); // and not the laptop's explanation
    },
  },
  {
    name: 'a week taken again on two devices at once: the question, the order of its answers and the choice stay',
    browsers: ['firefox'],
    local: true,
    async run(t) {
      const finished = finishWeek(known(), 1, { at: ago(90) });
      const [phone, laptop] = await apart(t, '/week-1/', finished, finished);
      await press(laptop, 'Take week 1 again');
      await answer(laptop);
      await press(phone, 'Take week 1 again');
      await answer(phone);
      await answer(phone);
      await phone.locator('.option input').nth(1).check({ force: true });
      const now = async () => [await at(phone), await shownAnswers(phone), await chosen(phone)];
      const before = await now();
      await reconnect(laptop, phone);
      assert.deepEqual(await now(), before);
      await answer(phone, true, { next: false });
      assert.deepEqual([await text(phone, '.verdict'), await shownAnswers(phone)], ['Correct', before[1]]);
    },
  },
  {
    name: 'an explanation stays until it has been read, while the week goes on on the laptop',
    browsers: ['webkit'],
    local: true,
    async run(t) {
      const both = started(known(), { at: ago(9), left: of - 2 });
      const [phone, laptop] = await apart(t, '/week-1/', both, both);
      await answer(phone, false, { next: false });
      await answer(laptop);
      await answer(laptop);
      await reconnect(laptop, phone);
      assert.deepEqual([await at(phone), await text(phone, '.verdict')], [`Question 3 of ${of}`, 'Not correct']);
      await goOn(phone);
      assert.deepEqual([await at(phone), await text(phone, '.quiz-note')], [`Question 5 of ${of}`, 'Your earlier answers have been added.']);
    },
  },
  {
    name: 'a finished week still counts as finished when a few answers from before turn up',
    browsers: ['firefox'],
    local: true,
    async run(t) {
      const [, laptop] = await apart(t, '/', started(known(), { at: ago(60), left: of - 2 }), finishWeek(known(), 1, { at: ago(50), missed: of - 5 }))
        .then(async (both) => { await reconnect(...both); return both; });
      await t.open(laptop, '/');
      assert.match(await text(laptop, '[data-week="1"] .week-state'), new RegExp(`^5 of ${of}`));
    },
  },
  {
    name: 'two practice tests begun apart stay two, each with its own answers',
    browsers: ['chromium'],
    local: true,
    async run(t) {
      // The laptop has just had the five questions that come last on the phone.
      const pool = [...questions.keys()];
      const test = (list, left) => answerAll(known(), 'test-1', list, { at: ago(30 + left), mode: 'practice', atEnd: true, mix: true, left }).doc;
      const [phone, laptop] = await apart(t, '/practice-test/#test-1', test(pool.slice(0, 10), 6), test(pool.slice(5, 15), 5));
      await reconnect(laptop, phone);
      for (let i = 4; i < 10; i += 1) {
        assert.equal(await at(phone), `Question ${i + 1} of 10`);
        await answer(phone, true, { next: false });
      }
      assert.equal(await text(phone, '.finish-title'), 'Your result');
      await saved(phone);
      await look(laptop);
      await laptop.reload();
      await drawn(laptop);
      assert.equal(await at(laptop), 'Question 6 of 10');
    },
  },
  {
    name: 'the same week in two tabs: neither asks again what was answered in the other, and nothing is lost',
    async run(t) {
      const one = await t.laptop();
      await t.open(one, '/week-1/');
      const two = await one.context().newPage();
      await t.open(two, '/week-1/');
      await answer(one, false);
      await answer(one);
      // The question that was on screen here has been answered: now it says how that went.
      assert.deepEqual([await at(two), await text(two, '.verdict')], [`Question 1 of ${of}`, 'Not correct']);
      await goOn(two);
      assert.equal(await at(two), `Question 3 of ${of}`);
      await one.locator('.option input').nth(1).check({ force: true });
      await answer(two, true, { next: false });
      await goOn(one);
      assert.equal(await at(one), `Question 4 of ${of}`);
      const { open } = await progress(one);
      assert.deepEqual(Object.values(open[ONE].starts).map((s) => Object.keys(s.picks)), [ids.slice(0, 3)]);
    },
  },
];
