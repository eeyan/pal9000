# How PAL 9000 is put together

A static site (Eleventy, vanilla JS modules, no bundler) that works offline, plus one small API that keeps a locked copy
of each student's progress. What the site is for and why is in `SPEC.md`, how to run a semester in `RUNBOOK.md`, and what
makes each sentence of the Privacy page true in `PRIVACY-FACTS.md`.

Two promises shape everything here:

1. **A student never loses work.** Not when Safari clears its storage, the phone is lost, the battery dies mid-question,
   two devices are used at once, a clock is wrong, or the host is down.
2. **The server can't say whose work it has.** No names, no email addresses, no accounts. It can't even read the
   progress it keeps.

If a change weakens either, it is wrong, however convenient.

## How work is kept

### The document

One JSON document per student and term (`src/assets/js/doc.js`, keyed by `TERM.id`). Every tab, every device and the
server have a whole copy. `merge()` combines two of them, however far apart: the same result in any order and however
often, with everything that was in either. So nobody is ever asked which copy is the right one.

**Nothing in it means "forget what is older than this".** Taking something away is an entry like any other, about the one
thing that it was done to:

| | How two copies are combined |
|---|---|
| Finished weeks, practice tests | All attempts are kept. The best one counts, and it is chosen when reading |
| Answers, review days | The latest answer, the last two wrong ones, the higher count |
| Stars, the review schedule, "submitted" | The latest entry, question by question |
| Clearing the review list | A mark (`off`) on the questions that were on it. It can be undone, and each keeps its place |
| Notes | Several texts can exist. One gives way only to somebody who had it before their eyes, in the state in which they saw it (`gone`). Two that were written apart are shown one below the other |
| Sittings (below) | All that are not finished with are kept, and read as one. One is finished with when its result is on record, or when the student starts over (`gone`) |
| Recovery keys | Which ones the student has put somewhere, by what the server calls them. A new key has a new name, so the pages ask for that one to be saved again, on every device |

So a device that was offline for weeks, or whose clock is wrong, can't take away what another one has. The one way to
delete is to delete the whole record. `tests/unit/doc.test.js` holds all this as properties, over thousands of made-up
histories.

A copy that the student brings back (a file, an earlier day) goes through `adopt()`: a merge in which whatever either
side still has comes back, also a star or a note that was removed since.

Everything from outside goes through `parseDoc()`, which leaves out a damaged entry and keeps the rest. `DOC_VERSION`
goes up with any change to the format. A page from before the change then leaves the document alone and asks to be
reloaded.

### On the device

`store.js` keeps one localStorage entry with the document, the student's name (never sent anywhere) and the *pass* that
opens the server's copy. It is read back and merged on every write, so two tabs can't overwrite each other. What can't be
read is moved aside, never overwritten. If the browser stores nothing, `store.kept` is false, and the pages say so.

| Key | |
|---|---|
| `pal9000.doc.<term>` | the entry; with `.damaged` at the end, one that could not be read |
| `pal9000.aside.<term>.<time>` | the progress of someone else who uses this browser, with the pass to it |
| `pal9000.outbox.…` | what still has to be sent without a name (below) |
| `pal9000.theme`, `pal9000.install` | light or dark; the home-screen hint was closed |

**Whose it is.** Each student who starts on a device gets a random number (`gen`). It is theirs again when they come back
after someone else's turn. Two tabs have the same student's progress only if they have the number or the online record in
common: a tab may be left from before the browser was cleared. Otherwise what is stored stays, and what the other tab has
is set aside, never merged, and the pages say so (`unasked`). A page that was empty shows what it finds before anything is
added to it. Of a student who takes their progress off the device only the number stays behind (`left`), so that no open tab
brings it back. An answer from the server that a page asked for before the device changed hands (`turn`) was meant for
someone else, and is dropped. So is one about a pass that another tab has replaced since.

Progress that was set aside can be removed only after the server has shown that it has all of it. The question says so if
perhaps nobody could open it there (`onlyHere`: no key kept, no other device connected).

### On the server

`sync.js` sends every change within a few seconds, at once when a week is finished or the page is put away, and again
until the server has confirmed it. "Saved" is a claim about the data: it is shown only after checking that the document
that came back contains everything that was sent. A device with nothing on it waits for the server before it shows a page,
and asks a second time before it believes that there is nothing. That is what a cleared browser looks like.

`sync.state.status` says how things stand: `checking`, `none`, `saving`, `saved`; `offline` and `unreachable`, which pass;
`device` (this device only) and `over` (deleted after the semester, as announced); and three that wait for the student,
with everything kept where it is: `disconnected`, `erased` and `outdated`.

