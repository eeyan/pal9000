import assert from 'node:assert/strict';
import { recordFor } from '../../src/assets/js/completion.js';
import { makeCopy } from '../../src/assets/js/copy-file.js';
import { moveOnInSitting, noteOf, pickInSitting, progressOf, queuedIds, setNote, setStar, starredIds, startSitting } from '../../src/assets/js/doc.js';
import { SETS, TERM } from '../../src/assets/js/term.js';
import { answer, drawn, progress, saved } from './kit.js';
import { DAY, finishWeek, idsOf, onDevice, questions, someone } from './semester.js';

const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const see = (page, text) => page.getByText(text).first().waitFor();
const gone = (page, text) => page.getByText(text).first().waitFor({ state: 'hidden' });

const student = (weeks, { at = Date.now() - 20 * DAY, missed = 2 } = {}) => weeks.reduce((doc, week, i) => finishWeek(doc, week, { at: at + i * DAY, missed }), someone());
// All questions of a week answered but the last one.
function almost(doc, week, at = Date.now() - DAY) {
  const [key, ids] = [`week-${week}`, idsOf(week)];
  return ids.slice(0, -1).reduce((d, id, i) => moveOnInSitting(pickInSitting(d, key, id, questions.get(id).answer, at + 2 * i + 1), key, at + 2 * i + 2), startSitting(doc, key, { ids }, at));
}
const weeksOf = async (page) => Object.keys(progressOf(await progress(page))).map(Number);
const online = (t, kind) => [...t.site.store.rows.keys()].filter((key) => key.startsWith(`${kind}/`));

// A device with these weeks done, at Settings.
async function has(t, device, weeks, name = '') {
  const page = await device();
  await onDevice(page, student(weeks));
  await t.open(page, '/settings/');
  await saved(page);
  if (name) await call(page, name);
  return page;
}
async function call(page, name) {
  await page.getByLabel('Your name').fill(name);
  await press(page, 'Save name');
}

// Copying stays in the page: the clipboard is that of whoever sits at this computer.
const noClipboard = (page) => page.addInitScript(() => { navigator.clipboard.writeText = async (text) => { window.copied = text; }; });

async function connect(t, page, from) {
  await press(from, 'Show code');
  const code = await from.locator('.code span[aria-hidden]').textContent();
  await t.open(page, '/connect/');
  await page.getByLabel('Code or recovery key').fill(code);
  await press(page, 'Connect');
}

