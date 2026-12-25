// Asks for the name that is printed on the completion record. Used by the
// Progress page and by Settings.

import { nameProblem } from './completion.js';
import { h, say } from './dom.js';
import { TERM } from './term.js';

const PROBLEMS = {
  empty: 'Enter your name.',
  letters: 'Enter only your name, in letters.',
  long: 'Enter a shorter name, 60 characters at most.',
};

let made = 0; // a page can have more than one, each with its own ids

// nameForm({ store, onSaved }) → a form that looks after itself: put it on the
// page once, and don't draw it again while it's there. onSaved() is called after
// every successful save, also when the name is still the same.
export function nameForm({ store, onSaved = () => {} }) {
  made += 1;
  const id = `name-${made}`;
  let known = store.name;

  const field = h('input', {
    type: 'text', id, name: 'name', autocomplete: 'name', autocapitalize: 'words', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
    'aria-describedby': `${id}-hint ${id}-problem`,
  });
  field.value = known;
  const problem = h('p', { class: 'problem', id: `${id}-problem`, role: 'alert' });
  const result = h('p', { class: 'small', hidden: true });
  // The problem goes above the field: a phone's keyboard can cover what is below it.
  const form = h('form', { novalidate: true },
    h('label', { for: id }, 'Your name'),
    h('p', { class: 'small', id: `${id}-hint` }, `Use your name as it appears in ${TERM.lms}. It is printed on your completion record and stays on this device.`),
    problem,
    h('p', {}, field),
    h('p', { class: 'actions' }, h('button', { type: 'submit', class: 'btn' }, 'Save name')),
    result);

  function tell(reason, text = '') {
    problem.textContent = reason ? PROBLEMS[reason] : '';
    field.setAttribute('aria-invalid', String(reason !== null));
    result.textContent = text;
    result.hidden = text === '';
  }

  field.addEventListener('input', () => tell(null));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const reason = nameProblem(field.value);
    if (reason) {
      tell(reason);
      field.focus();
      return;
    }
    const before = store.name;
    store.setName(field.value);
    known = store.name;
    field.value = known;
    const text = !store.kept ? 'Your name is kept until you close this page.' : known === before ? 'No change.' : 'Name saved.';
    tell(null, text);
    say(text);
    onSaved();
  });

  // Changed in another tab: show that, unless someone is typing here.
  const stop = store.subscribe(() => {
    if (!form.isConnected) stop();
    else if (field.value === known) field.value = known = store.name;
  });
  return form;
}