`server/api.js` merges what comes in, and writes it with a compare-and-swap:

| Row | |
|---|---|
| `acct/<id>` | A record: the sealed document, the wrapped key for each device (`sessions`), and the day each was last here. Combined with another record it becomes a pointer. Erased, it becomes an empty marker, so that a forgotten device can't bring it back |
| `key/<tag>` | A recovery key: which record it opens |
| `pair/<tag>` | A code for another device, for 15 minutes. All of it is sealed with the code |
| `snap/<id>/<term>/<day>` | What the record held before the first change of that day, for 30 days |
| `feedback/…`, `stats/…` | Messages and class totals, not sealed, and with nothing that says whose |
| `meta/tidy` | When the nightly clean-up last got through |

**Locked.** Each record is sealed with its own random key (`server/crypto.js`). That key is stored only wrapped: by each
device's pass, by a pairing code, by the recovery key. There is no master key, and nothing in the settings of the host
that could open one. Of when something was done with a record, only the day is noted.

**Every night** (`tidy()`), codes that ran out, copies older than 30 days and earlier semesters are deleted. After
`TERM.forgetAfter`, everything is.

**Limits**, far past what a student produces: 1 MB for a document, 24 devices, and tries per hour and network, which
are counted in memory only.

`SERVER_COPY = false` in `term.js` turns the whole site device-only, wording included. The API then takes no progress in
and gives none out. Feedback goes on.

### Getting back in

From the most to the least automatic:

| What happened | What brings the work back |
|---|---|
| Safari cleared the site's storage, or the app was added to the home screen | The cookie set by the server, silently |
| Another device | A code shown on the first one, typed or scanned |
| Everything is lost | The recovery key, or the passkey that holds it |
| Something was deleted by mistake | One of the daily copies |
| The server lost everything | The device's own copy, and the instructor's export (`npm run pal -- export`) |
| None of that | A completion record that was submitted brings back the finished weeks |

**The cookie finds a record, and decides nothing.** The page sends its pass along, and then the cookie isn't looked at.
Only a page that has no pass is given what the cookie opens, by `sync` and nothing else. On a shared device that can be
somebody else's. So everything that combines, deletes or opens a record to others answers `look-first` until the page has
shown it, and `/connect/` asks whose it is. It asks again if more has turned up since. And once a browser has been told that
there is nothing for it, its pages say so (`looked`), until it is cleared or connected. By a cookie that has come since,
nothing is saved. The page gets what it opens, and knows its own first save again. Anything else it sets aside, with a
notice (`store.meet()`). The server sends the cookie only to a browser that hasn't got it, so that a late answer doesn't
bring back the last student's.

**Known gaps**, so that nobody has to find them again:

- Answers from the last seconds before a phone dies or a browser crashes, or given offline until the browser is cleared, were
  on that device only
- A private window, or a browser that deletes everything when it is closed, comes back with the recovery key only
- Answers given before the first look at the server got through go to the record that the cookie opens, as the notice on
  the page says. If a shared computer lost its storage but not the cookie, that can be the last student's
- In a browser that stores nothing, the cookie is all that says whose it is. Somebody who starts there while the last
  student's page is still open can end up on that student's record. And if two pages there have a record each, connecting
  the one takes the cookie from the other: nobody finds that one again
- A shared device goes by nothing that was there before a hand-over (`fresh`). If its browser crashes right after the next
  student's first save, and has forgotten that, what was saved in that minute is on a record that nobody opens again

### What is sent without saying whose it is

All of it waits in `outbox.js` until the server has it, and goes without cookie or pass:

- *Feedback* and reports about a question (`report.js` → `server/feedback.js`).
- *Class totals* (`stats.js` → `server/stats.js`): the first time a student finishes a week, their answers are added to
  counts. Not from a device that keeps everything to itself. The instructor sees a number only once it rests on ten
  students.

Visits are counted by `count.js`: the page's address and nothing else, and not if the browser asks sites not to track.

## What the student does

A **sitting** (`doc.open`) is one pass through a list of questions: a week, a review session or a practice test. It lives
in the document like everything else, so it survives a reload and moves between devices. `sitting.js` reads it, and
`quiz.js` is the one engine that shows it. A page can have several unfinished ones: a week begun on the phone, and again
on a laptop that hadn't heard of that yet. They are read as one, so that no answer is given twice. When every question has
an answer, the result goes on record, on whichever device finds that out.

