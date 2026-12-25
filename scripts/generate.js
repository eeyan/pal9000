// Writes a week's candidate questions from its course materials, for the
// instructor to choose from.
//
// Usage:   node scripts/generate.js <week-number> [how-many] [--force]     (20 if you don't say)
// Input:   content/sources/week-NN/  .md and .txt are read as text, .pdf is sent as it is.
//          .vtt and .srt are class transcripts (Zoom cloud recording → "audio
//          transcript"): put the class date in the name, as in class-2026-09-01.vtt.
//          .pptx doesn't work, so export the deck to PDF first.
// Output:  content/questions/week-NN.candidates.yaml, with status: candidate on
//          every question. What to do with it is printed at the end.
//
// Runs on the instructor's machine only (needs ANTHROPIC_API_KEY or an
// `ant auth login` profile), never in CI. See docs/SPEC.md.
//
// The questions can also be written in a Claude Code session, which needs no key:
// it follows SYSTEM below, and TRANSCRIPT_RULES when there is a transcript, and
// scripts/build-candidates.js turns what it wrote into the same file.

import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import * as yaml from 'js-yaml';
import { TRANSCRIPT_FILE_RE, transcriptToText, dateFromFilename } from '../src/lib/transcript.js';
import { buildCandidatesDoc, describeBatch } from '../src/lib/candidates.js';

// Goes up whenever SYSTEM or TRANSCRIPT_RULES changes: docs/EVAL-LOG.md compares
// the versions by how many of their questions the instructor kept.
const PROMPT_VERSION = 'gen-v5';
// Not pinned: the model is a per-batch choice, recorded in the candidates file
// and in EVAL-LOG next to promptVersion. Override with PAL_MODEL=<id>.
const MODEL = process.env.PAL_MODEL ?? 'claude-fable-5-2';
const MAX_COUNT = 40;
// The API takes requests of up to 128 MB and 600 PDF pages.
const MAX_PAYLOAD_BYTES = 120_000_000;
// Thinking counts towards the answer's limit too. This is the model's maximum.
const MAX_TOKENS = 128_000;
// Below the 500k input tokens a minute that the Start tier allows for Fable.
const MAX_INPUT_TOKENS = 450_000;

function die(msg) {
  console.error(msg);
  process.exit(1);
}

const args = process.argv.slice(2).filter((a) => a !== '--force');
const force = process.argv.includes('--force');
const week = Number(args[0]);
const count = Number(args[1] ?? 20);
if (!Number.isInteger(week) || week < 1) {
  die('Usage: node scripts/generate.js <week-number> [how-many] [--force]');
}
if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
  die(`The number of questions must be between 1 and ${MAX_COUNT} (got "${args[1]}").`);
}

if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
  // `ant auth login` profiles also work — only hard-fail with guidance if the
  // SDK can't find anything at request time; warn here so the fix is obvious.
  console.error('Note: no ANTHROPIC_API_KEY set — relying on an `ant auth login` profile if one exists.');
}

const ww = String(week).padStart(2, '0');
const sourceDir = join('content/sources', `week-${ww}`);
const outPath = join('content/questions', `week-${ww}.candidates.yaml`);

if (existsSync(outPath) && !force) {
  die(`${outPath} already exists and may hold decisions that aren't in the bank yet.\nPromote them first, or run this again with --force to overwrite the file.`);
}
if (!existsSync(sourceDir)) {
  die(`No source material at ${sourceDir}/ — drop this week's slides (as PDF), readings, and notes there first.`);
}

const sourceBlocks = [];
const sourceNames = [];
let hasTranscript = false;
let payloadBytes = 0;
for (const file of readdirSync(sourceDir).sort()) {
  const path = join(sourceDir, file);
  if (/\.(md|txt)$/i.test(file)) {
    const text = readFileSync(path, 'utf8');
    sourceBlocks.push({ type: 'text', text: `<source doc="${file}">\n${text}\n</source>` });
    sourceNames.push(file);
    payloadBytes += text.length;
  } else if (TRANSCRIPT_FILE_RE.test(file)) {
    const text = transcriptToText(readFileSync(path, 'utf8'));
    const date = dateFromFilename(file);
    sourceBlocks.push({ type: 'text', text: `<source doc="${file}" kind="class-transcript"${date ? ` date="${date}"` : ''}>\n${text}\n</source>` });
    sourceNames.push(file);
    hasTranscript = true;
    payloadBytes += text.length;
  } else if (/\.pdf$/i.test(file)) {
    const bytes = readFileSync(path);
    sourceBlocks.push({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') },
      title: file,
    });
    sourceNames.push(file);
    payloadBytes += Math.ceil(bytes.length * 4 / 3);
  } else if (/\.pptx?$/i.test(file)) {
    console.error(`Skipping ${file} — export PPTX decks to PDF first (File → Export → PDF).`);
  }
}
if (sourceBlocks.length === 0) {
  die(`No usable sources in ${sourceDir}/ (need .md, .txt, .pdf, or a .vtt/.srt transcript).`);
}
if (payloadBytes > MAX_PAYLOAD_BYTES) {
  die(`Sources total ~${Math.round(payloadBytes / 1024 / 1024)} MB — over the request limit. Split the week into smaller runs or compress the PDFs.`);
}

