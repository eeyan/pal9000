# PAL 9000

Practice questions for CIS 9000: IT Strategy, a graduate course at Baruch College. PAL stands for Practice And Learn.
The site is at [pal9000.netlify.app](https://pal9000.netlify.app).

Each week has about a dozen questions, most of them about a case. After each answer, students see why it is right or
wrong. A question they miss comes back after 1, 3 and 7 days. Two weeks before a test there is a practice test, and
before the test students submit a completion record on the course site. It works on a phone, without a connection, and
without an account.

Two promises shape how it is built:

1. **Students keep their work.** It is saved on the device at once, and online a few seconds later. If the device is
   lost or the browser cleared, the student's recovery key or another device of theirs brings it back.
2. **The server can't say whose work it has.** There are no names, no email addresses and no accounts. What it keeps is
   locked, and only a student's own devices or recovery key can open it.

The questions come from **Groundwork**: a language model writes candidates from the week's readings, automatic checks
and a second reader go over them, and the instructor accepts, edits or rejects each one.
[docs/EVAL-LOG.md](docs/EVAL-LOG.md) has the results for every version of the prompt.

## Run it

You need Node 22 or newer.

```sh
npm ci --ignore-scripts
npm run dev
```

That is the site with its API, on http://localhost:8080. `npm run dev -- --drafts` also shows the weeks that aren't
published yet.

`npm test` takes seconds. `npm run e2e` plays students in three browsers, which `npx playwright install` gets.

## Where things are

| | |
|---|---|
| `src/` | The pages (Eleventy), and in `src/assets/js/` the scripts, which go to the browser as they are |
| `src/assets/js/term.js` | Everything that changes from one semester to the next: name, weeks, tests, dates |
| `server/`, `netlify/functions/` | The API, and how the host runs it |
| `content/questions/` | The questions, a file for each week |
| `scripts/` | The commands below |
| `docs/RUNBOOK.md` | How to run a semester, week by week, and what to do when something goes wrong |
| `docs/ARCHITECTURE.md` | How it is put together, and why |
| `docs/PRIVACY-FACTS.md` | What makes each sentence on the Privacy page true |
| `docs/SPEC.md` | The plan it was started with, and what became of it |

For the instructor:

| | |
|---|---|
| `npm run new-term -- FA2027` | Sets the files up for the next semester |
| `npm run digest -- 4` | The evening before class: what was hard in week 4, and what students wrote |
| `npm run verify -- <zip>` | Checks the completion records, and fills in the gradebook |
| `npm run pal` | Looks after what the site stores: is it well, how much is it used, save a copy, put it back |
| `.claude/skills/question-pipeline` | From the readings to new questions |

## Deploying

Netlify builds the site again only when the last commit on `main` has `[deploy]` in its first line. Every pull request
gets a preview, with a storage of its own. `digest` and `pal` need the site's `PAL_ADMIN_TOKEN`: it is set at the host,
and in your terminal.

## License

The code is under the [MIT license](LICENSE). The questions in `content/` are not: all rights reserved, see
[content/LICENSE](content/LICENSE). If you teach a course and would like to use them, get in touch.
