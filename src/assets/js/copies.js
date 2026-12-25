// "A copy of your progress" in Settings: downloading one, restoring one, and the
// earlier copies online. Before anything is added, the student sees what that brings.

import { store, sync } from './app.js';
import { installed, isIos } from './browser.js';
import { why } from './codes.js';
import { brings, contents, copyFileName, makeCopy, readCopy } from './copy-file.js';
import { adopt } from './doc.js';
import { copyText, fill, goTo, h, share } from './dom.js';
import { actions, button, press, told, tries } from './panel.js';
import { longDate } from './term.js';
import { moment } from './words.js';

// ---------- taking one along ----------

const copy = () => makeCopy({ doc: store.doc, name: store.name, now: store.now() });

// → what to tell the student
export async function downloadCopy() {
  const file = new File([copy()], copyFileName(store.now()), { type: 'application/json' });
  // An app on an iPhone's home screen has no downloads, but it can share.
  const how = installed() && isIos() ? await share({ files: [file] }) : null;
  if (how) return how === 'shared' ? 'Shared. Check that it has arrived.' : '';
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return `Look in your downloads for “${file.name}”.`;
}

export function taking() {
  const { node, tell } = told();
  async function asText() {
    tell(await copyText(copy()) ? 'Copied. Now paste it where you want to keep it, such as an email to yourself.' : 'Copying did not work. Download a copy instead.');
  }
  return [actions(press('btn', 'Download a copy', async () => tell(await downloadCopy())), press('btn', 'Copy as text', asText)), node];
}

// ---------- adding one ----------

// A place for the question whether to add a copy: offer(found, from, back) asks it, or
// says that it has nothing new. `from` says where the copy is from, and `back` gets the
// focus afterwards.
function offers() {
  const { node: result, tell } = told();
  const place = h('div', { class: 'asks' });

  function offer(found, from, back) {
    fill(place);
    const what = brings(store.doc, found.doc, store.now());
    tell(what ? '' : `${from} Everything in it is already here.`);
    if (!what) return;
    const close = (words) => {
      fill(place);
      tell(words);
      back.focus({ preventScroll: true });
    };
    const title = h('h3', {}, found.kind === 'record' ? 'Add these weeks to your progress?' : 'Add this copy to your progress?');
    const panel = h('div', { class: 'panel' }, title, h('p', {}, from), h('p', {}, `It adds ${what}. Nothing you have now is removed.`), actions(
      button('btn', 'Add to my progress', () => {
        store.update((doc, now) => adopt(doc, found.doc, now));
        if (!store.name && found.name) store.setName(found.name);
        close(`Added. You have ${contents(store.doc)} now.`);
      }),
      button('btn', 'Cancel', () => close(''))));
    fill(place, panel);
    goTo(title, { scroll: false });
    panel.scrollIntoView({ block: 'nearest' });
  }
  return { node: h('div', {}, place, result), offer, tell };
}

export function restoring() {
  const { node, offer, tell } = offers();
  const problem = h('p', { class: 'problem', role: 'alert' });
  const text = h('textarea', { id: 'restore-text', rows: 4, spellcheck: 'false', autocomplete: 'off' });
  const file = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', hidden: true });
  const open = button('btn', 'Restore from a file', () => file.click());
  const paste = button('btn', 'Restore', () => {
    if (text.value.trim()) read(text.value, paste);
    else problem.textContent = 'Paste the text into the box first.';
  });

  function read(content, back) {
    tell('');
    const found = readCopy(content, store.name);
    problem.textContent = found.problem ?? '';
    if (found.problem) return;
    const name = found.name ? `the name ${found.name}` : 'no name';
    offer(found, found.kind === 'record' ? `This completion record has ${name}.` : `This copy has ${name}${found.saved ? `, and is from ${moment(found.saved)}` : ''}.`, back);
  }
  file.addEventListener('change', async () => {
    const [chosen] = file.files;
    if (chosen) read(await chosen.text().catch(() => ''), open);
    file.value = ''; // so that the same file can be chosen again
  });
  text.addEventListener('input', () => { problem.textContent = ''; });

  return h('details', { class: 'more' }, h('summary', {}, 'Restore a copy'),
    actions(open), file,
    h('label', { for: text.id }, 'Or paste a copy or a completion record'), h('p', {}, text), actions(paste),
    problem, node);
}

// ---------- earlier copies online ----------

// Each is known by its day, and has what there was before that day's first change.
export function earlierCopies() {
  const list = h('div');

  function row(name) {
    const { node, offer, tell } = offers();
    const look = tries('btn', 'See what is in it', async () => {
      tell('');
      const answer = await sync.copy(name);
      if (answer.error) return why(answer);
      offer({ kind: 'copy', doc: answer.doc, name: '' }, `It has ${contents(answer.doc)}.`, look.querySelector('button'));
      return null;
    });
    return h('li', {}, h('p', {}, h('strong', {}, longDate(name))), look, node);
  }
  async function load() {
    const { error, copies, ...rest } = await sync.copies();
    if (error) {
      const again = tries('btn', 'Try again', load);
      fill(list, h('p', { class: 'problem', role: 'alert' }, why({ error, ...rest })), again);
    } else {
      fill(list, copies.length ? h('ul', { class: 'rows' }, copies.map(row)) : h('p', {}, 'There are none yet.'));
    }
  }
  const details = h('details', { class: 'more' }, h('summary', {}, 'Earlier copies'),
    h('p', {}, 'For each day you practiced, the site keeps your progress as it was at the start of that day, for 30 days. With such a copy you can bring back notes and stars that you have removed since.'), list);
  details.addEventListener('toggle', () => { if (details.open) load(); });
  return details;
}