- **Week**: every question once, then a second try at each one missed. Complete at `GOAL` (70%) or better on first
  tries. The best score is kept. The first time in the bank's order, after that mixed.
- **Review**: a missed question comes due after 1, 3 and 7 days, one that was right the first time once, after 7. Reviews
  that would land after the test move to the days before it.
- **Practice test**: 20 questions, results at the end. Opens two weeks before its test.
- **Completion record** (`completion.js`): text that the student pastes into the LMS once per test. Its codes are computed
  from the document and the name when it is shown, and nothing about it is stored. Tamper-evident, not proof.

## Pages

| Address | Template, script | |
|---|---|---|
| `/` | `index.njk`, `home.js` | Practice: what to do next, all weeks |
| `/week-N/` | `week.njk`, `week.js` | one per published week |
| `/review/` | `review.njk`, `review.js` | what is due, and the study guide |
| `/practice-test/#test-1` | `practice-test.njk`, `practice-test.js` | |
| `/progress/#test-1` | `progress.njk`, `progress.js` | status, completion record. `/systems/`, its address in the fall, leads here |
| `/settings/` | `settings.njk`, `settings.js` | `#saving`, `#key`, `#devices`, a shared device, name, appearance, copies, deleting |
| `/connect/#CODE` | `connect.njk`, `connect.js` | open progress here with a code, key or passkey |
| `/feedback/?question=ID` | `feedback.njk`, `feedback.js` | |
| `/help/`, `/privacy/`, `/accessibility/` | `page.js` | |
| `/calendar.ics` | `calendar.11ty.js` | the dates, for a student's own calendar |

### Anatomy of a page

```njk
---
layout: layout.njk
title: Progress            # without it the title is just "PAL 9000"
permalink: /progress/
section: progress          # practice | review | progress | settings: the tab to mark
script: progress.js        # default page.js
css: [quiz, progress]      # besides base.css
private: true              # leaves out the visit counter; for pages that can have a code in their address
---
<h1>Progress</h1>
```

Templates know `term` (`src/_data/term.js`), `site`, `bank` and `build`. What can be in the HTML is in the HTML, so that
the page reads sensibly before its script runs. The script fills in the student's part.

A page's script:

```js
import { ready, started, store } from './app.js';
await ready;              // resolves once it is known what this student has done
draw();
store.subscribe(draw);    // another tab, another device, an answer from the server
started();                // drawn; without this, boot.js says after 12 s that the page is stuck
```

`draw()` is called often. It must not take the focus, a selection or half-typed text away: change only what is different.
`part()` in `panel.js` does that for a part of a page.

### Modules

| Module | For |
|---|---|
| `term.js` | everything that changes per semester. Free of dependencies: the build, the API and the scripts use it too |
| `doc.js`, `store.js`, `sync.js` | how work is kept, see above |
| `app.js` | the page's `store`, `sync` and `outbox`, `ready`, `started`, the lamp in the header, `notice()`, `openWeeks()`, `dueNow()`, `savedLine()`, `keepOpenWhile()`, `afterSwitchGoTo()`, and reloading into a newer build |
| `quiz.js`, `question.js`, `sheet.js` | the engine; the parts a question is drawn from; a lamp for each question, and the top of a result |
| `sitting.js`, `status.js`, `standing.js` | pure: where a student is in a sitting; how they stand with a week and a test, and what to do next; the same in the words of the Progress page |
| `guide.js`, `draw.js`, `printout.js` | which questions the study guide lists; which ones a practice test asks; the guide on paper |
| `completion.js`, `name-form.js` | the completion record and its codes, and asking for the name on it |
| `codes.js`, `key-card.js`, `passkey.js`, `qr.js` | codes as people type them; the recovery key on the screen; the passkey that holds it; the square code |
| `copies.js`, `copy-file.js` | a copy as a file or as text, and the earlier ones online |
| `panel.js` | buttons that wait for an answer, and questions before anything that matters |
| `outbox.js`, `report.js`, `topics.js`, `stats.js`, `count.js` | what is sent without a name, see above |
| `install.js`, `browser.js` | the home-screen hint; what kind of browser this is |
| `dom.js`, `words.js` | building elements; wording numbers and dates |
| `bank/index.js`, `bank/all.js` | made by the build: `[{ week, title, draft, ids }]`, and the same with all questions |

`boot.js` comes before all of them: the color theme, and a word if the page's scripts don't arrive.

Text goes into a page with `h()` and `fill()`, as text, never as HTML. The security policy allows no inline scripts or
styles.