const SYSTEM = `You write practice questions for CIS 9000 (IT Strategy), an MBA course at Baruch College. The students are working adults who practice on their phones, many of them in a second language. Their tests ask them to use the course's ideas on cases. The instructor reads every question you write and keeps only those that are worth a student's time.

What to ask
- Use only the materials provided, never outside knowledge, and leave out any document marked optional. Every question cites the document and the place it rests on. If you can't cite it, don't write it. Use your own words and never copy a sentence.
- The answer is an idea, a decision or a diagnosis that a student can use on a case they have never seen. It is never a name, a date, a figure to remember, a code, a format, a place in a list, or who said something. The instructor rejects more questions for this than for all other reasons together.
- One question for each idea. A second one on the same idea needs another source and asks something else.
- Cover every source in proportion to its weight in the week, including the last part of a long deck.
- Connect two sources where it comes naturally, such as a textbook framework used on the week's case. Cite both, and put the framework's own terms in the answers. If the framework doesn't really fit the case, keep the two apart.
- About 70% are scenario-mcq (a short situation that calls for a decision or a diagnosis) and 30% definitional.

The question (stem)
- Tell the situation first, then end with one direct question of at most 20 words. The page sets that last sentence in bold, so it has to make sense without the rest: say who or what it is about.
- Ask "What should the COO change?" or "Which component is failing?", never "Which statement is true?" or "Which reasoning applies?".
- Name the source in the situation: the book and its chapter, the article and its author, or the news event. Credit each claim to the person who makes it in the source.
- About a named company or person, tell only what the source tells. An invented situation has a firm without a name, or starts with "Suppose".
- If a term has several meanings, say whose meaning you are testing ("digital transformation as Chapter 1 defines it").
- Give every fact a student needs to rule out each wrong answer, including the facts of a news story, and leave out the rest.
- Don't define, paraphrase or hint at the right answer. None of its telling words may be in the question, unless a wrong answer has the word too.
- Write plainly: common words, sentences under 25 words, no idioms. Spell out an abbreviation once: "enterprise resource planning (ERP)".

The four answers (options)
- All four have the same grammatical form and about the same length. The right one is not the longest, the shortest, the only careful one or the only one that gives a reason.
- Exactly one can be defended. Check the arithmetic. If the source gives several true reasons, ask for the one that this situation singles out.
- Each wrong answer is a real claim or term with its own place in the materials. It tempts someone who half understood the idea, and it is wrong because of the idea, not because of a small detail.
- No wrong answer is the opposite of the right one, is ruled out by the question itself, or says "none" or "nothing".
- The right answer claims no more than the source does.
- If the answers are the terms of a framework, give the terms alone. A definition next to each one would give the answer away.

The feedback
- For the right answer, explain the principle in two or three sentences.
- For a wrong answer, say which misunderstanding leads to it and why it doesn't fit here. "The source doesn't say this" is not an explanation.
- Every number, name and order of events comes from the source, with the source's own caution ("more than $1,200", not "$1,200"). Never give a cause that the source doesn't give.

The reflection question (selfExplainPrompt)
- One or two sentences that connect the idea to a second concept of the course. Name that concept and the reading it comes from.

Later terms use these questions again
- No week numbers, class dates or slide numbers, no "in class", "recently" or "this week", and nothing about the instructor or the students.
- Never refer to an answer, or to the choices in a case, by letter or by position. The page mixes the answers.
- dated is null, unless the question depends on a current event, on this term's syllabus or on one edition of something that changes. Then it says on what, in one short sentence.

Where it comes from
- sourceLoc is the exact place (pages, slide numbers or a heading), for the instructor. With two sources, give both places.
- sourceLabel is what students see, written as on a reading list: 'The Adventures of an IT Leader, chapter 6', 'Ross and Weill, "Six IT Decisions Your IT People Shouldn't Make" (Harvard Business Review, 2002)' or 'Class slides for textbook chapter 7 (Piccoli and Pigni)'. No file names. Put a semicolon between two sources.`;

