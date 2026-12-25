// What every page shares: the student's progress and its copy on the server, the
// parts of the header that show how those are doing, and keeping an open page
// up to date.

import weeks from './bank/index.js';
import { embeddedHere, installed } from './browser.js';
import { dueIds, isEmpty } from './doc.js';
import { $, $$, fill, h } from './dom.js';
import { createStore, DOC_KEY } from './store.js';
import { createSync } from './sync.js';
import { isOpen } from './term.js';
import { moment } from './words.js';

// ---------- the student's progress ----------

// With cookies blocked, even looking at window.localStorage throws, so it is
// looked at inside each call and never before.
const storage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: (key) => window.localStorage.removeItem(key),
  key: (i) => window.localStorage.key(i),
  get length() { return window.localStorage.length; },
};

export const store = createStore({ storage });
export const sync = createSync({ store });

// Resolves once it is known what this student has done. With nothing on this
// device that takes the server's answer: the browser may have cleared it. With
// something, wait only a moment for what other devices have added.
export const ready = sync.start({ patience: isEmpty(store.doc) ? 6_000 : 1_200 });

export const openWeeks = () => weeks.filter((w) => isOpen(w.week, store.now()));
export const openIds = () => openWeeks().flatMap((w) => w.ids);
export const dueNow = () => dueIds(store.doc, store.now(), openIds());

document.addEventListener('visibilitychange', () => {
  if (document.hidden) sync.flush();
  else sync.wake();
});
addEventListener('pagehide', () => sync.flush());
addEventListener('pageshow', (event) => { if (event.persisted) sync.wake(); });
addEventListener('online', () => sync.wake());
addEventListener('storage', (event) => { if (event.key === DOC_KEY || event.key === null) store.refresh(); });

// This device now belongs to someone else, perhaps by a choice made in another
// tab. Nothing of the last student may stay on screen.
let goingTo = null;
export function afterSwitchGoTo(url) { goingTo = url; }
store.subscribe(({ switched }) => {
  if (switched) setTimeout(() => (goingTo ? location.assign(goingTo) : location.reload()), 0);
});

// ---------- header ----------

const LAMP = {
  saving: ['Saving…', 'busy'],
  saved: ['Saved', 'on'],
  offline: ['Offline', 'off'],
  unreachable: ['Not saved online yet', 'off'],
  device: ['On this device only', 'on'],
  over: ['On this device only', 'on'],
  disconnected: ['Not connected', 'warn'],
  erased: ['Not connected', 'warn'],
  outdated: ['Out of date', 'warn'],
};

// How saving is going, in a word or two, wherever that is shown.
function drawLamps(nodes) {
  const { status } = sync.state;
  const [text, light] = LAMP[status] ?? ['', 'on'];
  document.documentElement.dataset.lamp = !store.kept && status !== 'saved' ? 'warn' : light;
  for (const node of nodes) {
    node.hidden = text === '';
    if (node.textContent !== text) node.textContent = text;
  }
}

export function lampText() {
  const node = h('span', { class: 'lamp', 'data-lamp-text': true });
  drawLamps([node]);
  return node;
}

// The same as a sentence, for the end of a week: is it safe to close this?
function savedText() {
  const { status } = sync.state;
  if (status === 'saved') return `Saved online, ${moment(store.syncedAt)}.`;
  if (status === 'saving' || status === 'checking') return 'Saving…';
  if (status === 'device') return store.kept ? 'Saved on this device.' : 'Not saved: this browser does not store anything.';
  return store.kept ? 'Saved on this device only, not online yet.' : 'Not saved yet.';
}

export function savedLine() {
  return h('p', { class: 'saved-line', 'data-saved-line': true }, savedText());
}

function drawHeader() {
  drawLamps($$('[data-lamp-text]'));
  for (const node of $$('[data-saved-line]')) if (node.textContent !== savedText()) node.textContent = savedText();
  const due = dueNow().length;
  const badge = $('#due-count');
  if (!badge) return;
  badge.hidden = due === 0;
  fill(badge, due > 0 && [String(due), h('span', { class: 'sr-only' }, ' due today')]);
}

// ---------- notices ----------

// One line under the header per thing the student should know, by name, so that
// it can be changed or taken away again.
export function notice(name, ...content) {
  const box = $('#notices');
  const old = box?.querySelector(`[data-notice="${name}"]`);
  if (!content.flat().some(Boolean)) { old?.remove(); return; }
  const line = h('p', { class: 'notice', 'data-notice': name }, content);
  if (old?.textContent === line.textContent) return;
  if (old) old.replaceWith(line);
  else box?.append(line);
}

const link = (href, text) => h('a', { href }, text);

function drawNotices() {
  const { status } = sync.state;
  const work = !isEmpty(store.doc);
  const waiting = work && store.dirty && store.kept;
  notice('saving', {
    offline: waiting && 'You are offline. Your answers are kept on this device and will be saved online when you reconnect.',
    unreachable: waiting && 'Saving online is not working right now. Your answers are kept on this device, and the site keeps trying.',
    outdated: ['This page is out of date. ', h('button', { type: 'button', class: 'link', onclick: () => location.reload() }, 'Reload it to continue')],
    disconnected: ['Another of your devices disconnected this one. Your work here is not being saved online. ', link('/settings/#saving', 'Choose what to do')],
    erased: ['Your progress was deleted online, from another device. What is on this one is still here. ', link('/settings/#saving', 'Choose what to do')],
    over: work && 'The semester is over, and the progress saved online has been deleted, as announced. What is on this device is still here.',
  }[status]);
  notice('storage', !store.kept && storageNotice(status, work));
}

function storageNotice(status, work) {
  const key = link('/settings/#key', 'recovery key');
  if (status === 'device') return 'This browser does not let this site store anything, so your work is lost when you close this page. Use another browser.';
  if (status === 'saved') return ['This browser does not keep your work when you close it, but it is saved online. To get back to it you need your ', key, '.'];
  if (work) return 'This browser cannot store your work. Stay on this page until you see “Saved” at the top.';
  return ['This browser does not let this site store anything. Your work will be saved online, and to get back to it you will need your ', key, '.'];
}

if (embeddedHere()) {
  notice('embedded', 'This page is open inside another app. To keep all your work in one place, open it in Safari or Chrome. Look for “Open in browser” in the menu.');
}

store.subscribe(() => { drawHeader(); drawNotices(); });
sync.subscribe(() => { drawHeader(); drawNotices(); });

// ---------- newer versions ----------

const BUILD = /\/assets\/([^/]+)\//.exec(import.meta.url)?.[1];
let newer = false;
let checkedAt = Date.now();
let busy = () => false;

// A page where reloading would interrupt someone says when that is.
export function keepOpenWhile(fn) { busy = fn; }

function reloadIfNewer() {
  if (newer && !busy()) location.reload();
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (!event.data?.build || event.data.build === BUILD) return;
    newer = true;
    reloadIfNewer();
  });
  addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      // An app on the home screen can stay open for days.
      document.addEventListener('visibilitychange', () => {
        reloadIfNewer();
        if (document.hidden || Date.now() - checkedAt < 30 * 60_000) return;
        checkedAt = Date.now();
        registration.update().catch(() => {});
      });
    } catch { /* the site works without it, only not offline */ }
  });
}

// Ask the browser to spare this site's storage when space runs out. Only in the
// installed app: elsewhere some browsers put the question to the student.
if (installed()) navigator.storage?.persist?.().catch(() => {});

// The page is drawn. Until this is called, boot.js waits to say that it isn't.
export function started() {
  document.documentElement.dataset.ready = '';
}
