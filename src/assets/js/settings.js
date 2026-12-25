// The Settings page: what a student can do about their own data. The page itself says
// what each section is for; this adds how things stand, and what can be done.

import { afterSwitchGoTo, keepOpenWhile, notice, outbox, ready, started, store, sync } from './app.js';
import { connectLink, why } from './codes.js';
import { downloadCopy, earlierCopies, restoring, taking } from './copies.js';
import { contents } from './copy-file.js';
import { clearedIds, clearReview, isEmpty, queuedIds, unclearReview } from './doc.js';
import { $, fill, goTo, h, say } from './dom.js';
import { openKey } from './key-card.js';
import { nameForm } from './name-form.js';
import { actions, asks, button, part, press, shown, told, tries } from './panel.js';
import { qrCode } from './qr.js';
import { SERVER_COPY } from './term.js';
import { count, list, moment } from './words.js';

const box = (name) => $(`[data-part="${name}"]`);
const p = (...text) => h('p', {}, text);
const link = (href, text) => h('a', { href }, text);

// ---------- how things stand ----------

const has = () => !isEmpty(store.doc);
// Is this device's work saved online, or will it be, with nothing for the student to decide?
const online = () => ['checking', 'none', 'saving', 'saved', 'offline', 'unreachable'].includes(sync.state.status);
// Is there something online that belongs to this device?
const recorded = () => online() && store.pass !== null;
const others = () => Math.max(0, (store.record?.devices ?? 1) - 1);

// What ends with this device empty or in other hands also ends this page: the next one
// opens without anything of this student's.
const leaving = (url, act) => async () => {
  afterSwitchGoTo(url);
  const answer = await act();
  if (!answer.error) return null;
  afterSwitchGoTo(null);
  return why(answer);
};
const orWhy = async (answer) => { const got = await answer; return got.error ? why(got) : null; };
// Nothing of the student's stays on the device then. So what they wrote to the instructor,
// and still waits to be sent, goes first.
const afterMessages = (act) => async () => { await outbox.sendAll(); return act(); };

// ---------- saving ----------

function notOnline(reason) {
  if (!has()) return [reason];
  const last = store.syncedAt > 0 && `Last saved online: ${moment(store.syncedAt)}.`;
  if (!store.dirty) return ['Everything on this device is saved online.', reason, last];
  return ['Your latest answers are not saved online yet.', reason, store.kept ? 'They are kept on this device.' : 'Keep this page open until they are.', last];
}

// The state in a few words, and what it means.
const SAVING = {
  checking: () => ['Looking for your saved progress…'],
  none: () => ['There is nothing to save yet.', 'Your progress is saved from your first answer on.'],
  saving: () => ['Saving…'],
  saved: () => [`Saved online, ${moment(store.syncedAt)}.`,
    store.kept ? 'Everything on this device is also online.' : 'This browser does not keep your work when you close it. To get back to it you need your recovery key.'],
  offline: () => notOnline('You are offline.'),
  unreachable: () => notOnline('The site is not answering right now.'),
  device: () => (store.kept
    ? ['Your progress is on this device only.', 'If you lose the device or clear the browser, it is gone. To be safe, download a copy now and then.']
    : ['Nothing is saved.', 'This browser does not let the site store anything. Use another browser.']),
  over: () => ['Your progress is on this device only.', 'The semester is over, and the progress saved online has been deleted, as announced.'],
  disconnected: () => ['Your work here is not saved online any more.', 'This device was disconnected, perhaps by another one of yours. What is on it is still here.'],
  erased: () => ['Your progress was deleted online, from another device.', 'What is on this device is still here.'],
  outdated: () => ['This page is out of date.'],
};

const choice = (text, control) => h('li', {}, p(text), control);

