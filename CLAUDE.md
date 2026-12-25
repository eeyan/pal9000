# PAL 9000

Practice questions for CIS 9000 (IT Strategy, Baruch): a set for each week, reviews of what was missed, a completion record
before each test. Students use it mostly on phones. Questions come from the Groundwork pipeline (generate, curate).

Read the one that fits before you change something:

- `docs/ARCHITECTURE.md`: how it works. The progress document, saving, pages and their scripts, API, build, tests
- `docs/RUNBOOK.md`: how Ian runs a semester, and what to do when something breaks
- `docs/PRIVACY-FACTS.md`: each claim of the Privacy page, with the code and the test that make it true
- `docs/SPEC.md`: what the site is for and what it is not. Below its first section it is history
- the `question-pipeline` skill: before generating, curating, promoting or correcting any question

# Two promises

A change that weakens one of these is wrong, however convenient:

1. **A student never loses work.** Progress lives in one document that only grows by `merge()`; "Saved" is shown only when
   the server has confirmed it. After a change to `doc.js`, `store.js`, `sync.js`, `sw.js` or `server/`, also run
   `CHAOS=5 npx vitest run tests/unit/sync-chaos.test.js tests/unit/server-chaos.test.js` and the browser scenarios
2. **The server can't say whose work it has.** No names, email addresses, accounts or addresses in logs. Whatever is sent
   must stay true to the Privacy page, so change `src/privacy.njk` and `docs/PRIVACY-FACTS.md` with it

# Commands

- `npm run dev -- --drafts`: the site with its API and every week, on http://localhost:8080
- `npx vitest run tests/unit/doc.test.js`: one file. `npm test`: everything, some seconds
- `npm run e2e`: scenarios in real browsers (`-- week --browser webkit` for some). They have to run outside the sandbox
- `npm run verify`, `digest`, `pal`, `new-term`: the instructor's tools (RUNBOOK). `digest` and `pal` need the admin token,
  which is ask-first

# Rules

- **Copy.** Plain, short, for students who may not be native speakers. Never on the site: grades, points or extra credit
  (what the practice is worth is said on Brightspace alone), the names of the hosting, counting or email services.
  The words are Practice, Week 3, Review, Practice test, Progress, completion record, recovery key
- **PAL's voice**, a friendly HAL ("Affirmative.", "I'm sorry. That's not it."), is for headlines, verdicts and labels.
  What to do stands next to it in plain words. Lost work, privacy and submitting are never a joke
- **The look** is opinionated on purpose: a console with one amber eye. The top of `base.css` says what each color and
  each kind of letter is for. Show Ian pictures before changing it
- **`src/assets/js/term.js`** has everything that changes per semester. No date, week number or semester anywhere else
- **Questions.** An `id` stays with its question for ever, and options don't move while a week is open: totals are kept by
  letter. Never edit a candidate's status by hand: `curate` writes it, and `eval-log` adds the batch to `docs/EVAL-LOG.md`
- **Never commit** anything from `content/sources/`, anything about a student, or `scripts/grading.local.json`. This
  repository is public
- **Codes on a completion record** make changes visible and prove nothing. Don't let a text claim more
- Vanilla JS modules without a bundler, vanilla CSS with the tokens in `base.css`, no autoformatter. No inline script or
  style: the security policy blocks it
- Comments say why, in plain words

# Gotchas

- Eleventy data files (`src/_data/*.js`) may only have a default export
- A question with a `check:` line is never built, not even in a preview: somebody has to look up that fact first
- The build stops when a date in `term.js` can't be right (`src/lib/semester.js`). Correct the date, not the check
- The service worker registers on localhost too. If an old build seems to be served, use another port
- In a page's script, `draw()` runs often. It must not take away the focus, a selection or half-typed text
- Changing the site's address or publishing a build from an earlier semester can cost students their progress: RUNBOOK,
  "Changing the address" and "When the site is down"

# Git and deploying

- Push finished work to `main` without asking; pushing never publishes. Only a commit with `[deploy]` in its subject does,
  and only when Ian asks for it
- A pull request gets a preview of its own, with storage of its own: `npm run e2e -- --url <preview>`
