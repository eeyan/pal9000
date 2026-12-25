// The Progress page: how a student stands for each test, and submitting the
// completion record. The page itself lists the tests and their weeks; this fills in
// the student's part.

import weeks from './bank/index.js';
import { keepOpenWhile, openWeeks, ready, started, store, sync } from './app.js';
import { nameProblem, recordFor } from './completion.js';
import { isEmpty, setHanded } from './doc.js';
import { $, $$, copyText, fill, goTo, h, say, share } from './dom.js';
import { nameForm } from './name-form.js';
import { actions, button, part } from './panel.js';
import { capital, lastDay, missingWeeks, practiceTests, submitPhase, testLine, totals, weekLine } from './standing.js';
import { nextStep, practiceTestOpen, setStatus } from './status.js';
import { currentSet, SETS, TERM, testKey } from './term.js';
import { date, list } from './words.js';

const link = (href, text) => h('a', { href }, text);

// With nothing on this device, there may still be something on the server. Until it
// has answered, the page must not say that nothing was done.
const unknown = () => isEmpty(store.doc) && ['checking', 'offline', 'unreachable'].includes(sync.state.status);
// Is there a copy on a server at all, for other devices to connect to?
const canConnect = () => !['device', 'over'].includes(sync.state.status);

// ---------- submitting ----------