let trying = false; // until it's known how that went, the button stays where it is
const again = () => tries('btn', 'Try again now', async () => {
  trying = true;
  // Offline it fails at once, which would look as if nothing had happened.
  await Promise.all([sync.run(), new Promise((r) => { setTimeout(r, 600); })]);
  trying = false;
  drawSaving();
  if (['offline', 'unreachable'].includes(sync.state.status)) return 'That did not work. Try again in a moment.';
  say(SAVING[sync.state.status]()[0]);
  return null;
});

const CHOICES = {
  offline: again,
  unreachable: again,
  device: () => SERVER_COPY && store.localOnly && press('btn', 'Save my progress online again', () => sync.setLocalOnly(false)),
  disconnected: () => h('ul', { class: 'rows' },
    choice('You can connect it again, with a code from your other device or your recovery key. What is here is added to your progress.',
      actions(h('a', { class: 'btn', href: '/connect/' }, 'Connect again'))),
    choice('You can go on without your other devices. What is here is then saved online on its own, with a new recovery key.',
      actions(press('btn', 'Continue separately', sync.startOver))),
    h('li', {}, asks({
      about: 'You can remove it from this device.',
      open: 'Remove it',
      kind: 'btn danger',
      title: 'Remove your progress from this device?',
      text: () => p(store.dirty ? 'Some of what is here was never saved online. It will be gone.' : 'Everything here was saved online before. It stays on your other devices.'),
      yes: 'Remove it',
      act: leaving('/settings/?done=removed', afterMessages(sync.forget)),
    }))),
  erased: () => h('ul', { class: 'rows' },
    choice('You can keep it and save it online again. It gets a new recovery key.', actions(press('btn', 'Keep it', sync.startOver))),
    h('li', {}, erasing({ about: 'Or you can delete it here too.', open: 'Delete it here too' }))),
  outdated: () => actions(button('btn', 'Reload', () => location.reload())),
};

function drawSaving() {
  if (trying) return;
  const { status } = sync.state;
  const [state, ...more] = SAVING[status]().filter(Boolean);
  part(box('saving'), [status, state, more], () => [p(h('strong', {}, state), ' ', more.join(' ')), CHOICES[status]?.()]);
  if (!SERVER_COPY) return;
  box('who').hidden = !online();
  part(box('only'), [online() && store.kept], () => online() && store.kept && asks({
    open: 'Keep my progress on this device only',
    kind: 'link',
    title: 'Keep your progress on this device only?',
    text: () => [
      p('Your online copy is deleted, with your recovery key and all earlier copies. After that, your answers are not sent anywhere.'),
      p('If you lose this device or clear the browser, your progress is gone, and nobody can bring it back.'),
      others() > 0 && p('Your other devices keep what is on them now, and ask you what to do with it.'),
    ],
    yes: 'Keep it on this device only',
    act: () => orWhy(sync.setLocalOnly(true)),
    done: 'Your progress is on this device only now.',
  }));
}

// ---------- the recovery key ----------

let onScreen = null; // the name of the key that was shown last

function drawKey() {
  if (!SERVER_COPY) return;
  $('#key').hidden = !online();
  const kept = store.keyKept;
  part(box('key-state'), [recorded(), kept], () => (recorded()
    ? !kept && p('You have not saved your key yet.')
    : p('You get your key after your first answer.')));
  // (A key that another one has replaced since does not stay on the screen.)
  part(box('key'), [recorded(), onScreen && onScreen === store.record?.key], () => recorded() && theKey.closed());
  const made = recorded() && Boolean(store.record?.key);
  part(box('new-key'), [made], () => made && newKey());
}

const theKey = {
  closed: () => tries('btn', 'Show my recovery key', async () => {
    const key = await openKey();
    if (key.problem) return key.problem;
    theKey.open('Your recovery key', key);
    return null;
  }),
  open(title, { name, node }) {
    onScreen = name;
    drawKey(); // a new key has not been saved anywhere
    const heading = h('h3', {}, title);
    fill(box('key'), h('div', { class: 'panel' }, heading, node, actions(button('btn', 'Hide', () => {
      fill(box('key'), theKey.closed());
      $('button', box('key')).focus({ preventScroll: true });
    }))));
    goTo(heading, { scroll: false });
  },
};

