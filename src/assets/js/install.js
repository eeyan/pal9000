// How to put the site on a phone's home screen: at the end of Practice, for someone who
// has practiced on this phone, until they have done it or closed the hint.

import { store, sync } from './app.js';
import { embeddedHere, installed, isIos } from './browser.js';
import { isEmpty } from './doc.js';
import { fill, goTo, h } from './dom.js';
import { actions, button } from './panel.js';

const CLOSED = 'pal9000.install';
const android = /Android/.test(navigator.userAgent);
const p = (...text) => h('p', {}, text);

// Android browsers can put the question themselves. They announce that when they are
// ready to, which can be before or after the page is drawn.
let question = null;
let draw = () => {};
if (android) {
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // not now, but from the button
    question = event;
    draw();
  });
}

function closed() {
  try { return localStorage.getItem(CLOSED) !== null; } catch { return true; }
}

// An app on an iPhone has storage of its own. Without a copy online it would start
// empty, and stay apart from what is here.
const useful = () => android || (isIos() && sync.state.status !== 'device');

export function installHint(box) {
  if (installed() || embeddedHere() || closed() || isEmpty(store.doc) || !store.kept || !useful()) return;

  function close() {
    try { localStorage.setItem(CLOSED, 'closed'); } catch { /* it is asked again */ }
    const line = p('You can always read how to do this under ', h('a', { href: '/help/#home-screen' }, 'Help'), '.');
    fill(box, line);
    goTo(line, { scroll: false });
  }
  async function ask() {
    await question.prompt();
    const { outcome } = await question.userChoice;
    question = null; // it can be used once
    if (outcome === 'accepted') box.hidden = true;
    else close();
  }

  draw = () => {
    if (closed()) return;
    fill(box, h('div', { class: 'panel' },
      h('h2', {}, 'Keep PAL in your pocket'),
      p('Add PAL 9000 to your home screen. It opens like an app and works without a connection.'),
      !question && p(android ? 'Open the browser menu, then tap Add to Home screen.' : 'Tap Share, then Add to Home Screen. If you do not see Share, tap ••• first.'),
      !android && h('p', { class: 'small' }, 'If the app does not show your progress, open Settings here, tap “Show code”, and enter that code in the app.'),
      actions(question && button('btn', 'Add to home screen', ask), button('btn', 'Close', close))));
    box.hidden = false;
  };
  draw();
}
