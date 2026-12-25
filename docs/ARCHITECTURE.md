# How PAL 9000 is put together

A static site (Eleventy, vanilla JS modules, no bundler) that works offline, plus one small API that keeps a locked copy
of each student's progress. What the site is for and why is in `SPEC.md`; how to run a semester is in `RUNBOOK.md`.

Two promises shape everything here:

1. **A student never loses work.** Not when Safari clears its storage, the phone is lost, the battery dies mid-question,
   two devices are used at once, or the host is down.
2. **The server can't say whose work it has.** No names, no email addresses, no accounts. It can't even read the
   progress it keeps.

If a change weakens either, it is wrong, however convenient.

## How work is kept

**One document per term** (`src/assets/js/doc.js`). Finished weeks, practice tests, the review schedule, notes, stars and
the question a student is in the middle of, all in one JSON document keyed by `TERM.id`. Two copies of it, however far
apart, are combined with `merge()`, which gives the same result in any order and never drops anything finished. The
functions are pure; the browser, the API and the tests share them. Everything from outside goes through `parseDoc()`.

**On the device** (`store.js`): one localStorage entry with the document, the student's name (never sent anywhere) and the
*pass* that opens the server's copy. Read back and merged on every write, so two tabs can't overwrite each other.
Unreadable data is moved aside, never overwritten.

**On the server** (`sync.js` → `server/api.js`): every change is sent within a few seconds, and again until the server has
confirmed it. "Saved" is shown only after checking that the document that came back contains everything that was sent. A
device with nothing on it waits for the server before it shows a page, and asks a second time before it believes that there
is nothing: that is what a cleared browser looks like.

**Getting back in**, from the most to the least automatic:

| What happened | What brings the work back |
|---|---|
| Safari cleared the site's storage, the app was added to the home screen | The cookie set by the server, silently |
| Another device | A code shown on the first one (15 minutes), typed or scanned |
| Everything lost | The recovery key, or the passkey that holds it |
| Something deleted by mistake | One of the daily copies (30 days) |
| The server lost everything | The device's own copy; the instructor's export (`npm run pal -- export`) |

**Locked.** Each record is sealed with its own random key. That key is stored only wrapped: by each device's pass, by a
pairing code, by the recovery key. There is no master key and nothing in the environment that could open one. A completion record handed in
on the LMS has the student's name; nothing on the server does.

`SERVER_COPY = false` in `term.js` turns the whole site device-only, wording included. The API then takes no progress in
and gives none out; feedback goes on.

**What is sent without saying whose it is**, all of it from `outbox.js`, where it waits until the server has it:

- *Feedback* and reports about a question (`report.js` → `server/feedback.js`).
- *Class totals* (`stats.js` → `server/stats.js`): the first time a student finishes a week, their answers are added to
  counts. Not from a device that keeps everything to itself. The instructor sees a number only once it rests on ten students.

Visits are counted by `count.js`: the page's address and nothing else, and not if the browser asks sites not to track.

## What the student does

A **sitting** (`doc.open`) is one pass through a list of questions: a week, a review session or a practice test. It lives in
the document like everything else, so it survives a reload and moves between devices. `sitting.js` reads it; `quiz.js` is
the one engine that shows it. A page can have several unfinished ones: a week begun on the phone, and again on a laptop that
hadn't heard of that yet. They are read as one, so that no answer is given twice, and when every question has one the
result goes on record, on whichever device finds that out.

- **Week**: every question once, then a second try at each one missed. Counts as complete at `GOAL` (70%) or better on
  first tries; the best score is kept. First time in the bank's order, after that mixed.
- **Review**: a missed question comes due after 1, 3 and 7 days, a question right the first time once after 7. Reviews that would
  land after the test move to the days before it.
- **Practice test**: 20 questions, results at the end.
- **Completion record** (`completion.js`): text the student pastes into the LMS once per test. Its codes are computed from
  the document and the name when it is shown; nothing about it is stored. Tamper-evident, not proof.

## Pages

| Address | Template, script | |
|---|---|---|
| `/` | `index.njk`, `home.js` | Practice: what to do next, all weeks |
| `/week-N/` | `week.njk`, `week.js` | one per published week |
| `/review/` | `review.njk`, `review.js` | what is due, and the study guide |
| `/practice-test/#test-1` | `practice-test.njk`, `practice-test.js` | |
| `/progress/#test-1` | `progress.njk`, `progress.js` | status, completion record, results |
| `/settings/` | `settings.njk`, `settings.js` | `#saving`, `#key`, devices, name, copies, delete |
| `/connect/#CODE` | `connect.njk`, `connect.js` | open progress here with a code, key or passkey |
| `/feedback/?question=ID` | `feedback.njk`, `feedback.js` | |
| `/help/`, `/privacy/`, `/accessibility/` | `page.js` | |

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

