// What to know the evening before class about one week: what was hard, which
// questions to check, and what students wrote.
//
//   digest()   works it out from the class totals, the question bank and the messages
//   asText()   writes it for the terminal
//   asPage()   makes the opener: the most missed questions, for the projector

import { clean } from '../../server/feedback.js';
import { FEWEST } from '../../server/stats.js';
import { splitStem } from '../../src/assets/js/sitting.js';
import { shortDate } from '../../src/assets/js/term.js';
import { ABOUT } from '../../src/assets/js/topics.js';
import { count } from '../../src/assets/js/words.js';

const OPENER = 3; // questions
const WIDTH = 88;

export const percent = (share) => `${Math.round(100 * share)}%`;
const topicOf = (m) => (m.about ? ABOUT[m.kind][m.about] : 'No reason given');

// `week` is { week, title, questions } from the bank, the questions as students
// see them (forStudents). `stats` is the week's class totals (admin/stats) and
// `feedback` the open messages (admin/feedback).
export function digest({ week, stats, feedback }) {
  const all = week.questions.map((q) => assess(q, stats.questions[q.id], feedback.entries.filter((m) => m.question === q.id)));
  return {
    week: week.week,
    title: week.title,
    finished: stats.finished,
    missed: all.filter((x) => x.right?.share < 1).sort((a, b) => a.right.share - b.right.share).slice(0, OPENER),
    check: all.filter((x) => x.doubts.length > 0),
    feedback,
  };
}

// A question with how the class did on it, and any reason to doubt it. `instead`
// is the wrong answer that most students chose.
function assess(q, totals, reports) {
  const reported = reports.length ? [`${count(reports.length, 'report')}: ${[...new Set(reports.map(topicOf))].join('; ')}.`] : [];
  if (!totals) return { ...q, doubts: reported };
  const doubts = [];
  const options = q.options.map((o) => ({ ...o, share: totals.picked[o.key] / totals.n, separation: totals.separation[o.key] }));
  const right = options.find((o) => o.key === q.answer);
  const [instead] = options.filter((o) => o !== right).sort((a, b) => b.share - a.share);
  if (instead.share > right.share) {
    doubts.push(`More students chose ${instead.key} (${percent(instead.share)}) than the right answer, ${right.key} (${percent(right.share)}).`);
    if (instead.separation > 0) doubts.push(`Those who chose ${instead.key} did better on the rest of the week than the others, so ${instead.key} may be right.`);
  }
  if (right.separation !== null && right.separation <= 0) {
    doubts.push('Students who got it right did no better on the rest of the week than those who missed it.');
  }
  return { ...q, options, right, instead, doubts: [...doubts, ...reported] };
}

// ---------- for the terminal ----------

function wrap(text, indent = '') {
  const lines = [''];
  for (const word of text.split(' ')) {
    if (lines.at(-1) && indent.length + lines.at(-1).length + word.length >= WIDTH) lines.push('');
    lines[lines.length - 1] += lines.at(-1) ? ` ${word}` : word;
  }
  return lines.map((line) => indent + line).join('\n');
}

const heading = (text) => `\n${text}\n${'-'.repeat(text.length)}`;

// Enough of a message's id to name it by.
export const shortId = (id) => id.slice(0, 8);

function messageText(m) {
  const where = [shortDate(m.on), m.question, m.pick && `answered ${m.pick}`, m.page, m.build && `version ${m.build}`].filter(Boolean).join(', ');
  const lines = m.text ? m.text.split('\n') : [];
  if (m.text && m.mixed) lines.push('(Letters may differ: the answers were in another order on this student\'s screen.)');
  // (Cleaned when it came in, and once more here: this is what reaches the terminal.)
  return clean([`[${shortId(m.id)}] ${topicOf(m)}${m.done ? ' (done)' : ''}`, `    ${where}`, ...lines.map((line) => wrap(line, '    '))].join('\n'));
}

export function messagesText({ entries, total }) {
  const older = total - entries.length;
  return [...entries.map(messageText), ...(older ? [`${count(older, 'older message')} not shown.`] : [])].join('\n\n');
}