function newKey() {
  let key = null;
  return asks({
    about: 'Has someone else seen your key?',
    open: 'Get a new key',
    title: 'Get a new recovery key?',
    text: () => p('The old key stops working everywhere: on paper, in messages, and where you saved it with Face ID, fingerprint or screen lock. Save the new one instead.'),
    yes: 'Get a new key',
    act: async () => {
      key = await openKey({ replace: true });
      return key.problem;
    },
    done: () => theKey.open('Your new recovery key', key),
  });
}

// ---------- other devices ----------

function drawDevices() {
  if (!SERVER_COPY) return;
  $('#devices').hidden = !online();
  part(box('count'), [recorded(), others()], () => recorded() && [
    p(others() ? `This device and ${count(others(), 'other')} are connected.` : 'No other device is connected.'),
    others() > 0 && h('p', { class: 'small' }, 'Each browser counts as a device. One that you have not used for 45 days is left out.'),
  ]);
  part(box('code'), [has()], () => [
    has() && pairing(),
    p(has() ? 'Do you have a code from another device? ' : 'Have you already started on another device? ', link('/connect/', 'Connect this device')),
  ]);
  part(box('others'), [others() > 0], () => others() > 0 && asks({
    open: 'Disconnect all other devices',
    title: 'Disconnect all other devices?',
    text: () => p('What is on them stays there, but it is not saved online any more, and they do not show what you do here. If someone else may have your recovery key, get a new key too.'),
    yes: 'Disconnect them',
    act: () => orWhy(sync.leaveOthers()),
    done: 'Your other devices are disconnected.',
  }));
}

const LOOK_MS = 5_000;

// A code for another device, on the screen until that one is there.
function pairing() {
  const node = h('div');
  const closed = () => tries('btn', 'Show code', async () => {
    const answer = await sync.pair();
    if (answer.error) return why(answer);
    open(answer);
    return null;
  });

  function open({ code, until }) {
    const heading = h('h3', {}, 'Enter this code on your other device');
    const how = h('div', {},
      shown(code).node,
      p('It works once, for 15 minutes.'),
      h('ol', {},
        h('li', {}, 'On your other device, open ', h('strong', {}, `${location.host}/connect/`)),
        h('li', {}, 'Enter the code there, and tap Connect.')),
      p('Or point the camera of your phone at this square:'),
      qrCode(connectLink(code, location.origin), 'A code for the camera of your phone. It opens the same page, with the code filled in.'));
    const state = h('p', { class: 'told', role: 'status' }, 'Waiting for your other device…');
    const panel = h('div', { class: 'panel' }, heading, how, state, actions(button('btn', 'Close', () => {
      fill(node, closed());
      $('button', node).focus({ preventScroll: true });
    })));
    fill(node, panel);
    goTo(heading, { scroll: false });
    panel.scrollIntoView({ block: 'nearest' });
    look({ how, state, until, before: others() });
  }

  // Ask now and then whether the other device has come.
  async function look({ how, state, until, before }) {
    while (how.isConnected) {
      await new Promise((r) => { setTimeout(r, LOOK_MS); });
      if (!document.hidden) await sync.run();
      const words = others() > before ? 'Your other device is connected. Both show the same progress now.'
        : store.now() > until && 'This code has expired. Close it, and get a new one.';
      if (!words) continue;
      how.remove();
      state.textContent = words;
    }
  }
  fill(node, closed());
  return node;
}

// ---------- a shared device ----------

const continueAs = (name) => (name ? `Continue as ${name}` : 'Continue');