Templates know `term` (`src/_data/term.js`), `site`, `bank` and `build`. What can be in the HTML is in the HTML, so that the
page reads sensibly before its script runs; the script fills in the student's part.

A page's script:

```js
import { ready, started, store } from './app.js';
await ready;              // resolves once it is known what this student has done
draw();
store.subscribe(draw);    // another tab, another device, an answer from the server
started();                // drawn; without this, boot.js says after 12 s that the page is stuck
```

`draw()` is called often. It must not take the focus, a selection or half-typed text away: change only what is different.

### Modules

| Module | For |
|---|---|
| `term.js` | everything that changes per semester. Free of dependencies; also used by the build, the API and the scripts |
| `doc.js`, `store.js`, `sync.js` | see above |
| `app.js` | the page's `store` and `sync`, `ready`, `started`, the header's lamp, `notice()`, `openWeeks()`, `dueNow()`, `lampText()`, `savedLine()`, `keepOpenWhile()`, `afterSwitchGoTo()`, and reloading into a newer build |
| `quiz.js` | `createQuiz()`: the engine |
| `question.js` | the parts a question is drawn from; `lookBackAt()` for one to look back at |
| `sitting.js`, `status.js` | pure: where a student is in a sitting; how they stand with a week and a test, what to do next |
| `sheet.js` | the answer sheet |
| `outbox.js`, `report.js`, `stats.js`, `count.js` | what is sent without a name: see above |
| `completion.js` | the completion record and its codes |
| `dom.js`, `words.js`, `browser.js` | building elements, wording numbers and dates, what kind of browser this is |
| `bank/index.js`, `bank/all.js` | made by the build: `[{ week, title, draft, ids }]`, and the same with all questions |

Text goes into a page with `h()` and `fill()`, as text, never as HTML. The security policy allows no inline scripts or styles.

### Look

An exam paper. `base.css` has the tokens and the shared parts (buttons, forms, `.notice`, `.panel`, `.rows`, tables,
`details.more`); a page's own file only what is its own. Colors only through tokens, so that both themes hold
(`contrast.test.js`). One ink blue for what can be pressed, green and red for right and wrong, amber for the eye alone.
Nothing smaller than 14px, controls at least 48px tall, works at 320px and with text at 200%.

## Build and updates

Scripts and styles live under `/assets/<stamp>/`, where the stamp is a fingerprint of the whole site. A page can only load
the scripts it was built with. (In the fall a new page once ran old scripts, and completions went unsigned.)

The service worker (`src/sw.js`) stores a whole build when a student first visits. Pages come from the network if it answers
within 3.5 seconds, else from the store. It never touches `/api/`. When a new build has been stored, open pages reload at
a moment when nobody is in the middle of something.

A week with `published: false` is not in the build at all; `npm run dev -- --drafts` and deploy previews show it.

## API

`createApi()` in `server/api.js`: a `Request` in, a `Response` out, with storage and clock handed in. The same code runs
on the host (`netlify/functions/api.mjs`), in `npm run dev` and in the tests. All routes are `POST /api/<name>` with JSON, except
`GET /api/health`.

| Route | |
|---|---|
| `sync` | send the document, get the merged one back; the first one makes the record |
| `pair`, `join` | show a code; connect with a code or a recovery key |
| `key` | make or show the recovery key |
| `leave`, `erase`, `copies` | disconnect, delete, look at earlier copies |
| `feedback`, `stats` | anonymous: no pass, no cookie is looked at |
| `admin/…` | behind `PAL_ADMIN_TOKEN`; `npm run pal` |

Storage is any four functions (`get`, `set` with compare-and-swap, `delete`, `list`): `store-memory.js` for tests and
development, `store-blobs.js` on the host.

## Tests

`npm test` (Vitest) runs in seconds. `tests/unit/server-chaos.test.js` and `sync-chaos.test.js` play whole semesters with
devices that lose storage, requests that fail halfway and hosts that forget; they fail if anything a student was told is
saved goes missing. `npm run e2e` does the same with real browsers (Chromium, WebKit, Firefox) against the built site and
the real API.