// The panel for one test: what is still missing, and then the steps.
function submitPanel(set) {
  const key = testKey(set);
  let asked = false; //  the student wants the steps, whatever is missing
  let naming = false; // the name form is open, and stays until the name is saved
  let record = null; //  as it is shown
  let copied = null; //  as it was when it was copied: { text, mark, how }

  const title = h('h3', { id: `${key}-submit` }, `Submit for ${set.test}`);
  const note = h('div');
  const name = h('li');
  const copying = h('li');
  const told = h('p', { class: 'told', hidden: true });
  const notShared = h('p', { class: 'problem', role: 'alert' });
  const notCopied = h('p', { class: 'problem', role: 'alert' });
  const text = h('pre', { class: 'record', translate: 'no' });
  const own = h('section', { class: 'terminal', 'aria-labelledby': `${key}-record` }, h('h4', { id: `${key}-record` }, 'Your completion record'), notCopied, text);
  const steps = h('div', {},
    h('ol', { class: 'steps' }, name, copying,
      h('li', {},
        h('p', {}, `Paste it into the assignment on ${TERM.lms}, and submit it there.`),
        actions(
          set.handInUrl && h('a', { class: 'btn', href: set.handInUrl, target: '_blank', rel: 'noopener' }, 'Open the assignment', h('span', { class: 'sr-only' }, ' (in a new tab)')),
          button('btn', 'I have submitted this', submitted)))),
    own);
  const panel = h('section', { class: 'panel', 'aria-labelledby': title.id }, title, note, steps);
  const node = h('div', {}, panel);

  async function copy() {
    const { text: words, mark } = record;
    const ok = await copyText(words);
    copied = ok ? { text: words, mark, how: 'Copied' } : null;
    notShared.textContent = '';
    notCopied.textContent = ok ? '' : 'Copying did not work. Select the text and copy it.';
    drawTold();
    if (ok) { say(told.textContent); return; }
    goTo(text, { scroll: false });
    own.scrollIntoView({ block: 'nearest' });
    getSelection().selectAllChildren(text);
  }

  async function send() {
    const { text: words, mark } = record;
    const result = await share({ text: words });
    if (result === 'canceled') return;
    copied = result ? { text: words, mark, how: 'Shared' } : null;
    notShared.textContent = result ? '' : 'Sharing did not work. Copy the record instead.';
    notCopied.textContent = '';
    drawTold();
    if (result) say(told.textContent);
  }

  function drawTold() {
    const words = !copied ? ''
      : copied.text !== record.text ? 'Your record has changed since you copied it. Copy it again.'
        : `${copied.how}. Now paste it into the assignment on ${TERM.lms}.`;
    if (told.textContent !== words) told.textContent = words;
    told.hidden = words === '';
  }

  // What was submitted is what was copied, even if the record has got better since.
  function submitted() {
    const { mark } = copied ?? record;
    [asked, copied] = [false, null];
    store.update((doc, now) => setHanded(doc, set.set, mark, now));
    if (panel.isConnected) { goTo(title); return; }
    const test = node.closest('.test');
    goTo($('.test-line', test), { scroll: false });
    test.scrollIntoView();
  }

  function ask() {
    asked = true;
    draw(store.now());
  }

  function openSteps() {
    ask();
    goTo(title, { scroll: false });
  }

  function drawName() {
    naming ||= nameProblem(store.name) !== null;
    part(name, [naming, naming || store.name], () => (naming
      ? nameForm({
        store,
        onSaved() {
          naming = false;
          draw(store.now());
          goTo($('p', copying), { scroll: false });
        },
      })
      : h('p', {}, 'Name on your record: ', h('strong', { translate: 'no' }, store.name), '. ', button('link', ['Change', h('span', { class: 'sr-only' }, ' name')], () => {
        naming = true;
        draw(store.now());
        $('input', name).focus();
      }))));
  }

  function drawNote(phase, now) {
    const by = lastDay(set);
    const { open, later } = missingWeeks(store.doc, set, weeks, now);
    const missing = [...open.map((w) => w.week), ...later].sort((a, b) => a - b);
    const one = missing.length === 1;
    const when = by ? `by ${by}` : `before ${set.test}`;
    const some = `${one ? 'week' : 'weeks'} ${list(missing)}`;
    const changed = setStatus(store.doc, set, now).submitted === 'changed';
    part(note, [phase, asked, changed, open, later, canConnect(), store.record?.devices], () => {
      if (phase === 'closed') {
        return [
          h('p', {}, `The last day to submit was ${by}. If you did not submit your record, ask your instructor.`),
          !asked && actions(button('btn', 'Show my record', openSteps)),
        ];
      }
      if (phase === 'wait' && !asked) {
        return [
          h('p', {}, `First finish ${some}. Then submit your record once, ${when}.`),
          actions(button('btn', 'Submit what I have now', openSteps)),
          h('p', { class: 'small' }, elsewhere()),
        ];
      }
      return [
        changed && h('p', { class: 'notice' }, `Your record has changed since you submitted it. Submit it again${by ? ` by ${by}` : ''}.`),
        missing.length > 0 && [
          h('p', {}, `${capital(some)} ${one ? 'is' : 'are'} not complete yet. ${one ? 'It still counts if you finish it' : 'They still count if you finish them'} ${when}.`),
          h('ul', {},
            open.map((w) => h('li', {}, link(`/week-${w.week}/`, `Week ${w.week}`), `: ${w.text}`)),
            later.length > 0 && h('li', {}, `${later.length === 1 ? 'Week' : 'Weeks'} ${list(later)}: not open yet.`)),
          h('p', {}, 'You can submit now, and submit again when you have finished more.'),
          h('p', { class: 'small' }, elsewhere()),
        ],
      ];
    });
  }

  function draw(now) {
    const phase = submitPhase(store.doc, set, now);
    const inPanel = phase !== null && phase !== 'done';
    if (panel.isConnected !== inPanel) fill(node, inPanel && panel);
    if (!inPanel) return;

    record = recordFor(set, store.doc, store.name);
    drawNote(phase, now);
    steps.hidden = phase !== 'submit' && !asked;
    drawName();
    // While the name is being changed there is no record to copy: it would still have the old one.
    own.hidden = naming;
    if (!naming && text.textContent !== record.text) fill(text, unbroken(record.text));
    part(copying, [naming], () => [
      h('p', {}, 'Copy your completion record.'),
      naming
        ? h('p', { class: 'small' }, 'You can do this when your name is saved.')
        : [actions(button('btn primary', 'Copy completion record', copy), navigator.canShare?.({ text: 'x' }) && button('btn', 'Share', send)), told, notShared],
    ]);
    drawTold();
  }

  return {
    node,
    draw,
    ask,
    // Between copying and submitting, or with a name half typed, a new version of
    // the page can wait.
    busy: () => copied !== null || $$('input', name).some((x) => x === document.activeElement || x.value !== store.name),
  };
}

// The same text, with each code in a box of its own, so that no line ends in the
// middle of one.
const unbroken = (text) => text.split(/(Code \S+)/).map((piece, i) => (i % 2 ? h('span', {}, piece) : piece));

// A week that is missing may have been done somewhere else.
function elsewhere() {
  if (!canConnect()) return 'Finished one on another device or in another browser? Copy the record there too, and paste both.';
  if (store.record?.devices > 1) return 'Finished one on your other device? Open this site there once while you are online, and it is added here.';
  return ['Finished one on another device or in another browser? ', link('/connect/', 'Connect this device'), ' to add it here.'];
}

// ---------- a test ----------

// A heading that opens and closes what is below it. → function(open)
function foldable(heading, body) {
  const show = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
  };
  const toggle = h('button', { type: 'button', 'aria-controls': body.id, onclick: () => show(body.hidden) }, ...heading.childNodes);
  heading.append(toggle);
  return show;
}

