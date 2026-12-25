// What Settings, Connect, Progress and the card with the recovery key are made of:
// buttons that wait for an answer, a question before anything that matters, codes, and
// parts of the page that are drawn again only when they have something new to show.

import { grouped, spelled } from './codes.js';
import { $, $$, fill, goTo, h, say } from './dom.js';

const SLOW_MS = 1_000;

export const button = (kind, text, onclick) => h('button', { type: 'button', class: kind, onclick }, text);
export const actions = (...buttons) => h('p', { class: 'actions' }, buttons);

// Until something is done, more taps on its button do nothing.
export async function waitFor(pressed, act) {
  const text = pressed.textContent;
  const held = document.activeElement === pressed;
  pressed.disabled = true;
  const slow = setTimeout(() => { pressed.textContent = 'One moment…'; }, SLOW_MS);
  try {
    await act();
  } finally {
    clearTimeout(slow);
    pressed.textContent = text;
    pressed.disabled = false;
    if (held && pressed.isConnected && document.activeElement === document.body) pressed.focus({ preventScroll: true });
  }
}
export function press(kind, text, act) {
  const node = button(kind, text, () => waitFor(node, act));
  return node;
}

// The same with a line for what went wrong: act() → that, in words, or nothing.
export function tries(kind, text, act) {
  const problem = h('p', { class: 'problem', role: 'alert' });
  return h('div', {}, actions(press(kind, text, async () => {
    problem.textContent = '';
    problem.textContent = await act() ?? '';
  })), problem);
}

// A line that says how something went: tell(words) shows it and reads it out, and
// tell('') takes it away again.
export function told() {
  const node = h('p', { class: 'told', hidden: true });
  const tell = (words) => {
    node.textContent = words;
    node.hidden = words === '';
    if (words) say(words);
  };
  return { node, tell };
}

// A button that first says what is going to happen, in a panel that takes its place.
//   about    a sentence above the button, if it needs one
//   open     the button's text, and `kind` its look
//   title    the question, and text() → what will happen, as things stand now
//   yes      the text of the button that does it, and more() → another one next to it
//   act()    → what went wrong, in words, or nothing
//   done     what to say when it has worked, or a function that shows what came of it.
//            Without it the panel stays: another page is on its way
export function asks({ about, open, kind = 'btn', title, text, yes, more = () => null, act, done }) {
  const { node: result, tell } = told();
  const opener = button(kind, open, ask);
  const closed = [about && h('p', {}, about), actions(opener), result];
  const box = h('div', { class: 'asks' }, closed);

  function ask() {
    tell('');
    const heading = h('h3', {}, title);
    const problem = h('p', { class: 'problem', role: 'alert' });
    const panel = h('div', { class: 'panel' }, heading, text(), problem, actions(
      press(kind === 'link' ? 'btn' : kind, yes, async () => {
        problem.textContent = '';
        const wrong = await act();
        if (wrong) { problem.textContent = wrong; return; }
        if (done) close(typeof done === 'string' ? done : '');
        if (typeof done === 'function') done();
      }),
      more(),
      button('btn', 'Cancel', () => close())));
    fill(box, panel);
    goTo(heading, { scroll: false });
    panel.scrollIntoView({ block: 'nearest' });
  }
  function close(words = '') {
    fill(box, closed);
    tell(words);
    opener.focus({ preventScroll: true });
  }
  return box;
}

// A code in groups of four, which break onto a new line only between groups.
export function shown(code) {
  const visible = h('span', { 'aria-hidden': 'true', translate: 'no' }, grouped(code).split('-').map((group, i) => (i ? ['-', h('wbr'), group] : group)));
  return { node: h('p', { class: 'code' }, visible, h('span', { class: 'sr-only' }, spelled(code))), visible };
}

// Draw a part of the page again only when what it shows has changed, so that news from
// another tab or device never closes a panel, or takes away a selection or what is being
// typed. The focus stays on the same link or button, or goes to the heading above it.
const shows = new WeakMap();
export function part(box, what, build) {
  const now = JSON.stringify(what);
  if (shows.get(box) === now) return;
  shows.set(box, now);
  const held = box.contains(document.activeElement) ? document.activeElement.textContent : null;
  fill(box, build());
  if (held === null) return;
  const same = $$('a, button', box).find((x) => x.textContent === held);
  const section = box.closest('section');
  if (same) same.focus({ preventScroll: true });
  else goTo(section ? $('h2, h3', section) : $('h1'), { scroll: false });
}
