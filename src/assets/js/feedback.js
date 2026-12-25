// The feedback page: a message about the site, or with ?question=w03-q05 about
// that question.

import { keepOpenWhile, openIds, started } from './app.js';
import { $, fill, goTo, h } from './dom.js';
import { messageForm } from './report.js';
import { gist } from './sitting.js';

const box = $('#message');

const id = new URLSearchParams(location.search).get('question');
const bank = openIds().includes(id) ? (await import('./bank/all.js')).default : [];
const question = bank.flatMap((w) => w.questions).find((q) => q.id === id);

// Where on the site they were tells more than "it does not work".
const from = document.referrer.startsWith(`${location.origin}/`) ? new URL(document.referrer).pathname : null;

function draw() {
  fill(box,
    question && h('p', { class: 'panel' }, `About a question from week ${question.week}: “${gist(question.stem)}”`),
    messageForm(question ? 'question' : 'site', { page: from, ...(question && { question: id }) }, { done }));
}

function done(words) {
  const line = h('p', { class: 'panel' }, words);
  const again = () => { draw(); $('input', box).focus(); };
  fill(box, line, h('p', {}, h('button', { type: 'button', class: 'btn', onclick: again }, 'Write another message')));
  goTo(line);
}

draw();
keepOpenWhile(() => !document.hidden || Boolean($('textarea', box)?.value));
started();
