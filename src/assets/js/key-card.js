// The recovery key on the screen, and the ways to keep it: as a passkey, sent to
// oneself, copied, or on paper. At the end of a finished week it asks for that, until the
// key has been kept somewhere. Settings shows it whenever it's wanted.

import { store, sync } from './app.js';
import { embeddedHere } from './browser.js';
import { keyMessage, why } from './codes.js';
import { keepKey } from './doc.js';
import { copyText, fill, goTo, h, share } from './dom.js';
import { actions, press, shown, told } from './panel.js';
import { canSavePasskey, savePasskey } from './passkey.js';

// ---------- the key and the ways to keep it ----------

const SAVED = {
  saved: 'Saved. On a new device, open PAL 9000, go to “Connect this device” and tap “Use a passkey”.',
  here: 'Saved, but only on this device. In case you lose it, send the key to yourself as well.',
  canceled: 'Not saved. Try again, or choose another way.',
  failed: 'This did not work on this device. Choose another way.',
};

// An answer can get lost after the server has replaced the key.
const UNSURE = ['offline', 'unreachable', 'failed'];
const OLD_KEY = 'Until then, do not count on your old key. It may have stopped working.';

// → { name, node } or, if the key can't be had right now, { problem } in words. onKept() is
// called when the student has kept it.
export async function openKey({ replace = false, onKept = () => {} } = {}) {
  const [answer, passkeys] = await Promise.all([sync.recoveryKey({ replace }), canSavePasskey()]);
  if (answer.error) return { problem: why(answer) + (replace && UNSURE.includes(answer.error) ? ` ${OLD_KEY}` : '') };

  const { key, name } = answer;
  const message = { title: 'PAL 9000 recovery key', text: keyMessage(key, location.origin) };
  const code = shown(key);
  const { node: result, tell } = told();
  const kept = (words) => {
    store.update((d) => keepKey(d, name));
    tell(words);
    onKept();
  };

  async function passkey() {
    const how = await savePasskey(key);
    if (how === 'saved') kept(SAVED.saved);
    else tell(SAVED[how]);
  }
  async function send() {
    const how = await share(message);
    if (how === 'shared') kept('Shared. Check that it has arrived.');
    else tell(how === 'canceled' ? '' : 'Sharing did not work. Copy the key instead.');
  }
  async function copy() {
    if (await copyText(message.text)) {
      kept('Copied. Now paste it where you can find it without this device, such as an email to yourself.');
    } else {
      tell('Copying did not work. Select the key and copy it.');
      getSelection().selectAllChildren(code.visible);
    }
  }
  return {
    name,
    node: h('div', {}, code.node, actions(
      passkeys && press('btn', 'Save with Face ID, fingerprint or screen lock', passkey),
      navigator.canShare?.(message) && press('btn', 'Send it to myself', send),
      press('btn', 'Copy', copy),
      press('btn', 'I wrote it down', () => kept('Good. Keep the paper where you can find it without this device.'))), result),
  };
}

// ---------- at the end of a week ----------

// There is something online that a key could open, and the server can be asked for it.
const CAN_ASK = ['checking', 'saving', 'saved'];

// → a panel, or null if there is nothing to ask for
export function keyCard() {
  if (embeddedHere() || !CAN_ASK.includes(sync.state.status) || store.keyKept) return null;
  const title = h('h3', {}, 'Save your recovery key');
  const problem = h('p', { class: 'problem', role: 'alert' });
  const later = h('button', { type: 'button', class: 'btn', onclick: notNow }, 'Not now');
  const away = actions();
  const box = h('div', {}, problem, actions(press('btn', 'Show my recovery key', show), later));
  const card = h('section', { class: 'panel' }, title,
    h('p', {}, 'If you lose this device, this key brings back your progress. Keep it private: anyone who has it can open your progress.'), box);

  async function show() {
    problem.textContent = '';
    const { node, problem: wrong } = await openKey({ onKept: () => away.remove() });
    if (wrong) { problem.textContent = wrong; return; }
    away.append(later);
    fill(box, node, away);
    goTo(title, { scroll: false });
  }
  function notNow() {
    const line = h('p', {}, 'You will be asked again after your next finished week. You can always find the key in ', h('a', { href: '/settings/#key' }, 'Settings'), '.');
    fill(card, line);
    goTo(line, { scroll: false });
  }
  return card;
}
