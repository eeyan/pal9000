# EVAL-LOG

Accept/reject stats per prompt version for the PAL 9000 question bank. This is
the artifact: it measures how a given generation prompt performs against
curation, batch by batch.

Accept rate = accepted / generated. Reject reasons use the SPEC vocabulary:
`hallucination`, `leakage`, `trivia`, `ambiguous`, `duplicate`.

## sample-v0 — hand-authored baseline (2026-07-26)

| Date | promptVersion | Week | Generated | Accepted | Rejected | Accept rate | Reject reasons |
|---|---|---|---|---|---|---|---|
| 2026-07-26 | sample-v0 (hand-authored) | 1 — IT Strategy & Alignment | 11 | 10 | 1 | 91% | leakage ×1 |
| 2026-07-26 | sample-v0 (hand-authored) | 2 — IT Spend: Run vs. Change | 11 | 10 | 1 | 91% | trivia ×1 |
| 2026-07-26 | sample-v0 (hand-authored) | 3 — Build vs. Buy vs. SaaS | 11 | 10 | 1 | 91% | ambiguous ×1 |
| **Total** | sample-v0 | 1–3 | **33** | **30** | **3** | **91%** | leakage ×1, trivia ×1, ambiguous ×1 |

Note: sample-v0 is hand-authored baseline content — it defines the target
schema, quality bar, and curation-file format, so its ~91% accept rate is not a
measure of any generation prompt. The one rejection per week is an intentional
worked example of each reject reason. The first real Claude-generated batch will
be logged as **gen-v1**, where the accept rate becomes a genuine signal (the SPEC
plans over-generating ~3x and expecting ~2/3 rejects, so gen-v1's rate is
expected to start far below this baseline).

From gen-v1 on, rows also carry a **Model** column (the model is not pinned —
see SPEC). Week 1 of Fall 2026 was generated in an interactive Claude Code
session on Claude Fable 5.1 rather than via `npm run generate`; the row is
logged the same way from the candidates file.

## gen-v1

| Date | promptVersion | Model | Week | Generated | Accepted | Rejected | Accept rate | Reject reasons |
|---|---|---|---|---|---|---|---|---|
| 2026-09-08 | gen-v1 | claude-fable-5-1 | 1 | 30 | 25 | 5 | 83% | ambiguous ×3, leakage ×1, trivia ×1 |