export default [
  {
    name: 'two students take turns on one laptop, also without a connection, and neither sees anything of the other',
    local: true,
    async run(t) {
      const laptop = await has(t, t.laptop, [1, 2], 'Mei-Ling Vasquez');
      const mine = await progress(laptop);
      await press(laptop, 'Someone else’s turn');
      await press(laptop, 'Set it aside');
      await laptop.waitForURL(`${t.site.url}/`);
      await drawn(laptop);
      assert.deepEqual(await weeksOf(laptop), []);
      assert.match(await laptop.locator('h1').textContent(), /Ready to practice\?$/);

      await t.open(laptop, '/week-1/');
      await answer(laptop, true);
      await saved(laptop);
      await laptop.evaluate(() => navigator.serviceWorker.ready); // the pages are stored on the device
      t.site.down = true;
      await t.open(laptop, '/settings/');
      await call(laptop, 'Jordan Rivera');
      const theirs = await progress(laptop);
      await press(laptop, 'Continue as Mei-Ling Vasquez');
      await laptop.waitForURL(`${t.site.url}/`);
      await drawn(laptop);
      assert.deepEqual(await progress(laptop), mine);

      await t.open(laptop, '/settings/');
      assert.equal(await laptop.getByLabel('Your name').inputValue(), 'Mei-Ling Vasquez');
      await press(laptop, 'Continue as Jordan Rivera');
      await laptop.waitForURL(`${t.site.url}/`);
      t.site.down = false;
      await drawn(laptop);
      assert.deepEqual(await progress(laptop), theirs);
      await saved(laptop);
      assert.equal(online(t, 'acct').length, 2);
    },
  },
  {
    name: 'the browser is cleared while a page is open, and someone else starts in another one: nothing is mixed, and the page says where the first one\'s progress is',
    local: true,
    async run(t) {
      const phone = await has(t, t.phone, [5]);
      const old = await t.laptop();
      // It sleeps in the background, and hears nothing of what happens in other tabs.
      await old.addInitScript(() => addEventListener('storage', (event) => event.stopImmediatePropagation()));
      await onDevice(old, student([1, 2]));
      await t.open(old, '/settings/');
      await saved(old);
      await call(old, 'Mei-Ling Vasquez');
      await old.context().clearCookies();
      await old.evaluate(() => localStorage.clear());
      const next = await old.context().newPage();
      await connect(t, next, phone);
      await see(next, 'This device is connected');

      await old.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // somebody looks at it again
      await see(old, 'Some progress on this device was set aside, because it may be someone else’s.');
      assert.deepEqual(await weeksOf(old), [5]);
      await old.getByRole('link', { name: 'Look at it in Settings' }).click();
      await old.locator('[data-notice="aside"]').waitFor({ state: 'detached' });
      await press(old, 'Continue as Mei-Ling Vasquez');
      await old.waitForURL(`${t.site.url}/`);
      await drawn(old);
      await saved(old);
      assert.deepEqual([await weeksOf(old), await old.locator('[data-notice="aside"]').count()], [[1, 2], 0]);
      await phone.reload();
      await saved(phone);
      assert.deepEqual(await weeksOf(phone), [5]);
    },
  },
  {
    name: 'a device that another one disconnected keeps its work, says so, and can go on alone or be connected again',
    local: true,
    async run(t) {
      const phone = await has(t, t.phone, [1, 2]);
      const laptop = await t.laptop();
      await connect(t, laptop, phone);
      await see(laptop, 'This device is connected');
      await press(phone, 'Close');
      await see(phone, 'This device and 1 other are connected.');
      await press(phone, 'Disconnect all other devices');
      await press(phone, 'Disconnect them');
      await see(phone, 'No other device is connected.');

      await t.open(laptop, '/week-3/');
      await answer(laptop, true);
      await see(laptop, 'This device was disconnected from your saved progress.');
      await t.open(laptop, '/settings/#saving');
      await see(laptop, 'Your work here is not saved online any more.');
      assert.deepEqual(await weeksOf(laptop), [1, 2]);
      assert.equal(await laptop.locator('#key').isVisible(), false);
      await press(laptop, 'Continue separately');
      await see(laptop, 'Everything on this device is also online.');
      assert.deepEqual([await weeksOf(laptop), online(t, 'acct').length], [[1, 2], 2]);
    },
  },
  {
    name: 'everything is deleted: here, online, on the next visit; what someone else set aside stays; the other device is asked',
    local: true,
    async run(t) {
      const phone = await has(t, t.phone, [1, 2], 'Jordan Rivera');
      await press(phone, 'Someone else’s turn');
      await press(phone, 'Set it aside');
      await phone.waitForURL(`${t.site.url}/`);
      await drawn(phone);
      // What the site of last semester left behind, and a choice made here.
      await phone.evaluate(() => {
        for (const key of ['pal9000.review.v1', 'pal9000.progress.v1', 'pal9000.name.v1', 'pal9000.session:/week-1/', 'pal9000.installHint.v1']) localStorage.setItem(key, 'Mei-Ling Vasquez');
      });
      await t.open(phone, '/week-3/');
      await answer(phone, true);
      await saved(phone);
      await t.open(phone, '/settings/');
      await call(phone, 'Mei-Ling Vasquez');
      await phone.getByLabel('Dark').check();
      const laptop = await t.laptop();
      await connect(t, laptop, phone);
      await see(laptop, 'This device is connected');
      const [, record] = online(t, 'acct');

      await press(phone, 'Delete all my data');
      await see(phone, 'The progress that Jordan Rivera set aside on this device stays.');
      await press(phone, 'Delete everything');
      await see(phone, 'Your data has been deleted.');
      await drawn(phone);
      await phone.reload();
      await drawn(phone);
      const left = await phone.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('pal9000')));
      assert.deepEqual(left.map(([key]) => key.replace(/\d{10,}$/, '')).sort(), [`pal9000.aside.${TERM.id}.`, `pal9000.doc.${TERM.id}`]);
      assert.equal(JSON.stringify(left).includes('Vasquez'), false);
      assert.deepEqual([await weeksOf(phone), (await phone.context().cookies()).length], [[], 0]);
      const { value } = await t.site.store.get(record);
      assert.deepEqual(Object.keys(value).sort(), ['gone', 'id', 'v']);

      await laptop.clock.setFixedTime(Date.now() + 90_000); // a page that opens a moment later doesn't ask again
      await t.open(laptop, '/settings/#saving');
      await see(laptop, 'Your progress was deleted online, from another device.');
      await press(laptop, 'Keep it');
      await see(laptop, 'Everything on this device is also online.');
      assert.equal(Object.keys((await progress(laptop)).seen).length, 1);
    },
  },
  {
    name: 'a copy adds what is missing and takes nothing away, from a file, from a completion record, and not from last semester',
    async run(t) {
      const page = await has(t, t.phone, [3]);
      const old = student([1, 2, 3], { at: Date.now() - 40 * DAY, missed: 0 });
      const file = (text) => ({ name: 'copy.json', mimeType: 'application/json', buffer: Buffer.from(text) });
      await page.getByText('Restore a copy').click();
      const chooser = page.locator('input[type="file"]');
      await chooser.setInputFiles(file('{"format":"pal9000-backup-v2","progress":{}}'));
      await see(page, `This copy belongs to Fall 2026 and cannot be used in ${TERM.label}.`);

      await chooser.setInputFiles(file(makeCopy({ doc: old, name: 'Mei-Ling Vasquez', now: Date.now() - 40 * DAY })));
      await see(page, 'This copy has the name Mei-Ling Vasquez');
      await see(page, /It adds weeks 1 and 2, a better score for week 3/);
      await press(page, 'Cancel');
      assert.deepEqual(await weeksOf(page), [3]);
      await chooser.setInputFiles(file(makeCopy({ doc: old, name: 'Mei-Ling Vasquez', now: Date.now() - 40 * DAY })));
      await press(page, 'Add to my progress');
      await see(page, /Added. You have 3 finished weeks/);
      assert.deepEqual(await weeksOf(page), [1, 2, 3]);
      assert.equal(await page.getByLabel('Your name').inputValue(), 'Mei-Ling Vasquez');

      const { text } = recordFor(SETS[0], student([4]), 'Mei-Ling Vasquez');
      const paste = page.getByLabel('Or paste a copy or a completion record');
      await paste.fill(text);
      await press(page, 'Restore');
      await see(page, 'It adds week 4.');
      await press(page, 'Add to my progress');
      await press(page, 'Restore');
      await see(page, 'Everything in it is already here.');
      assert.deepEqual(await weeksOf(page), [1, 2, 3, 4]);
    },
  },
  {
    name: 'a copy that was downloaded can be restored by someone who has nothing left',
    async run(t) {
      const page = await has(t, t.laptop, [1, 2], 'Mei-Ling Vasquez');
      const download = page.waitForEvent('download');
      await press(page, 'Download a copy');
      const file = await download;
      assert.match(file.suggestedFilename(), /^PAL 9000 progress, \w+ \d+\.json$/);
      await see(page, `Look in your downloads for “${file.suggestedFilename()}”.`);

      const other = await t.phone();
      await t.open(other, '/settings/#copy');
      await other.getByText('Restore a copy').click();
      await other.locator('input[type="file"]').setInputFiles(await file.path());
      await press(other, 'Add to my progress');
      await see(other, /Added. You have 2 finished weeks/);
      const told = async (from) => { const doc = await progress(from); return [Object.values(progressOf(doc)).map(({ at, score, total }) => [at, score, total]), queuedIds(doc)]; };
      assert.deepEqual(await told(other), await told(page));
    },
  },
  {
    name: 'review questions cleared by mistake come back with one tap, also days later',
    async run(t) {
      const page = await has(t, t.phone, [1]);
      const before = queuedIds(await progress(page));
      await press(page, 'Clear my review questions');
      await see(page, `${before.length} questions will not come back for review`);
      await press(page, 'Clear');
      await see(page, `You cleared ${before.length} review questions.`);
      assert.deepEqual(queuedIds(await progress(page)), []);
      await saved(page);
      await t.open(page, '/review/');
      await see(page, 'You cleared your review questions. In Settings you can bring them back.');
      await t.open(page, '/settings/');
      await press(page, 'Bring them back');
      await gone(page, `You cleared ${before.length} review questions.`);
      assert.deepEqual(queuedIds(await progress(page)), before);
    },
  },
  {
    name: 'a note and a star that were removed are in the copy from earlier that day, and come back from there',
    async run(t) {
      const [first, second] = idsOf(1);
      const page = await t.phone();
      await onDevice(page, setStar(setNote(student([1]), first, 'cost or focus', Date.now() - DAY), second, true, Date.now() - DAY));
      await t.open(page, '/review/?show=notes');
      await saved(page);
      await page.locator(`#look-${first} summary`).first().click();
      await page.locator(`#${first}-note`).fill('');
      await page.locator(`#${first}-note`).blur();
      await t.open(page, '/review/?show=starred');
      await page.locator(`#look-${second} summary`).first().click();
      await press(page, 'Starred');
      await saved(page);
      await t.open(page, '/settings/');
      await page.getByText('Earlier copies', { exact: true }).click();
      await press(page, 'See what is in it');
      await see(page, 'It adds 1 note and 1 starred question.');
      await press(page, 'Add to my progress');
      const doc = await progress(page);
      assert.deepEqual([noteOf(doc, first), starredIds(doc)], ['cost or focus', [second]]);
    },
  },
  {
    name: 'kept on this device only: nothing of it is online any more, nor said to be; and it can be saved online again',
    local: true,
    async run(t) {
      const page = await has(t, t.phone, [1, 2]);
      await press(page, 'Keep my progress on this device only');
      await press(page, 'Keep it on this device only');
      await see(page, 'Your progress is on this device only.');
      assert.deepEqual([await weeksOf(page), (await page.context().cookies()).length], [[1, 2], 0]);
      const [record] = online(t, 'acct');
      assert.equal((await t.site.store.get(record)).value.docs, undefined);
      const text = (await page.locator('main').innerText()).replace(/save my progress online again/i, '');
      assert.doesNotMatch(text, /online|recovery key|other device/i);
      await press(page, 'Save my progress online again');
      await see(page, 'Everything on this device is also online.');
      assert.equal(online(t, 'acct').length, 2);
    },
  },
  {
    name: 'progress removed from a computer at the library is not there any more, whatever else is open, and the recovery key opens it again',
    async run(t) {
      const page = await t.laptop();
      await noClipboard(page);
      await onDevice(page, student([1, 2]));
      await t.open(page, '/settings/');
      await saved(page);
      await call(page, 'Mei-Ling Vasquez');
      const other = await page.context().newPage();
      await t.open(other, '/progress/');
      await other.evaluate(() => { window.before = true; });
      await press(page, 'Remove my progress from this device');
      await see(page, 'make sure that you have your recovery key');
      await page.getByRole('link', { name: 'Go to my recovery key' }).click();
      await press(page, 'Show my recovery key');
      await press(page, 'Copy');
      await gone(page, 'You have not saved your key yet.');
      const message = await page.evaluate(() => window.copied);
      await press(page, 'Remove');
      await see(page, 'Your progress has been removed from this device. It is still online.');
      await drawn(page);
      assert.deepEqual([await weeksOf(page), (await page.context().cookies()).length], [[], 0]);
      // The other tab has noticed it, and starts empty as well.
      await other.waitForFunction(() => !window.before && document.documentElement.dataset.ready === '');
      assert.equal(await other.evaluate(() => /Mei-Ling|w01-/.test(document.body.textContent + JSON.stringify({ ...localStorage }))), false);
      await t.open(page, '/connect/');
      await page.getByLabel('Code or recovery key').fill(message);
      await press(page, 'Connect');
      await see(page, 'This device is connected');
      assert.deepEqual(await weeksOf(page), [1, 2]);
    },
  },
  {
    name: 'a recovery key on paper: it counts as kept once the student says so, opens the progress on another phone, and is asked for again when it is replaced',
    async run(t) {
      const page = await has(t, t.phone, [1]);
      const paper = async () => (await page.locator('#key .code span[aria-hidden]').textContent()).toLowerCase().replaceAll('-', ' ');
      await press(page, 'Show my recovery key');
      const first = await paper();
      await press(page, 'I wrote it down');
      await see(page, 'Keep the paper where you can find it without this device.');
      await gone(page, 'You have not saved your key yet.');

      const other = await t.phone();
      await t.open(other, '/connect/');
      await other.getByLabel('Code or recovery key').fill(first);
      await press(other, 'Connect');
      await see(other, 'This device is connected');
      assert.deepEqual(await weeksOf(other), [1]);

      await press(page, 'Get a new key');
      await press(page, 'Get a new key');
      await see(page, 'Your new recovery key');
      await see(page, 'You have not saved your key yet.');
      assert.notEqual(await paper(), first);
    },
  },
  {
    name: 'the recovery key is asked for after a finished week, again after the next if it is not the moment, and never again once it is kept',
    async run(t) {
      const phone = await t.phone();
      await noClipboard(phone);
      await onDevice(phone, [1, 2, 3, 4].reduce((doc, week) => almost(doc, week), someone()));
      const finish = async (page, week) => {
        await t.open(page, `/week-${week}/`);
        await answer(page, true);
        await see(page, `Week ${week} complete`);
        return page.getByRole('heading', { name: 'Save your recovery key' }).isVisible();
      };
      assert.equal(await finish(phone, 1), true);
      await see(phone, 'Only this browser can open it until you save your recovery key.');
      await press(phone, 'Not now');
      await see(phone, 'You will be asked again after your next finished week.');
      await t.open(phone, '/');
      await see(phone, 'Your progress is saved online, but only this browser can open it. Save your recovery key');
      assert.equal(await finish(phone, 2), true);
      await press(phone, 'Show my recovery key');
      await press(phone, 'Copy');
      await see(phone, 'Copied. Now paste it where you can find it without this device');
      assert.match(await phone.evaluate(() => window.copied), new RegExp(`^PAL 9000 recovery key, ${TERM.label}: (\\w{4}-){4}\\w{4}\\n`));
      assert.equal(await phone.getByText('Only this browser can open it').count(), 0);
      assert.equal(await finish(phone, 3), false);
      await t.open(phone, '/');
      await saved(phone);
      assert.equal(await phone.getByText('only this browser can open it').count(), 0);

      await t.open(phone, '/settings/');
      const laptop = await t.laptop();
      await connect(t, laptop, phone);
      await see(laptop, 'This device is connected');
      assert.equal(await finish(laptop, 4), false);
    },
  },
  {
    name: 'the recovery key is not asked for where nothing is online, or on a page inside another app',
    async run(t) {
      const app = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0';
      for (const [options, choose] of [[{}, true], [{ userAgent: app }, false]]) {
        const phone = await t.phone(options);
        await onDevice(phone, almost(someone(), 1));
        if (choose) {
          await t.open(phone, '/settings/');
          await saved(phone);
          await press(phone, 'Keep my progress on this device only');
          await press(phone, 'Keep it on this device only');
          await see(phone, 'Your progress is on this device only.');
        }
        await t.open(phone, '/week-1/');
        await answer(phone, true);
        await see(phone, 'Week 1 complete');
        assert.equal(await phone.getByRole('heading', { name: 'Save your recovery key' }).count(), 0);
      }
    },
  },
  {
    name: 'what is being typed or read stays when another tab saves something',
    async run(t) {
      const page = await has(t, t.laptop, [1]);
      await press(page, 'Show my recovery key');
      const key = await page.locator('#key .code').textContent();
      await press(page, 'Someone else’s turn');
      await page.getByLabel('Your name').pressSequentially('Mei-Li');
      const tab = await page.context().newPage();
      await t.open(tab, '/week-2/');
      await answer(tab, true);
      await saved(tab);
      await page.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^pal9000\.doc\.\w+$/.test(k)))).doc.open).includes('week-2'));
      await page.keyboard.type('ng');
      assert.equal(await page.getByLabel('Your name').inputValue(), 'Mei-Ling');
      assert.equal(await page.locator('#key .code').textContent(), key);
      assert.equal(await page.getByRole('button', { name: 'Set it aside' }).isVisible(), true);
    },
  },
  {
    name: 'light or dark: the choice shows at once, stays, and can be left to the device again',
    async run(t) {
      const page = await t.phone({ colorScheme: 'light' });
      const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
      await t.open(page, '/settings/');
      assert.equal(await theme(), 'light');
      await page.getByLabel('Dark').check();
      assert.equal(await theme(), 'dark');
      await t.open(page, '/');
      assert.equal(await theme(), 'dark');
      await t.open(page, '/settings/');
      assert.equal(await page.getByLabel('Dark').isChecked(), true);
      await page.getByLabel('Same as my device').check();
      assert.equal(await theme(), 'light');
    },
  },
  {
    name: 'a browser that stores nothing says so, and its student gets back to their work with the recovery key',
    async run(t) {
      const page = await t.laptop();
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
        navigator.clipboard.writeText = async (text) => { window.copied = text; };
      });
      await t.open(page, '/week-1/');
      await answer(page, true);
      await saved(page);
      await t.open(page, '/settings/');
      await see(page, 'This browser does not keep your work when you close it.');
      assert.equal(await page.locator('.site-head .lamp').textContent(), 'Saved'); // and no joke next to it
      assert.equal(await page.getByRole('button', { name: 'Someone else’s turn' }).count(), 0);
      await page.getByLabel('Dark').check();
      await see(page, 'This browser cannot store your choice.');
      await press(page, 'Show my recovery key');
      await press(page, 'Copy');
      const other = await t.phone();
      await t.open(other, '/connect/');
      await other.getByLabel('Code or recovery key').fill(await page.evaluate(() => window.copied));
      await press(other, 'Connect');
      await see(other, 'Your progress is here: 1 answered question.');
    },
  },
  {
    name: 'the home-screen hint: only after practicing on a phone, until it is closed or done',
    async run(t) {
      const title = 'Keep PAL in your pocket';
      const phone = await t.phone();
      await t.open(phone, '/');
      assert.equal(await phone.getByText(title).count(), 0);
      await t.open(phone, '/week-1/');
      await answer(phone, true);
      await t.open(phone, '/');
      await see(phone, 'Tap Share, then Add to Home Screen.');
      await press(phone, 'Close');
      await see(phone, 'You can always read how to do this under');
      await t.open(phone, '/');
      assert.equal(await phone.getByText(title).count(), 0);

      const android = await t.phone({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36' });
      await onDevice(android, student([1]));
      await t.open(android, '/');
      await see(android, 'Open the browser menu, then tap Add to Home screen.');
      await android.evaluate(() => dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt: async () => { window.asked = true; }, userChoice: Promise.resolve({ outcome: 'accepted' }) })));
      await press(android, 'Add to home screen');
      await gone(android, title);
      assert.equal(await android.evaluate(() => window.asked), true);

      const laptop = await t.laptop();
      await onDevice(laptop, student([1]));
      await t.open(laptop, '/');
      assert.equal(await laptop.getByText(title).count(), 0);
    },
  },
];
