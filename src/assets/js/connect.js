// Connect this device to a student's progress online: with a code from another device,
// with the recovery key, or with a passkey that holds that key.

import { afterSwitchGoTo, keepOpenWhile, ready, started, store, sync } from './app.js';
import { codeIn, grouped, why } from './codes.js';
import { contents } from './copy-file.js';
import { isEmpty } from './doc.js';
import { $, fill, goTo, h } from './dom.js';
import { actions, press, waitFor } from './panel.js';
import { canUsePasskey, readPasskey } from './passkey.js';

const view = $('#view');
const form = $('#connect');
const field = $('#code');
const problem = $('#problem');
const question = $('#question');
const p = (...text) => h('p', {}, text);

// A code in the address goes into the field and out of the address at once: the
// history of a browser is no place for it. It is not used until the student says so,
// since links are also opened by mail scanners, and by people who were tricked.
function takeFromAddress() {
  const hash = location.hash.slice(1);
  if (!hash || document.getElementById(hash)) return; // a part of this page
  history.replaceState(null, '', location.pathname);
  const { code } = codeIn(`/connect/#${hash}`);
  if (code) field.value = grouped(code);
}
takeFromAddress();
addEventListener('hashchange', takeFromAddress);

// ---------- what can go wrong ----------

const WRONG = {
  code: 'This code is not correct or has expired. Get a new one on your other device.',
  key: 'This recovery key is not correct. Check each character. If you have got a new key since, only that one works.',
  passkey: 'This passkey holds an older recovery key, which does not work any more. Use your newest key, or a code from another device.',
};
const NO_PASSKEY = {
  canceled: 'No passkey was used. If this device has none for PAL 9000, enter a code instead.',
  'no-key': 'This passkey does not hold a recovery key. Enter a code instead.',
  failed: 'Passkeys do not work in this browser. Enter a code instead.',
};

// Back to the form, with everything that was entered.
function fail(words, { inField = false } = {}) {
  fill(question);
  form.hidden = false;
  problem.textContent = words;
  field.setAttribute('aria-invalid', String(inField));
  if (inField) field.focus();
  else problem.scrollIntoView({ block: 'nearest' });
}

// ---------- connecting ----------

// `from` is what the code came as: 'code', 'key' or 'passkey'.
async function connect(code, from) {
  await ready; // until then it isn't known whether there is progress here
  if (isEmpty(store.doc)) await join(code, from);
  else askWhose(code, from);
}

// `mine`: what is here, if the student has said that it is theirs. → whether it worked
async function join(code, from, { mine = null, setAside = false } = {}) {
  const answer = await sync.connect(code, { mine });
  // On a bad connection, what this browser had online may turn up only now.
  if (answer.error === 'look-first' && (store.pass || !isEmpty(store.doc))) {
    await connect(code, from);
    return false;
  }
  if (answer.error) {
    const wrong = answer.error === 'wrong-code';
    fail(wrong ? WRONG[from] : why(answer), { inField: wrong && from !== 'passkey' });
    return false;
  }
  // Something this same student set aside here before? Then it belongs in, too.
  const record = (pass) => pass?.split('.')[0];
  for (const aside of store.asides()) if (record(aside.pass) === record(store.pass)) await sync.takeIn(aside);

  const title = h('h1', {}, 'This device is connected');
  fill(view, title,
    p(isEmpty(store.doc) ? 'There is nothing in your progress yet.' : `Your progress is here: ${contents(store.doc)}.`),
    p('From now on, all your connected devices show the same.'),
    setAside && p('What was on this device before is set aside. Its owner can go on with it in Settings.'),
    actions(h('a', { class: 'btn primary', href: '/' }, 'Go to Practice')));
  goTo(title);
  return true;
}

function askWhose(code, from) {
  const mine = store.doc;
  const title = h('h2', {}, 'This device already has some progress. Is it yours?');
  form.hidden = true;
  fill(question, h('div', { class: 'panel' }, title,
    p(`It has ${contents(store.doc)}${store.name && `, and the name ${store.name}`}.`),
    p('If it is yours, it is added to your other progress. If not, it is set aside on this device for its owner.'),
    actions(
      press('btn', 'Yes, add it to mine', () => join(code, from, { mine })),
      press('btn', 'No, it is someone else’s', () => joinAsAnother(code, from)),
      h('button', { type: 'button', class: 'btn', onclick: () => fail('') }, 'Cancel'))));
  goTo(title);
}

// Set aside what is here, and connect. If that fails, everything is put back.
async function joinAsAnother(code, from) {
  // Stay on this page when the device changes hands: nothing on it is the last
  // student's by then.
  afterSwitchGoTo('#');
  const aside = await sync.switchTo();
  if (aside.error) fail(why(aside));
  else if (!await join(code, from, { setAside: true })) await sync.switchTo(store.asides()[0]);
  setTimeout(() => afterSwitchGoTo(null), 0); // once app.js has gone where it was told to
}

// ---------- the page ----------

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  problem.textContent = '';
  const { code, kind } = codeIn(field.value);
  if (!code) fail('Enter the code first.', { inField: true });
  else if (!kind) fail(`A code has 8 characters, and a recovery key has 20. This one has ${code.length}.`, { inField: true });
  else await waitFor($('button', form), () => connect(code, kind));
});
field.addEventListener('input', () => {
  problem.textContent = '';
  field.setAttribute('aria-invalid', 'false');
});

if (canUsePasskey()) {
  fill($('#passkey'),
    p('Did you save your recovery key with Face ID, fingerprint or screen lock?'),
    actions(press('btn', 'Use a passkey', async () => {
      problem.textContent = '';
      const { key, error } = await readPasskey();
      if (error) fail(NO_PASSKEY[error]);
      else await connect(key, 'passkey');
    })));
}
$('#only').hidden = !store.localOnly;
$('#aside').hidden = store.asides().length === 0;
$('button', form).disabled = false;
keepOpenWhile(() => !document.hidden || field.value !== '');
started();