Week 1 notes (gen-v1, in-session): the 83% accept rate is per generated candidate; only 12 of the 25
accepted were promoted after a duplicate-topic trim, so the effective yield was 12/30. Two batch-level
defects to fix in gen-v2: (1) the correct option was the longest option in 28 of 30 candidates — a
length-balancing edit pass on 22 questions brought it to 1 of 25, and the prompt should demand parallel
option lengths; (2) stems of the form "which reasoning best matches/applies…" with yes/no option sets
were rejected as ambiguous (c05, c06) — stems should ask a direct question that has a decision as its
answer. Independent curator and generator reviews agreed on 20 of 30 statuses; the generator's own
review was the more lenient one. The curator singled out the cross-source question (a real incident
diagnosed with the textbook's four-component model) as the best item — generate these when natural.

## gen-v2

| Date | promptVersion | Model | Week | Generated | Accepted | Rejected | Accept rate | Reject reasons |
|---|---|---|---|---|---|---|---|---|
| 2026-09-11 | gen-v2 | claude-fable-5-1 | 2 | 30 | 23 | 7 | 77% | trivia ×6, hallucination ×1 |

Week 2 notes (gen-v2, in-session): 23 of 30 kept, 15 promoted (yield 15/30, up from 12/30). The batch
was reviewed twice — by the curator on the review page and by a fresh-context model reviewer that had not
seen the batch being written — and the two agreed on keep-vs-reject for 24 of 30 and on exact status for
14 of 30; the disagreements were resolved in discussion (three trivia calls went the curator's way, one
hallucination the reviewer's). gen-v2's parallelism rule worked: the correct option was the longest in 2 of
30, both by term length. New defects for gen-v3: (1) 8 of 30 stems said "the chapter" / "the essay" or used
bare acronyms (TPS/DSS/EIS, ERP, CRM) — the prompt now requires naming the source and expanding acronyms;
(2) "reversal distractors" — option sets made of one source claim plus three negations of it, answerable
from the direction of the author's thesis alone (c15, c20, c23, c28, c30) — distractors must now be real
source claims that don't fit the scenario; (3) coverage skew — five Carr items, one on the back half of the
slide deck — the prompt now asks for proportional coverage; (4) one hallucination (c30) misread the news
source. Process changes from this batch: `scripts/build-candidates.js` makes the in-session path a command,
`scripts/diff-decisions.js` compares two reviews, and the review page now shows lint warnings per question.


## gen-v3

| Date | promptVersion | Model | Week | Generated | Accepted | Rejected | Accept rate | Reject reasons |
|---|---|---|---|---|---|---|---|---|
| 2026-09-21 | gen-v3 | claude-opus-5[1m] | 3 | 30 | 29 | 1 | 97% | trivia ×1 |

Week 3 notes (gen-v3, in-session): 29 of 30 kept by the curator, 15 promoted, capped at 15 and split
about evenly across the four sources (textbook chapters 7–8, *The Adventures of an IT Leader* chapters 2–3,
the FreshDirect case, the Netflix article). The batch was written in a session running Opus 5, then re-checked
on Fable 5.1 before curation (one factual slip in a stem, four answer leaks, three unsupported feedback
lines fixed). The 97% accept rate overstates quality: the fresh-context reviewer kept 21 of 30 and wanted
edits on 15 of those; the two reviews agreed on keep-vs-reject for 20 of 30 and on exact status for 6 of 30.
gen-v3's rules held where lint can see them — zero lint warnings, every stem named its source, no bare
acronyms, coverage proportional. What lint cannot see, for gen-v4: (1) **shortest-option tell** — the
"correct must not be longest" rule overcorrected, and the correct option was the shortest in 14 of 30; the
correct option should sit mid-pack, and lint should warn on shortest as well as longest; (2) **stem-to-key
word echo** — five stems carried the distinctive word of the keyed option (warehouses → logistics, new
carriers → new entrants); (3) **self-defining options** — option sets that restate a framework's cell
definitions let the scenario be pattern-matched without knowing the framework; options should be the bare
terms; (4) **feedback drift** — feedback lines asserting links the source does not make ("precisely
because…"), or describing the reverse of the distractor they belong to; feedback needs the same grounding
check as the stem; (5) reversal distractors survived in two items despite the gen-v3 rule — replace with
true source claims that do not answer the question. Source prep: exhibits in the IT Leader ebook and
several slide figures are images, invisible to text extraction; they were transcribed or viewed by hand.

## gen-v4

| Date | promptVersion | Model | Week | Generated | Accepted | Rejected | Accept rate | Reject reasons |
|---|---|---|---|---|---|---|---|---|
| 2026-09-26 | gen-v4 | claude-opus-5-5 | 4 | 30 | 26 | 4 | 87% | trivia ×4 |
| 2026-09-30 | gen-v4 | claude-opus-5-5 | 5 | 30 | 25 | 5 | 83% | trivia ×4, ambiguous ×1 |
| 2026-10-27 | gen-v4 | claude-opus-5-5 | 6 | 30 | 24 | 6 | 80% | trivia ×6 |
| 2026-11-01 | gen-v4 | claude-opus-5-5 | 7 | 31 | 26 | 5 | 84% | trivia ×4, ambiguous ×1 |
| 2026-11-06 | gen-v4 | claude-opus-5-5 | 8 | 28 | 25 | 3 | 89% | trivia ×3 |
| 2026-11-13 | gen-v4 | claude-fable-5-2 | 9 | 31 | 26 | 5 | 84% | unspecified ×3, trivia ×2 |
| 2026-11-18 | gen-v4 | claude-fable-5-2 | 10 | 36 | 30 | 6 | 83% | unspecified ×5, trivia ×1 |
| 2026-11-25 | gen-v4 | claude-fable-5-2 | 11 | 38 | 34 | 4 | 89% | unspecified ×3, trivia ×1 |

Week 4 notes (gen-v4, in-session on Opus 5.5): 26 of 30 kept by the curator, 15 promoted, split across
*The Adventures of an IT Leader* chapters 4–5 and the Zara case ("Rapid-Fire Fulfillment", HBR 2004), with
three cross-source items (Carr vs. Zara's handhelds, Competes→Qualifiers applied to Zara, IVK's 8% of sales
vs. Zara's 0.5%). gen-v4 fixed the Week 3 lint-visible tells: zero lint warnings, the correct option never
longest or shortest, keys 8/7/7/8. The fresh-context reviewer kept 29 of 30 but wanted edits on 9; the two
reviews agreed on keep-vs-reject for 24 of 30 and exact status for 15 of 30. The curator's four rejects
(all trivia) were items the reviewer accepted — two of them in its recommended 15 — so "trivia" is a
curator-side call the reviewer under-weights. What remains for gen-v5: (1) **filler distractors** — the
most common reviewer defect (5 items): wrong options whose feedback has to say "the source doesn't say",
i.e. plausible-sounding but sourceless; every distractor needs a source location of its own; (2) **invented
scenario facts for named cases** ("IVK's lending managers hope…"); hypotheticals must be framed as such;
(3) **attribution precision** — one stem credited a formula to the person who reworked it rather than the
CFO who brought it (curator catch). Source prep: chapter text now goes ebook → EPUB → pandoc by script;
retyping a chapter through model output was blocked by the API content filter on the first attempt.

Week 5 notes (gen-v4, in-session on Opus 5.5): first batch mined from a class transcript (9 of 30 items;
the recording was the only record of what was actually covered). The syllabus also assigned textbook
chapters 4–5, but class never discussed them and they weren't in the source folder, so none were
generated; aggregators were skipped because the instructor said they won't be tested. 25 of 30 kept, 15
promoted: *The Adventures of an IT Leader* ch. 6, Thompson's "The AWS IPO" and "The Bill Gates Line",
Yegge's platforms rant (read in class), and class/news items, several of them cross-source (S-Team green
statuses → the kid's remedy; Meta/Muse → Yegge on platforms; OpenAI's free Dot → the data flywheel).
The first draft still had correct-is-longest on 18 of 30; rebalanced to 0 before review, so gen-v4's
mid-length rule is not yet self-enforcing when authoring in-session. The fresh-context reviewer
accepted 20 and edited 10, with no rejects; the two reviews agreed on keep-vs-reject for 24 of 30. The
curator's five rejects were all items the reviewer kept (four trivia: the Highsmith phase-name item,
the AWS price-war question, the disclosure-rules item, the PR/FAQ format; one awkward framing), so
"trivia" remains the curator-side call the reviewer under-weights. Reviewer defects: stem-to-key echo
(2), filler distractors (2), a form tell, feedback overreach past the source's hedges (3), and
aggregator vocabulary leaking into distractors.

Week 6 notes (gen-v4, in-session on Opus 5.5): three sources — the Southwest Airlines Winter Meltdown
teaching case (ISEDJ 2024), Thompson's Stratechery interview with United CEO Scott Kirby (2026), and
*The Adventures of an IT Leader* ch. 7; textbook ch. 9 was covered briefly without slides and skipped, and
there was no class recording. 24 of 30 kept, and only 10 promoted (the instructor cut the weekly target
from 15): three case, three Kirby, four ch. 7, two of them cross-source (SkySolver customization vs. the
Cisco ERP success factors; IVK's kludges as technical debt). The first draft had correct-is-longest on 7
and shortest on 6 of 30, rebalanced to 0/0 before review — the in-session mid-length rule still needs a
measured pass. The fresh-context reviewer accepted 24 and edited 6, with no rejects; keep-vs-reject
agreement 24 of 30, exact status 19 of 30. All six curator rejects were trivia calls the reviewer kept
(the risk-vs-impact definition, the Burbank crew-phone scenario, signaling theory, delay codes, Starlink
timing, the NetiFects India pitch), the third week running that trivia is the curator-side call.
Reviewer defects: one stem-to-key cue, an inverted distractor, a reversal distractor, one set of
distortion distractors, and feedback that put words in Kirby's mouth ("customers come back"). One
reviewer note was overruled: it flagged a ch. 6 term (scope creep) as ungrounded because it saw only
this week's sources; prior-week concepts are fair distractors.

Week 7 notes (gen-v4, in-session on Opus 5.5): three sources — Ross and Weill's "Six IT Decisions Your
IT People Shouldn't Make" (HBR 2002), *The Adventures of an IT Leader* ch. 8–9, and the first ~30 pages
of Anthropic's S-1, used per the instructor as a worked example of IT-strategy decisions rather than a
source of detail questions; textbook ch. 6 and 10 were not covered and there was no class recording.
26 of 31 kept, 10 promoted: five Ross and Weill (five of the six decisions), three IVK (ch. 8–9), and
three Anthropic, all cross-source (multi-chip compute as a counter to supplier power from the ch. 8
five-forces slides, holding the customer contract to avoid channel conflict, the platform decision vs.
Yegge's dogfooding rule). The curator's c25 note re-keyed a compute-sourcing item to Porter's supplier
power. The fresh-context reviewer edited 22, rejected 4; it flagged reversal or invented distractors on
eight items, stem-to-key echo or self-eliminating stems on six, an anonymized named case (Hershey), and
one misattributed feedback line — all applied. Curator rejects were trivia again (four) plus one
ambiguous. Gap noted: no item covers the S-1's governance (PBC, Long-Term Benefit Trust).

Week 8 notes (gen-v4, in-session on Opus 5.5): four sources — *The Adventures of an IT Leader* ch. 10–11
(the security incident and the disclosure decision), Peter High's 2016 Forbes interview with Capital One
CIO Rob Alexander, the 2026-11-03 class transcript, and three news files (big tech earnings and AI capex
funding, Canva's restructure, the midterm data-center ballot results). The class opened with the
mid-semester review deck, which was deliberately not used as a source — its content is already in Weeks 1–7.
The news files record where in-class claims were wrong (Canva did not cite AI substitution; the "$2T, 5.8%"
Nasdaq figures were the Nasdaq 100 mid-month), and no item relies on them. 25 of 28 kept, 15 promoted:
four IT Leader, four Capital One (three cross-source: Ruben's competes vs. qualifiers, Chapter 2's
four components, Ross and Weill), four from class discussion, three news (all five-forces or Southwest-case
cross-source). Curator rejects were trivia ×3. The fresh-context reviewer rejected nothing but edited 14,
including three transcript-rule breaks (a student's point credited to the instructor, a student credited with
the instructor's example, and a self-explain prompt describing a student's family member), three stem-to-key
echoes, and five unhedged or overstated source details; all applied. The bank lint caught a positional
reference ("the third option") in one promoted feedback line.

Week 9 notes (gen-v4, in-session on Fable 5.2): five sources — the Chapter 11 deck (class slides, the
Palisade Dental Partners class case, and the textbook reference slides), *The Adventures of an IT Leader*
ch. 12–13, Wayner's "10 Reasons Software Projects Are Slower Than We Expect" (2019), and Thompson's "Mythos,
Muse, and the Opportunity Cost of Compute" (2026). There was no class recording, so no class-discussion
items. 26 of 31 kept, 15 promoted: nine deck (three on the Palisade case), two Wayner, two Thompson (one
cross-source with the deck's "AI just made everyone a builder" questions), one each from ch. 12 and ch. 13.
Curator rejects were trivia ×2 and three with no reason given (logged as "unspecified": the review page
used to drop a reasonless reject from the export; fixed this week). The fresh-context reviewer rejected
nothing and edited 8: three feedback lines that went past the slides, a wrong-week reference in a
self-explain prompt, a five-year cost compared against an up-front price, one trivia framing, and two
stem-to-key cues; the four that touched promoted items were applied. Keep-vs-reject agreement 26 of 31.

Week 10 notes (gen-v4, in-session on Fable 5.2): five sources — the Chapter 13 deck (class slides, the
Target discussion slides, and the reference slides), the Target Cyber Attack case (Columbia, 2021), *The
Adventures of an IT Leader* ch. 14–17, Drolet's "What does stolen data cost [per second]" (2018), and the
2026-11-17 class transcript. The opening news discussion was not used: no news files were supplied, the
claims were unchecked, and one item centred on a student's employer. The transcript carries one speaker
label for the whole room, so class items credit the instructor only where the passage is plainly the
instructor's. 30 of 36 kept, 15 promoted: five deck, four Target (two cross-source with the deck: zero trust
and the NIST Detect function), one Drolet, four IT Leader (one per chapter), one class discussion (the
ransom tabletop). Curator rejects were trivia ×1 and five with no reason given. The fresh-context reviewer
rejected nothing and edited 14, and this week its fixes were applied before the curator's pass rather than
after: seven feedback lines that went past the source or dropped a hedge, three stem-to-key cues, two
distractors that were not real claims from the chapter, an event invented for a named case, and one
distractor too close to the text. Keep-vs-reject agreement 30 of 36. The bank lint caught a positional
reference ("the first option", meaning the chapter's first proposal) in one promoted feedback line.

Week 11 notes (gen-v4, in-session on Fable 5.2): the AI-disclosure debate week, with no textbook deck. Sources
were four required readings (Schilke and Reimann, Walther, Leibowicz, Anthropic), the Meridian memo and
debate slides, Chapter 18 and the Epilogue of the IT Leader book, and the class transcript. Four optional
readings were in the folder, marked "Optional" in filename and header; no candidate was grounded in them.
34 of 38 kept, 15 promoted: four Schilke and Reimann, two each Walther, Leibowicz and Anthropic, one slide
takeaway, two class discussion (one cross-source with Walther), one Epilogue (cross-source with Chapter 18),
one news of the week (Nvidia board and succession; the two news items were added after the reviewer's pass
and had no independent review). Curator rejects were trivia ×1 and three with no reason given. The
fresh-context reviewer rejected nothing and edited 6 of 36, applied before the curator's pass: two stems
that gave the key away, two feedback lines that went past the source or merged two moments of the class,
one dropped hedge, and one self-explain prompt that retold a student's story. Keep-vs-reject agreement 32
of 38. The bank lint caught the case's policy names ("Option A", "Option B") in two promoted feedback lines,
where they read as answer letters once options shuffle; the promoted file uses the policy names (Proactive
Disclosure, Professional Discretion) instead. Rule for next time: never refer to a case's lettered options
by letter in feedback or self-explain prompts.

## Spring 2027: the fall bank, carried over (2026-12-24)

Model reviewers read all 152 fall questions as a student would meet them a term later, without the
sources. Their replacement texts were then read critically and applied one by one. No question was
generated and no fact was added. As the questions ran in the fall: git tag `fall-2026`.

| Week | Questions | Ready | To check first | Retired | `dated` |
|---|---|---|---|---|---|
| 1 | 12 | 9 | 3 | 0 | 3 |
| 2 | 15 | 15 | 0 | 0 | 0 |
| 3 | 15 | 15 | 0 | 0 | 0 |
| 4 | 15 | 15 | 0 | 0 | 0 |
| 5 | 15 | 11 | 3 | 1 | 2 |
| 6 | 10 | 10 | 0 | 0 | 3 |
| 7 | 10 | 10 | 0 | 0 | 3 |
| 8 | 15 | 11 | 3 | 1 | 2 |
| 9 | 15 | 15 | 0 | 0 | 2 |
| 10 | 15 | 13 | 1 | 1 | 2 |
| 11 | 15 | 10 | 4 | 1 | 4 |
| **Total** | **152** | **134** | **14** | **4** | **21** |

How the reviewers sorted them, by the prompt that wrote them:

| promptVersion | Questions | Good as they are | Need a refresh | Retire | Wording gives the answer away | Two answers can be right | Language too hard |
|---|---|---|---|---|---|---|---|
| gen-v1 | 12 | 9 | 3 | 0 | 0 | 0 | 3 |
| gen-v2 | 15 | 13 | 2 | 0 | 4 | 1 | 4 |
| gen-v3 | 15 | 15 | 0 | 0 | 4 | 1 | 7 |
| gen-v4 | 110 | 74 | 32 | 4 | 15 | 15 | 29 |

What this says about the prompts:

- **Class transcripts date a bank.** gen-v4 was the first to use them. Its questions named the class, the week
  or the instructor, and some had no other source than what was said that evening. 18 of the 152 fall questions
  pointed to a week by its number, and 25 mentioned the class, the instructor or a student.
- **The accept rate did not show it.** The curator kept 80 to 89% of gen-v4's candidates, and a third of those
  that shipped needed work a term later. A question can be right on the day and still not last.
- **Hints to the answer survived every version.** A program sees only the crudest ones. The lint's check for
  shared words finds 4 of the 23 that the reviewers found, because the others are paraphrases. The prompt and
  a reader have to do the rest.

What gen-v5 changes:

- **Worth asking.** No question whose answer is a name, a figure, a date, a code or a format: 33 of the 51
  rejects in the fall were trivia.
- **Built to be used again.** Nothing that points to a week, a date, a slide or the class. A transcript now
  shows what to weigh and gives examples, but the right answer rests on a slide or a reading. What still
  depends on the time says so in `dated`.
- **Wrong answers with a place of their own in the materials**, so that the feedback never has to say "the
  source doesn't say this".
- **No invented facts about named companies, and claims credited to whoever made them.** A term with several
  meanings comes with the one that is tested.
- **A source label for students** with every question, because the site now shows where an explanation comes from.
- **Plain language**, short sentences, and a question that can be read on its own.
- **20 candidates instead of 30 to 38.** At about 247 words each, the curator read up to 9,400 words a week to
  ship 10 to 15 questions.

The process changed with it: the lint (`src/lib/bank-lint.js`) runs on every batch before anyone reads it, and
the review page does not open while it finds an error. On the fall bank it reports 50 questions and no false
alarm. The second reviewer now fixes the batch and ranks it by what is worth asking, before the curator reads
it. A reject counts as trivia unless another reason is picked, because 11 of the last 15 had none.
