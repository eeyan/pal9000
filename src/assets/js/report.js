// Messages to the instructor: the form for one, on the feedback page and under
// every explanation. There can be many on one page, so it uses no ids.

import { BUILD, outbox } from './app.js';
import { goTo, h } from './dom.js';
import { TERM } from './term.js';
import { ABOUT, needsText, TEXT_MAX } from './topics.js';
import { count } from './words.js';

const AFTER = {
  sent: 'Sent. Thank you.',
  kept: 'Saved on this device. It will be sent when you are connected.',
};

// `context` goes along with what the student writes: { page }, and for a question
// also { question, pick, mixed } (server/feedback.js). `done` gets a line to show
// in place of the form, once the message is sent or safe on this device.
export function messageForm(kind, context, { done, cancel = null }) {
  const onQuestion = kind === 'question';
  const text = h('textarea', { rows: 3 });
  const trap = h('input', { type: 'text', tabindex: '-1', autocomplete: 'off' }); // only a program fills this in
  const problem = h('p', { class: 'problem', role: 'alert' });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Send');
  const form = h('form', { class: 'feedback-form', novalidate: true },
    h('fieldset', {},
      h('legend', {}, onQuestion ? 'What is the problem?' : 'What is it about?'),
      Object.entries(ABOUT[kind]).map(([value, words]) => h('label', { class: 'topic' }, h('input', { type: 'radio', name: 'about', value }), words))),
    h('label', {},
      onQuestion ? 'Your message (optional)' : 'Your message',
      !onQuestion && h('span', { class: 'small' }, 'If something does not work, say what happened and which device and browser you use.'),
      text),
    h('label', { class: 'sr-only', 'aria-hidden': 'true' }, 'Leave this empty', trap),
    problem,
    h('p', { class: 'actions' }, button, cancel && h('button', { class: 'btn', type: 'button', onclick: cancel }, 'Cancel')));

  let sending = false;
  form.addEventListener('input', () => { problem.textContent = ''; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    const typed = text.value.trim();
    const about = new FormData(form).get('about');
    if (!typed && needsText(kind, about)) {
      problem.textContent = onQuestion && !about ? 'Choose what the problem is, or write it.' : 'Write a few words first.';
      return;
    }
    if (typed.length > TEXT_MAX) {
      problem.textContent = `Your message is ${count(typed.length - TEXT_MAX, 'character')} too long.`;
      return;
    }
    sending = true;
    button.textContent = 'Sending…';
    const how = await outbox.sendNow('feedback', { kind, about, text: typed, ...context, build: BUILD, ...(trap.value && { website: trap.value }) });
    sending = false;
    button.textContent = 'Send';
    if (AFTER[how]) done(AFTER[how]);
    else problem.textContent = 'This could not be sent. Your text is still here. Try again in a moment.';
  });
  return form;
}

// "Report a problem" under a question: opens the form right there. `pick` is what
// the student answered, and `options` are the answers as shown (sitting.js).
export function reportProblem(q, { pick = null, options }) {
  const button = h('button', { type: 'button', class: 'link', 'aria-expanded': 'false' }, 'Report a problem');
  let form = null;
  const open = (yes) => {
    form.hidden = !yes;
    button.setAttribute('aria-expanded', String(yes));
    if (yes) form.scrollIntoView({ block: 'nearest' });
  };
  const done = (words) => {
    const line = h('span', {}, words);
    button.replaceWith(line);
    form.remove();
    goTo(line, { scroll: false });
    line.scrollIntoView({ block: 'nearest' });
  };
  button.addEventListener('click', () => {
    if (form) { open(form.hidden); return; }
    form = messageForm('question', {
      question: q.id, pick, mixed: options.some((o) => o.key !== o.letter), page: location.pathname,
    }, { done, cancel() { open(false); button.focus(); } });
    form.classList.add('panel');
    form.append(h('p', { class: 'small' }, `Your instructor gets this with the question${pick ? ' and your answer' : ''}, but without your name. Need an answer? Message your instructor on ${TERM.lms}.`));
    button.parentNode.after(form);
    open(true);
  });
  return button;
}
