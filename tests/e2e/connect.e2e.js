import assert from 'node:assert/strict';
import { progressOf } from '../../src/assets/js/doc.js';
import { answer, drawn, open, progress, saved } from './kit.js';
import { DAY, finishWeek, onDevice, someone } from './semester.js';

const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const see = (page, text) => page.getByText(text).first().waitFor();

const student = (weeks, { at = Date.now() - 20 * DAY, missed = 2 } = {}) => weeks.reduce((doc, week, i) => finishWeek(doc, week, { at: at + i * DAY, missed }), someone());
const weeksOf = async (page) => Object.keys(progressOf(await progress(page))).map(Number);

// Everything a page asks for, to see who is told a code.
function listen(page) {
  const requests = [];
  page.context().on('request', (r) => requests.push({ path: new URL(r.url()).pathname, all: [r.url(), r.postData(), JSON.stringify(r.headers())].join('\n') }));
  return (code) => [...new Set(requests.filter((r) => r.all.replaceAll('-', '').includes(code)).map((r) => r.path))];
}

async function has(t, device, weeks, name = '') {
  const page = await device();
  if (weeks.length) await onDevice(page, student(weeks));
  await t.open(page, '/settings/');
  if (weeks.length) await saved(page);
  if (name) {
    await page.getByLabel('Your name').fill(name);
    await press(page, 'Save name');
  }
  return page;
}

async function codeFrom(page) {
  await press(page, 'Show code');
  await see(page, 'Waiting for your other device');
  return (await page.locator('.code span[aria-hidden]').textContent()).replace('-', '');
}

// Copying stays in the page: the clipboard is that of whoever sits at this computer.
async function keyFrom(page) {
  await page.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.copied = text; }; });
  await press(page, 'Show my recovery key');
  await press(page, 'Copy');
  return page.evaluate(() => window.copied);
}

const field = (page) => page.getByLabel('Code or recovery key');
async function enter(page, code) {
  await field(page).fill(code);
  await press(page, 'Connect');
}

// What a camera reads from the square code on the screen.
async function scan(page) {
  const picture = (await page.locator('.qr').screenshot()).toString('base64');
  return page.evaluate(async (base64) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
    const [found] = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(image);
    return found?.rawValue;
  }, picture);
}

// A device that keeps passkeys, with a finger always on the sensor. Phones back them up
// with the owner's account; some laptops don't.
async function passkeysOn(page, { backedUp = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
      defaultBackupEligibility: backedUp, defaultBackupState: backedUp,
    },
  });
  return {
    all: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials,
    add: (credential) => cdp.send('WebAuthn.addCredential', { authenticatorId, credential }),
  };
}