### Look

The console of a friendly HAL: a dark cabin with one amber eye, and the same console by day. `base.css` has the tokens
and the shared parts (buttons, forms, `.label`, `.module`, `.notice`, `.panel`, `.rows`, tables, `details.more`), a page's
own file only what is its own. `weeks.css` has the rows of weeks, which two pages show.

- Wide letters when PAL speaks, typewriter capitals for the labels of the console, and a plain face for all that has to
  be read and understood.
- Amber can be pressed, or is PAL. Green is right, red is wrong or can't be undone. Colors only through tokens, so that
  both themes hold (`contrast.test.js`).
- The eye is also the lamp for saving: lit, pulsing, out, or red. `app.js` sets `data-lamp` on the page, and the words
  next to the eye say the same.
- Nothing is smaller than 14px, except the labels in capitals (13px). Buttons and answers are at least 48px tall, and
  everything works at 320px with the text twice as large (`access.e2e.js`).

## Build and updates

`src/lib/bank.js` reads the questions. A week with `published: false` is not in the build at all, and a question with a
`check:` line never is. `npm run dev -- --drafts` and deploy previews show unpublished weeks. The build stops when a
setting in `term.js` can't be right (`src/lib/semester.js`): a `forgetAfter` that comes too early would delete everybody's
work.

Scripts and styles live under `/assets/<stamp>/`, where the stamp is a fingerprint of the whole site. A page can only load
the scripts it was built with. (In the fall a new page once ran old scripts, and completions went unsigned.)

The service worker (`src/sw.js`) stores a whole build when a student first visits, or nothing of it. Pages come from the
network if it answers within 3.5 seconds, else from the store. After one such wait, stored pages open at once until an
answer gets through again. It never touches `/api/`, nor what the host keeps under `/.netlify/`. When a new build has been
stored, open pages reload at a moment when nobody is in the middle of something. `src/sw-gone.js` takes such a worker away
again, with what it stored: the dev server hands it out as `/sw.js`, and so does the host at the site's old address, which
sends everything else on to the new one (`netlify.toml`).

All pages, scripts and styles of a build come to it as one file, `site.json` (`src/lib/site-build.js`). A class behind one
campus address looks like one very busy visitor to the host, and the host shuts such an address out for some minutes:
the browser scenarios managed that on 2026-12-24, when every file was still asked for by itself. A first visit takes about
30 requests now, instead of 107, and an update 22.

## API

`createApi()` in `server/api.js`: a `Request` in, a `Response` out, with storage and clock handed in. The same code runs
on the host (`server/host.js`, for the functions in `netlify/functions/`), in `npm run dev` and in the tests. All routes
are `POST /api/<name>` with JSON, except `GET /api/health`.

| Route | |
|---|---|
| `sync` | send the document, get the merged one back. The first one makes the record |
| `pair`, `join` | show a code; connect with a code or a recovery key |
| `key` | make or show the recovery key |
| `leave`, `erase`, `copies` | disconnect, delete, look at earlier copies |
| `feedback`, `stats` | anonymous: no pass, no cookie is looked at |
| `admin/…` | behind `PAL_ADMIN_TOKEN`, for `npm run pal` and `npm run digest` |

Storage is any four functions (`get`, `set` with compare-and-swap, `delete`, `list`): `store-memory.js` for tests and
development, `store-blobs.js` on the host. Each kind of deploy has a storage of its own, so what is tried out in a preview
never touches what students saved.

## Tests

`npm test` (Vitest) takes seconds. `npm run e2e` plays students in real browsers (Chromium, WebKit, Firefox) against the
built site and the real API. What to write in a scenario is at the top of `tests/e2e/run.js`, and `line.js` is a
connection that can go wrong in every way there is.

Losing work has tests of its own. `server-chaos.test.js` and `sync-chaos.test.js` play whole semesters with devices that
lose storage, browsers that crash, requests that fail halfway, students who share a laptop and hosts that forget. They fail
if anything goes missing that a student was told is saved, or gets to another student. `CHAOS=20 npx vitest run
tests/unit/sync-chaos.test.js` plays twenty times as many: do that after any change to `doc.js`, `store.js`, `sync.js` or
`api.js`. After a change to how a device knows whose it is, play ten thousand (`CHAOS=400`, a quarter of an hour, or four
times `CHAOS=100` at once, each with a `SEED` of its own): the last mix-ups that were found this way came once in that
many. `devices.e2e.js`, `updates.e2e.js` and `losses.e2e.js` do the same with browsers.