function testSection(set) {
  const section = document.getElementById(testKey(set));
  const show = foldable($('h2', section), $('.test-body', section));
  const panel = submitPanel(set);
  $('.submit', section).append(panel.node);

  function undo() {
    show(true);
    panel.ask();
    store.update((doc, now) => setHanded(doc, set.set, null, now));
    goTo($('h3', section), { scroll: false });
  }

  function draw(now) {
    const { complete, of } = setStatus(store.doc, set, now);
    const hush = unknown();
    part($('.test-count', section), [hush, complete], () => !hush && `${complete} of ${of} done`);
    const line = testLine(store.doc, set, now);
    const done = submitPhase(store.doc, set, now) === 'done';
    part($('.test-line', section), [line, done], () => [line, done && ['. ', button('link', 'Undo', undo)]]);

    panel.draw(now);

    for (const row of $$('[data-week]', section)) {
      const week = weekLine(store.doc, weeks.find((w) => w.week === Number(row.dataset.week)), now);
      part(row.children[2], [hush, week], () => !hush && week.text);
      part(row.children[3], [week.date], () => week.date);
      row.dataset.state = week.state;
      if (week.state === 'soon') row.removeAttribute('href');
      else row.setAttribute('href', `/week-${row.dataset.week}/`);
    }

    const taken = practiceTests(store.doc, set);
    const canTake = practiceTestOpen(set, openWeeks(), now);
    part($('.practice', section), [taken, canTake], () => (taken.length > 0 || canTake) && [
      h('h3', {}, 'Practice tests'),
      taken.length > 0 && h('ul', { class: 'rows' }, taken.map((t) => h('li', { class: 'taken' }, h('span', {}, date(t.at, now)), ' ', h('span', {}, `${t.score} of ${t.total}`)))),
      canTake && h('p', { class: 'take' }, link(`/practice-test/#${testKey(set)}`, taken.length ? 'Take another practice test' : 'Take a practice test')),
    ]);
  }

  return { set, section, show, draw, panel };
}

// ---------- the page ----------

const tests = SETS.map(testSection);
const current = tests.find((t) => t.set === currentSet(store.now()));

// The test in the address, as in the link from the assignment.
const named = () => tests.find((t) => location.hash === `#${t.section.id}`);

// What this page is for, until there is something to submit.
function drawIntro(now) {
  const empty = isEmpty(store.doc);
  $('#intro').hidden = SETS.some((set) => setStatus(store.doc, set, now).complete > 0);
  const { week } = nextStep(store.doc, weeks, now);
  const looking = sync.state.status === 'checking';
  const begun = openWeeks().length > 0; // before that, nobody can have finished a week
  part($('#start'), [empty, unknown(), looking, week, begun, canConnect(), Boolean(named())], () => empty && [
    looking && h('p', {}, 'Looking for your saved progress…'),
    unknown() && !looking && h('div', { class: 'panel' },
      h('p', {}, 'This page could not look for your saved progress, so weeks you have finished may be missing here. Check your connection and try again.'),
      h('p', { class: 'problem', role: 'alert' }),
      actions(button('btn', 'Try again', lookAgain))),
    week && actions(h('a', { class: 'btn primary', href: `/week-${week}/` }, `Start week ${week}`)),
    begun && !unknown() && h('p', { class: named() ? 'notice' : 'small' },
      'Already finished some weeks? They are not in this browser yet. Open this page where you did them',
      canConnect() && [', or ', link('/connect/', 'connect this device')], '.'),
  ]);
}

async function lookAgain({ currentTarget: pressed }) {
  if (pressed.textContent !== 'Try again') return;
  const problem = $('#start .problem');
  pressed.textContent = 'Looking…';
  problem.textContent = '';
  // Offline it fails at once, which would look as if nothing had happened.
  await Promise.all([sync.run(), new Promise((r) => { setTimeout(r, 600); })]);
  pressed.textContent = 'Try again';
  problem.textContent = 'That did not work. Try again in a moment.';
}

function draw() {
  const now = store.now();
  drawIntro(now);
  for (const t of tests) t.draw(now);
  const sofar = totals(store.doc);
  part($('#so-far'), [sofar], () => [
    sofar && h('p', {}, sofar),
    SETS.some(lastDay) && h('p', {}, link('/calendar.ics', 'Add the dates to your calendar')),
  ]);
}

// Whoever comes from the assignment is there to submit.
function openNamed() {
  const test = named();
  if (!test) return;
  test.show(true);
  if (!setStatus(store.doc, test.set, store.now()).over) test.panel.ask();
  if (test !== current) test.section.scrollIntoView();
}

// First the test students are working toward. It is open, unless the address asks
// for another one.
$('#tests').prepend(current.section);
for (const t of tests) t.show(t === (named() ?? current));

store.subscribe(draw);
if (!isEmpty(store.doc)) draw();
await ready;
sync.subscribe(draw); // and draws now
openNamed();
addEventListener('hashchange', openNamed);
document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
keepOpenWhile(() => tests.some((t) => t.panel.busy()));
started();