export default [
  {
    name: 'a code from the laptop, typed as people type, brings the phone up to date, and both go on together',
    async run(t) {
      const laptop = await has(t, t.laptop, [1, 2, 3], 'Mei-Ling Vasquez');
      const phone = await t.phone();
      const told = [listen(laptop), listen(phone)];
      const code = await codeFrom(laptop);
      await t.open(phone, '/connect/');
      await enter(phone, ` ${code.slice(0, 4).toLowerCase()} ${code.slice(4).toLowerCase()}`);
      await see(phone, 'This device is connected');
      await see(phone, /3 finished weeks/);
      await see(laptop, 'Your other device is connected.');
      await see(laptop, 'This device and 1 other are connected.');
      assert.deepEqual(await progress(phone), await progress(laptop));

      await phone.getByRole('link', { name: 'Go to Practice' }).click();
      await phone.waitForURL(`${t.site.url}/`);
      await t.open(phone, '/week-4/');
      await answer(phone, true);
      await saved(phone);
      await laptop.clock.setFixedTime(Date.now() + 90_000); // a page that opens a moment later doesn't ask again
      await t.open(laptop, '/week-4/');
      assert.match(await laptop.locator('.quiz-n').textContent(), /^Question 2 of/);

      assert.deepEqual(told.flatMap((who) => who(code)), ['/api/join']);
      const again = await t.phone();
      await t.open(again, '/connect/');
      await enter(again, code);
      await see(again, 'This code is not correct or has expired.');
    },
  },
  {
    name: 'the square code opens the page with the code filled in, out of the address at once, and used only when the student says so',
    async run(t) {
      const laptop = await has(t, () => t.laptop({ colorScheme: 'dark' }), [1, 2]);
      const code = await codeFrom(laptop);
      const link = `${t.site.url}/connect/#${code}`;
      if (t.engine === 'chromium') assert.equal(await scan(laptop), link);
      const phone = await t.phone();
      const told = listen(phone);
      await phone.goto(link);
      await drawn(phone);
      assert.equal(phone.url(), `${t.site.url}/connect/`);
      assert.equal(await field(phone).inputValue(), `${code.slice(0, 4)}-${code.slice(4)}`);
      await phone.waitForLoadState('networkidle');
      assert.deepEqual([told(code), await weeksOf(phone)], [[], []]);
      await press(phone, 'Connect');
      await see(phone, 'This device is connected');
      assert.deepEqual([await weeksOf(phone), told(code)], [[1, 2], ['/api/join']]);
    },
  },
  {
    name: 'the phone is gone: the recovery key brings everything back, from the message it was sent in or its link',
    async run(t) {
      const old = await has(t, t.phone, [1, 2, 3, 4]);
      const message = await keyFrom(old);
      const before = await progress(old);
      await old.context().close();

      const phone = await t.phone();
      await t.open(phone, '/connect/');
      await enter(phone, message);
      await see(phone, 'This device is connected');
      assert.deepEqual(await progress(phone), before);

      const laptop = await t.laptop();
      await t.open(laptop, new URL(/http\S+#\S+/.exec(message)[0]).href.slice(t.site.url.length));
      await press(laptop, 'Connect');
      await see(laptop, 'This device is connected');
      assert.deepEqual(await progress(laptop), before);
    },
  },
  {
    name: 'the recovery key kept as a passkey: a new phone needs a finger and nothing else, until there is a newer key',
    browsers: ['chromium'],
    async run(t) {
      const old = await t.phone();
      const first = await passkeysOn(old);
      await onDevice(old, student([1, 2]));
      await t.open(old, '/settings/');
      await saved(old);
      await press(old, 'Show my recovery key');
      await press(old, 'Save with Face ID, fingerprint or screen lock');
      await see(old, 'Saved. On a new device');
      const [passkey] = await first.all();
      const before = await progress(old);

      const phone = await t.phone();
      const second = await passkeysOn(phone);
      await t.open(phone, '/connect/');
      await press(phone, 'Use a passkey');
      await see(phone, 'No passkey was used.');
      await second.add(passkey);
      await press(phone, 'Use a passkey');
      await see(phone, 'This device is connected');
      assert.deepEqual(await progress(phone), before);

      await press(old, 'Get a new key');
      await press(old, 'Get a new key');
      await see(old, 'Your new recovery key');
      const late = await t.phone();
      await (await passkeysOn(late)).add(passkey);
      await t.open(late, '/connect/');
      await press(late, 'Use a passkey');
      await see(late, 'This passkey holds an older recovery key');
      assert.deepEqual(await weeksOf(late), []);

      const laptop = await has(t, t.laptop, [1]);
      await passkeysOn(laptop, { backedUp: false });
      await press(laptop, 'Show my recovery key');
      await press(laptop, 'Save with Face ID, fingerprint or screen lock');
      await see(laptop, 'Saved, but only on this device.');
      await see(laptop, 'You have not saved your key yet.');
    },
  },
  {
    name: 'progress that is on the device already: added if it is the same student\'s, set aside if it is someone else\'s, untouched if the code is wrong',
    async run(t) {
      const laptop = await has(t, t.laptop, [1, 2], 'Mei-Ling Vasquez');
      const phone = await has(t, t.phone, [3]);
      await t.open(phone, '/connect/');
      await enter(phone, await codeFrom(laptop));
      await see(phone, 'This device already has some progress. Is it yours?');
      await see(phone, /It has 1 finished week/);
      await press(phone, 'Yes, add it to mine');
      await see(phone, 'This device is connected');
      assert.deepEqual(await weeksOf(phone), [1, 2, 3]);

      const shared = await has(t, t.laptop, [5], 'Jordan Rivera');
      const theirs = await progress(shared);
      await t.open(shared, '/connect/');
      await enter(shared, 'ZZZZ-ZZZZ');
      await see(shared, 'and the name Jordan Rivera');
      await press(shared, 'No, it is someone else’s');
      await see(shared, 'This code is not correct or has expired.');
      assert.equal(await field(shared).inputValue(), 'ZZZZ-ZZZZ');
      assert.deepEqual(await progress(shared), theirs);

      await press(laptop, 'Close');
      await enter(shared, await codeFrom(laptop));
      await press(shared, 'No, it is someone else’s');
      await see(shared, 'This device is connected');
      await see(shared, 'What was on this device before is set aside.');
      assert.equal(await shared.getByText('Jordan').count(), 0);
      assert.deepEqual(await weeksOf(shared), [1, 2, 3]);
      await t.open(shared, '/settings/#shared');
      await press(shared, 'Continue as Jordan Rivera');
      await shared.waitForURL(`${t.site.url}/`);
      await drawn(shared);
      assert.deepEqual(await weeksOf(shared), [5]);
      assert.deepEqual(await weeksOf(laptop), [1, 2, 3]);
    },
  },
  {
    name: 'a cleared browser that still has the cookie of somebody else, on a bad connection: nobody\'s work gets into the other\'s',
    local: true,
    async run(t) {
      const jordan = await has(t, t.laptop, [5]);
      const phone = await has(t, t.phone, [1, 2]);
      const shared = await t.laptop({ storageState: { cookies: await jordan.context().cookies(), origins: [] } });
      const line = await t.line();
      line.trouble = (path) => (path === '/api/sync' ? 'drop' : null);
      await open(shared, `${line.url}/connect/`);
      await enter(shared, await codeFrom(phone));
      await see(shared, 'There is more progress for this browser than this page has shown.');
      assert.equal(await progress(shared), null);

      line.trouble = () => null;
      await press(shared, 'Connect');
      await see(shared, 'This device already has some progress. Is it yours?');
      await see(shared, /It has 1 finished week/);
      await press(shared, 'No, it is someone else’s');
      await see(shared, 'This device is connected');
      for (const [page, weeks] of [[shared, [1, 2]], [phone, [1, 2]], [jordan, [5]]]) {
        await page.reload();
        await drawn(page);
        await saved(page);
        assert.deepEqual(await weeksOf(page), weeks);
      }
    },
  },
  {
    name: 'whatever goes wrong with a code is said in words, and the code is still in the field',
    local: true,
    async run(t) {
      const phone = await t.phone();
      await t.open(phone, '/connect/');
      const says = async (code, words) => {
        await enter(phone, code);
        await see(phone, words);
        assert.equal(await field(phone).inputValue(), code);
      };
      await says('', 'Enter the code first.');
      await says('7KQ4-M2X', 'This one has 7.');
      await says('7KQ4-M2XP', 'This code is not correct or has expired.');
      await says('7KQ4-M2XP-7KQ4-M2XP-7KQ4', 'This recovery key is not correct.');
      t.site.down = true;
      await says('7KQ4-M2XP', 'There is no connection right now.');
      t.site.down = false;
      await phone.context().setOffline(true);
      await says('7KQ4-M2XP', 'There is no connection right now.');
    },
  },
];