function drawShared() {
  const mine = has() && store.kept;
  part(box('turn'), [mine, store.name], () => mine && asks({
    open: 'Someone else’s turn',
    title: 'Set your progress aside?',
    text: () => [
      p(`It stays on this device, and PAL 9000 starts empty for the next person. When you come back, open Settings and tap “${continueAs(store.name)}”.`),
      p('It is not locked. Anyone who uses this browser can open it.'),
      !store.name && p('You have not entered your name yet. If you enter it below first, you will find your progress more easily.'),
    ],
    yes: 'Set it aside',
    act: leaving('/', () => sync.switchTo()),
  }));
  const asides = store.asides();
  if (location.hash === '#shared' && !document.hidden) store.sawAsides();
  part(box('asides'), [asides.map((a) => a.id), has()], () => asides.length > 0 && [
    h('h3', {}, 'Set aside on this device'),
    h('ul', { class: 'rows' }, asides.map(asideRow)),
  ]);
}

function asideRow(aside) {
  const whose = aside.name ? `the progress of ${aside.name}` : 'this progress';
  return h('li', {},
    p(h('strong', {}, aside.name || 'No name'), h('br'), `${contents(aside.doc)}, set aside ${moment(aside.at)}`),
    h('div', { class: 'ways' },
      tries('btn', continueAs(aside.name), leaving('/', () => sync.switchTo(aside))),
      has() && asks({
        open: 'Add it to my progress',
        title: `Add ${whose} to yours?`,
        text: () => p('Do this only if both are yours. Afterwards they cannot be separated.'),
        yes: 'Add it to my progress',
        act: () => orWhy(sync.takeIn(aside)),
        done: 'Added to your progress.',
      }),
      asks({
        open: 'Remove',
        kind: 'btn danger',
        title: `Remove ${whose} from this device?`,
        text: () => p(!aside.pass ? 'It is on this device only, so it will be gone.'
          : aside.onlyHere ? 'It stays online, but perhaps nobody can open it again: its owner had not saved a recovery key, and had no other device connected.'
            : 'It stays online. To open it again, its owner needs a recovery key or a code from another device.',
        ' If it is not yours, leave it here.'),
        yes: 'Remove',
        act: async () => {
          const answer = await sync.dropAside(aside);
          if (answer.error === 'disconnected') return 'Some of it was never saved online, and this device is not connected to it any more. Its owner has to open it here first.';
          if (answer.error) return why(answer);
          drawShared();
          return null;
        },
        done: 'Removed.',
      })));
}

// ---------- appearance ----------

const THEME = 'pal9000.theme'; // read by boot.js
const THEMES = [['', 'Same as my device'], ['light', 'Light'], ['dark', 'Dark']];

function appearance() {
  const { node, tell } = told();
  let now = '';
  try { now = localStorage.getItem(THEME) ?? ''; } catch { /* like the device, then */ }
  const fields = h('fieldset', {}, h('legend', { class: 'sr-only' }, 'Appearance'), THEMES.map(([value, text]) => h('label', { class: 'pick' },
    h('input', { type: 'radio', name: 'theme', value, checked: value === now }), text)));
  fields.addEventListener('change', ({ target: { value } }) => {
    try {
      if (value) localStorage.setItem(THEME, value);
      else localStorage.removeItem(THEME);
      dispatchEvent(new StorageEvent('storage', { key: THEME })); // browsers tell only the other tabs
    } catch {
      tell('This browser cannot store your choice.');
    }
  });
  return [fields, node];
}

// ---------- deleting ----------