// A question that rests only on what was said in class can't be checked by the
// next class, or by anyone who wasn't there.
const TRANSCRIPT_RULES = `

Sources marked kind="class-transcript" are automatic transcripts of class sessions. The date attribute is the date of the class.
- They show what the class spent its time on: write more of the questions about those ideas.
- The right answer still rests on a slide or a reading, and sourceDoc is that document. Leave out what was only said in class.
- An example from class may become the situation. Tell it without saying that it came from class, and add "example from class <date>" to sourceLoc.
- Never name, quote or describe a student, and never use a story that a student told.
- Ignore logistics, grading and small talk.
- Automatic transcripts have mistakes. Spell terms as the slides and readings do, and skip what you can't make out.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'stem', 'options', 'answer', 'feedbackCorrect', 'distractorFeedback', 'selfExplainPrompt', 'sourceDoc', 'sourceLoc', 'sourceLabel', 'dated'],
        properties: {
          type: { type: 'string', enum: ['scenario-mcq', 'definitional'] },
          stem: { type: 'string' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'key'],
              properties: { text: { type: 'string' }, key: { type: 'string', enum: ['A', 'B', 'C', 'D'] } },
            },
          },
          answer: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
          feedbackCorrect: { type: 'string' },
          distractorFeedback: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'key'],
              properties: { text: { type: 'string' }, key: { type: 'string', enum: ['A', 'B', 'C', 'D'] } },
            },
          },
          selfExplainPrompt: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          sourceDoc: { type: 'string' },
          sourceLoc: { type: 'string' },
          sourceLabel: { type: 'string' },
          dated: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
    },
  },
};

// Post-parse validation and the YAML shape live in src/lib/candidates.js,
// shared with scripts/build-candidates.js (the in-session path).

const client = new Anthropic();

const request = {
  model: MODEL,
  thinking: { type: 'adaptive' },
  system: SYSTEM + (hasTranscript ? TRANSCRIPT_RULES : ''),
  output_config: { format: { type: 'json_schema', schema: SCHEMA } },
  messages: [
    {
      role: 'user',
      content: [
        ...sourceBlocks,
        {
          type: 'text',
          text: `Write exactly ${count} questions for week ${week} from these materials. sourceDoc must be one of: ${sourceNames.join(', ')}.`,
        },
      ],
    },
  ],
};

// Free. A PDF's tokens depend on its pages and text, not on its size in bytes.
const { input_tokens: inputTokens } = await client.messages.countTokens(request);
if (inputTokens > MAX_INPUT_TOKENS) {
  die(`The sources come to ${Math.round(inputTokens / 1000)}k tokens, over the ${MAX_INPUT_TOKENS / 1000}k limit. Split the week into smaller runs.`);
}
console.log(`Asking for ${count} candidates for week ${week} from: ${sourceNames.join(', ')} (${Math.round(inputTokens / 1000)}k input tokens)`);

const message = await client.messages.stream({ ...request, max_tokens: MAX_TOKENS }).finalMessage();

if (message.stop_reason === 'refusal') {
  const { category, explanation } = message.stop_details ?? {};
  die(`The model declined this request (${category ?? 'no category given'}). ${explanation ?? ''}\nThe same model usually declines it again. Try another one with PAL_MODEL=<id>, or leave out the source it objects to.`);
}
if (message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded') {
  die(`The answer was cut off (${message.stop_reason}) and can't be used. Ask for fewer than ${count} questions, or split the sources across runs.`);
}
if (message.stop_reason !== 'end_turn') {
  die(`The model stopped before it was done (${message.stop_reason}), so its answer can't be used. Try again.`);
}

const { questions } = JSON.parse(message.content.find((b) => b.type === 'text').text);
const doc = buildCandidatesDoc({ week, questions, promptVersion: PROMPT_VERSION, model: MODEL, sourceNames });
writeFileSync(outPath, yaml.dump(doc, { lineWidth: 100 }));
console.log(`Output tokens used: ${message.usage.output_tokens}`);
console.log(describeBatch(doc, outPath));