// The server lets the numbers move on ten students at a time (server/stats.js).
export const finishedText = (finished) => (finished === null
  ? `Fewer than ${FEWEST} students have finished it, so there are no numbers yet.`
  : `At least ${finished} students have finished it. The numbers move on when ${FEWEST} more have.`);

export function asText({ week, title, finished, missed, check, feedback }) {
  const out = [wrap(`Week ${week}: ${title}`), finishedText(finished)];
  if (finished !== null) {
    out.push(heading('Most missed'));
    if (!missed.length) out.push('Nobody missed anything.');
    for (const x of missed) {
      out.push(
        `\n${x.id}: ${percent(x.right.share)} right${x.doubts.length ? '. Check it before you use it, see below.' : ''}`,
        wrap(x.stem, '  '),
        wrap(`Right: ${x.right.key}. ${x.right.text}`, '  '),
        wrap(`Most chosen instead: ${x.instead.key} (${percent(x.instead.share)}). ${x.instead.text}`, '  '),
        wrap(`What students read about ${x.instead.key}: ${x.feedback[x.instead.key]}`, '  '),
      );
    }
  }
  if (check.length) out.push(heading('Check these questions'), ...check.map((x) => [`\n${x.id}`, ...x.doubts.map((d) => wrap(d, '  '))].join('\n')));
  out.push(heading(`Open messages: ${feedback.total}`));
  if (feedback.total) out.push(`\n${messagesText(feedback)}`, '\nWhen one is dealt with: node scripts/pal.js feedback done <the 8 characters in front>');
  return out.join('\n');
}