function drawDelete() {
  if (SERVER_COPY) {
    part(box('leave'), [recorded() && has()], () => recorded() && has() && asks({
      about: 'If this is not your own device, remove your progress when you finish. It stays online.',
      open: 'Remove my progress from this device',
      title: 'Remove your progress from this device?',
      text: () => [
        p('Your progress stays online. To open it here again, you need your recovery key or a code from another device.'),
        !store.keyKept && !others() && p(h('strong', {}, 'No other device is connected, so make sure that you have your recovery key. Without it, nobody can open your progress again, not even you.')),
      ],
      yes: 'Remove',
      more: () => !store.keyKept && h('a', { class: 'btn', href: '#key' }, 'Go to my recovery key'),
      act: leaving('/settings/?done=left', afterMessages(sync.leave)),
    }));
  }
  const waiting = queuedIds(store.doc).length > 0;
  const cleared = clearedIds(store.doc).length;
  part(box('clear'), [waiting, cleared], () => [
    waiting && asks({
      about: 'To start again with an empty review list, clear it. Your finished weeks, stars and notes stay.',
      open: 'Clear my review questions',
      title: 'Clear your review questions?',
      text: () => p(`${count(queuedIds(store.doc).length, 'question')} will not come back for review, unless you answer them again. You can bring them back here.`),
      yes: 'Clear',
      act: async () => { store.update(clearReview); },
      done: 'Review questions cleared.',
    }),
    cleared > 0 && [
      p(`You cleared ${count(cleared, 'review question')}.`),
      actions(button('btn', 'Bring them back', () => { store.update(unclearReview); say('Your review questions are back.'); })),
    ],
  ]);
  part(box('erase'), [reachesOnline(), cutOff()], () => erasing({
    about: reachesOnline() ? 'Delete everything, on this device and online.' : 'Delete everything on this device.',
    open: 'Delete all my data',
  }));
}

// Once disconnected, this device has no say in what is online.
const cutOff = () => sync.state.status === 'disconnected';
const reachesOnline = () => !['device', 'over', 'erased', 'disconnected'].includes(sync.state.status);

function erasing({ about, open }) {
  const { node: result, tell } = told();
  return asks({
    about,
    open,
    kind: 'btn danger',
    title: reachesOnline() ? 'Delete all your PAL 9000 data, on this device and online?' : 'Delete all your PAL 9000 data on this device?',
    text: () => [
      p('This includes your finished weeks and review questions, your name and your settings. It cannot be undone.'),
      cutOff() && p('Your online copy stays. To delete that too, do this on a device that is still connected.'),
      store.asides().length > 0 && p(`The progress that ${list(store.asides().map((a) => a.name || 'someone without a name'))} set aside on this device stays.`),
      result,
    ],
    yes: 'Delete everything',
    more: () => press('btn', 'Download a copy first', async () => tell(await downloadCopy())),
    act: cutOff()
      ? leaving('/settings/?done=removed', sync.forget)
      : leaving('/settings/?done=deleted', sync.erase),
  });
}

// ---------- the page ----------

function draw() {
  drawSaving();
  drawKey();
  drawDevices();
  drawShared();
  part(box('copy'), [has()], () => has() && taking());
  if (SERVER_COPY) part(box('earlier'), [recorded()], () => recorded() && earlierCopies());
  drawDelete();
}

// What was done on this page a moment ago, before it was opened again without it.
const DONE = new Map([
  ['deleted', 'Your data has been deleted.'],
  ['left', 'Your progress has been removed from this device. It is still online.'],
  ['removed', 'Your progress has been removed from this device.'],
]);
const done = DONE.get(new URLSearchParams(location.search).get('done'));
if (done && !has()) notice('done', done);
if (location.search) history.replaceState(null, '', location.pathname + location.hash);

fill(box('name'), nameForm({ store }));
fill(box('appearance'), appearance());
fill(box('restore'), restoring());
// (Also by a link in a notice, with this page open already.)
function drawAndGo() {
  draw();
  const section = location.hash && document.getElementById(location.hash.slice(1))?.closest('section');
  if (section) goTo($('h2', section));
}
if (!has()) await ready;
drawAndGo();
store.subscribe(draw);
sync.subscribe(draw);
addEventListener('hashchange', drawAndGo);
keepOpenWhile(() => !document.hidden || Boolean($('main .panel') || $('#restore-text').value) || $('#name').contains(document.activeElement));
started();
