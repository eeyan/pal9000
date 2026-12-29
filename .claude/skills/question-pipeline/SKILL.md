---
name: question-pipeline
description: PAL 9000 question pipeline — writing a week's candidate questions (gen-v5, through the API or in a session), the lint, a second reader who fixes the batch, the instructor's review page, curate, promote, the review of a week before it opens, and correcting or reusing questions that are already in the bank. Use when reviewing a week, or when generating, curating, promoting, editing or reusing any week's questions.
---

# From the readings to a week of questions

The bank is `content/questions/week-NN.yaml`. Weeks 1–11 have questions from Fall 2026, so a term usually needs only a few new ones a week.

1. **Sources** go into `content/sources/week-NN/`, which is never committed: PDF, Markdown or text, and class transcripts as `.vtt` or `.srt` with the date in the file name. `pdftotext` misses slides that are pictures, so look at those pages before writing.
2. **Write 20 candidates**, or fewer when the week needs only two or three new ones: the instructor reads about 250 words for each. Two ways, same result (`week-NN.candidates.yaml`):
   - Through the API: `node scripts/generate.js <week> [how-many]`.
   - In this session, without an API key: follow `SYSTEM` in `scripts/generate.js`, and `TRANSCRIPT_RULES` when there is a transcript. Read a transcript only as `node scripts/transcript.js <file>` prints it, which takes out the names of the students who speak. Write a JSON array of `{ type, stem, correct: { text, feedback }, distractors: [{ text, feedback } ×3], selfExplainPrompt, sourceDoc, sourceLoc, sourceLabel, dated }`, then run `node scripts/build-candidates.js <week> <file.json> --model <the model that wrote it>`.
3. **Fix what the lint found.** Both commands end with a list. The errors have to go (the review page doesn't open before that). A warning is a reason to look again, not always to change something.
4. **A second reader fixes the batch.** Start a subagent (`model: opus`) that hasn't seen the questions being written, and give it the candidates file, the sources and `SYSTEM`. It corrects the file itself instead of writing comments: wrong or overstated facts, a second answer that can be defended, wording that gives the answer away, wrong answers without a place in the sources. What can't be saved gets `status: "rejected: <reason>"`. What has to be looked up gets `check: "<what>"`. Then it puts the questions in order, the one most worth asking first, and leaves the ids as they are. The fall's reviewers let trivia through that the instructor rejected, so ask for each question what a student could do with the answer on another case.
5. **The instructor decides.** `node scripts/review.js <week>` builds the review page; its last lines say how to open it. A accepts, E asks for an edit (with a note), R rejects as trivia, 1–5 rejects for another reason. "Copy decisions", then `pbpaste | node scripts/curate.js <week>`. Never edit a decision by hand. Then do what the notes on the edited ones ask for.
6. **Into the bank.** `node scripts/promote.js <week> --add` puts the kept questions after those the week has. `--ids a,b,c` chooses which ones and their order. A new week needs `--title "…"`, in sentence case. `--force` replaces a week's questions, so never use it after students have started the week. Then `npx vitest run tests/unit/bank.test.js`.
7. **Log it.** `node scripts/eval-log.js <week>` adds the row to `docs/EVAL-LOG.md`. Write a few lines below the table: what the second reader fixed, what the instructor rejected and why, and a rule for next time if there is one. A new rule goes into `SYSTEM`, with a new `PROMPT_VERSION`.

`node scripts/diff-decisions.js <a.json> <b.json> [--merge out.json]` compares two people's decisions about one batch.

# What the fields in the bank mean

| Field | Meaning |
|---|---|
| `status` | `accepted` or `edited`. `rejected`, with a `note` that says why, is a retired question: it stays in the file so that its id isn't used again |
| `check` | A fact somebody has to look up in the source. The site leaves the question out until this line is deleted |
| `dated` | What ties the question to its time: an event, a syllabus, an edition. `npm run new-term` lists these |
| `source.label` | What students see under the explanation, as on the reading list. Two sources are joined with "; " |
| `source.doc`, `source.loc` | The file and the place in it, for us |

A week is on the site when its file says `published: true`. That is the instructor's decision, week by week.

# Reviewing a week before it opens

"Let's review week 5." The marked questions are settled here, each in its own week and not all at once before the semester.

1. Find the questions with `check` or `dated` in the week's file. Look up what can be looked up: in the source if it is on this machine, otherwise in a public copy or on an official page. Write down where it says so. Nothing found? Say that, and don't answer from memory.
2. Show the instructor each of them in full, right answer first, with what you found and one suggestion: keep it, this new wording, or retire it. "Keep it only if you will teach it again" is a question only the instructor can answer.
3. Do what was decided. Settled: delete the `check` line; a `dated` line stays. Retired: `status: rejected` and a `note`. Then `npx vitest run tests/unit/bank.test.js`.
4. New questions from this week's class go through the steps at the top. Finish both before the week opens.

Opening the week comes after that: `docs/RUNBOOK.md`, "Every week".

# Changing a question that is already in the bank

- Open the source first. If it isn't on this machine, don't change a fact: add `check`.
- A better wording keeps the id. A question that asks something else is a new question: retire the old one and add the new one.
- Read it once as the page shows it: the last sentence of the stem stands apart, in bold.
- While a week is open, don't move its answers to other letters. The class statistics are kept by letter.
- The repo is public: nothing about students goes into a question, a `note` or the log.

Checking what students submitted is another job: see the top of `scripts/verify.js`.