// ---------- for the projector ----------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// One file with everything in it, so that it opens without a connection. Every
// question comes twice: first as it was asked, with how the class answered, then
// with the right answer marked and the reasons in place of the background.
export function asPage({ week, finished, missed }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Week ${week}: most missed questions</title>
<style>${STYLE}</style>
</head>
<body>
<main>${missed.map((x, i) => slide(x, `Week ${week}. Most missed questions, ${i + 1} of ${missed.length}`, finished)).join('')}
</main>
<footer>
  <button type="button" id="back">Back</button>
  <button type="button" id="next"></button>
  <button type="button" id="look"></button>
  <p>Keys: space or → goes on, ← goes back</p>
</footer>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

function slide({ stem, options, right, instead, feedback }, place, finished) {
  const { scenario, ask } = splitStem(stem);
  return `
<section hidden>
  <div>
    <p class="note">${place}</p>
    <p class="background">${esc(scenario)}</p>
    <h1>${esc(ask)}</h1>
    <div class="reasons">
      <h2 class="right">✓ Correct answer: ${right.key}</h2>
      <p>${esc(feedback.correct)}</p>
      <h2>Why ${instead.key} is not correct</h2>
      <p>${esc(feedback[instead.key])}</p>
    </div>
  </div>
  <div>
    <p class="note">How ${Number(finished)} students answered the first time</p>
    <ol>${options.map((o) => `
      <li${o === right ? ' class="right"' : ''}>
        <p><b>${o.key}</b><span class="share">${percent(o.share)}</span></p>
        <p>${esc(o.text)}<span class="bar" style="width: ${(100 * o.share).toFixed(1)}%"></span></p>
      </li>`).join('')}
    </ol>
  </div>
</section>`;
}

const STYLE = `
:root { --page: #f7f7f5; --line: #d5d5cf; --edge: #767a80; --text: #1b1d21; --quiet: #54585f; --bar: #1f3a5f; --rest: #767a80; --right: #0f6b3f; --tint: #e6f3ec; color-scheme: light; }
:root[data-look="dark"] { --page: #121417; --line: #343941; --edge: #7d848f; --text: #eceae5; --quiet: #b0b3b8; --bar: #9cc3f5; --rest: #7d848f; --right: #6fd6a0; --tint: #14291f; color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; background: var(--page); color: var(--text); font: 1rem/1.35 'IBM Plex Sans', system-ui, sans-serif; }
p, h1, h2, ol { margin: 0; padding: 0; }
main { flex: 1; padding: 2.5vh 3vw; }
section { display: grid; grid-template-columns: 1fr 1fr; gap: 2.5vw; align-items: start; }
section[hidden] { display: none; }
.note, footer { font-size: max(13px, 2.2vh); color: var(--quiet); }
.background, h1 { margin-top: 0.5rem; }
h1 { font-size: 1.08rem; line-height: 1.3; font-weight: 600; }
.reasons { font-size: 0.88rem; }
.reasons h2 { margin-top: 0.6rem; font-size: inherit; font-weight: 600; }
.reasons .right { color: var(--right); }
.asked .reasons, .answered .background { display: none; }
ol { list-style: none; display: grid; gap: 0.3rem; margin-top: 0.1rem; }
li { display: grid; grid-template-columns: 3rem 1fr; padding: 0.3rem 0.5rem; border: 2px solid transparent; border-radius: 0.3rem; }
.share { display: block; font-weight: 600; font-variant-numeric: tabular-nums; }
.bar { display: block; height: 0.45rem; margin-top: 0.3rem; border-radius: 0 4px 4px 0; background: var(--bar); forced-color-adjust: none; }
.answered .bar { background: var(--rest); }
.answered li.right { background: var(--tint); border-color: var(--right); }
.answered li.right .bar { background: var(--right); }
.answered li.right b::after { content: " ✓"; color: var(--right); }
footer { position: sticky; bottom: 0; display: flex; align-items: center; gap: 1em; padding: 1vh 3vw; background: var(--page); border-top: 1px solid var(--line); }
footer p { margin-left: auto; }
button { min-height: 2.4em; padding: 0.3em 1em; font: inherit; font-weight: 600; color: var(--text); background: transparent; border: 1px solid var(--edge); border-radius: 0.4em; cursor: pointer; }
#next { min-width: 11em; color: var(--page); background: var(--bar); border-color: var(--bar); }
button[aria-disabled="true"] { opacity: 0.45; cursor: default; }
button:focus-visible { outline: 3px solid var(--bar); outline-offset: 2px; }
@media (max-aspect-ratio: 1/1) { section { grid-template-columns: 1fr; } }
`;

const SCRIPT = `
const root = document.documentElement;
const slides = [...document.querySelectorAll('section')];
const [back, next, look] = ['back', 'next', 'look'].map((id) => document.getElementById(id));
const last = slides.length * 2 - 1;
let step = 0; // two for each question: asked, then answered

function show(to) {
  step = Math.min(Math.max(to, 0), last);
  const slide = slides[step >> 1];
  const state = ['asked', 'answered'][step % 2];
  for (const each of slides) each.hidden = each !== slide;
  fit(slide);
  slide.className = state;
  scrollTo(0, 0);
  next.textContent = state === 'asked' ? 'Show the answer' : 'Next question';
  // Not really disabled: a button that has the focus would then swallow the keys.
  next.setAttribute('aria-disabled', step === last);
  back.setAttribute('aria-disabled', step === 0);
}

// The largest type with which a question fits on the screen, asked and answered.
function fit(slide) {
  const spills = (state) => {
    slide.className = state;
    return root.scrollHeight > innerHeight;
  };
  let size = Math.min(innerHeight * 0.05, innerWidth * 0.03);
  do {
    root.style.fontSize = size + 'px';
    size -= 0.5;
  } while (size > 16 && (spills('asked') || spills('answered')));
}

function wear(dark) {
  root.dataset.look = dark ? 'dark' : 'light';
  look.textContent = dark ? 'Light screen' : 'Dark screen';
}

back.addEventListener('click', () => show(step - 1));
next.addEventListener('click', () => show(step + 1));
look.addEventListener('click', () => wear(root.dataset.look !== 'dark'));
addEventListener('resize', () => show(step));
addEventListener('keydown', (event) => {
  // PageDown and PageUp are what a presenter's remote sends.
  const by = { ArrowRight: 1, PageDown: 1, ' ': 1, Enter: 1, ArrowLeft: -1, PageUp: -1 }[event.key];
  if (!by || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  // On a button, the space bar and Enter press that button.
  if ([' ', 'Enter'].includes(event.key) && event.target.closest?.('button')) return;
  event.preventDefault();
  show(step + by);
});
wear(matchMedia('(prefers-color-scheme: dark)').matches);
show(0);
`;
