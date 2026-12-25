#!/usr/bin/env node
// Makes the repo ready for the next semester.
//
//   npm run new-term -- FA2027
//       --forget-after 2028-02-03    the last day that progress is kept online
//       --dry-run                    shows what it would change
//
// The site then belongs to the new semester: its name, no test dates yet, no week
// open. What students did is kept by semester, so nothing of theirs has to be cleaned
// up.
//
// It only changes files here, and leaves the commit to you. The old semester needs
// a git tag first, because its dates are gone from the files afterwards. The steps
// before and after this one are in docs/RUNBOOK.md.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import * as yaml from 'js-yaml';
import { WEEK_FILE_RE } from '../src/lib/bank.js';
import { problemsWith, semester } from '../src/lib/semester.js';
import { changedLines, renewTerm, toLookAt, unpublish } from './lib/new-term.js';

const ROOT = join(import.meta.dirname, '..');
const TERM_FILE = 'src/assets/js/term.js';
const BANK = 'content/questions';

function stop(message) {
  console.error(message);
  process.exit(1);
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trimEnd();
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const load = (code) => import(`data:text/javascript,${encodeURIComponent(code)}`);

const { id, forgetAfter, dryRun } = readArgs();
const was = await load(read(TERM_FILE));
const now = semester(was.TERM.id);
const next = semester(id);
if (!next) stop(`${id} is not a semester. It should be WI, SP, SU or FA and a year, like FA2027.`);
if (next.place <= now.place) stop(`The files are set up for ${now.label}. The next semester has to be a later one than that.`);
const [wrongDay] = problemsWith({ TERM: { ...next, forgetAfter }, SETS: [], OPENS: {} });
if (wrongDay) stop(wrongDay.replace('forgetAfter', '--forget-after'));

const first = [uncommitted(), untagged()].filter(Boolean).join('\n\n');
if (first && !dryRun) stop(first);

const weekFiles = readdirSync(join(ROOT, BANK)).filter((f) => WEEK_FILE_RE.test(f)).sort().map((f) => `${BANK}/${f}`);
const changes = [await newTermFile(), ...weekFiles.map(newWeekFile)];

if (dryRun) {
  showChanges();
} else {
  for (const { file, after } of changes) writeFileSync(join(ROOT, file), after);
  showNextSteps();
}

function readArgs() {
  const usage = 'usage: npm run new-term -- FA2027 [--forget-after 2028-02-03] [--dry-run]';
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { 'forget-after': { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
    });
    // Without the two dashes in front, npm takes --dry-run for one of its own
    // options, and this is all that is left of it.
    const dryRun = values['dry-run'] || process.env.npm_config_dry_run === 'true';
    if (positionals.length === 1) return { id: positionals[0], forgetAfter: values['forget-after'] ?? null, dryRun };
  } catch (err) {
    stop(`${err.message}\n${usage}`);
  }
  return stop(usage);
}

// ---------- what has to be done first ----------

function uncommitted() {
  const files = git('status', '--porcelain');
  return files && `Commit these changes first. Otherwise they are missing from the archive of ${now.label}, and get mixed up with the changes made here.

${files}`;
}

// "tag" is part of the command because a branch may have the same name.
function untagged() {
  return !git('tag', '--list', now.tag) && `${now.label} is not archived yet. Give it a tag, so that its questions and dates can be found again:

  git tag -a ${now.tag} -m "${now.label} as it ran"
  git push origin tag ${now.tag}`;
}

// ---------- the changes ----------
// → { file, before, after }. The text is read again as code or data, to be sure
// that it says what it should and that nothing else is different.

async function newTermFile() {
  const before = read(TERM_FILE);
  const after = renewTerm(before, { ...next, forgetAfter });
  const wanted = {
    ...was,
    TERM: { ...was.TERM, id: next.id, label: next.label, forgetAfter },
    SETS: was.SETS.map((s) => ({ ...s, testDate: null, due: null, handInUrl: null })),
    OPENS: {},
  };
  const is = await load(after);
  const wrong = Object.keys(wanted).filter((name) => typeof is[name] !== 'function' && !isDeepStrictEqual(is[name], wanted[name]));
  if (wrong.length) {
    stop(`Nothing was changed: ${TERM_FILE} is written in a way this script can't handle (${wrong.join(', ')}).
Change it by hand: the new id and label, every date and link to null, and OPENS to {}.`);
  }
  return { file: TERM_FILE, before, after };
}

function newWeekFile(file) {
  const before = read(file);
  const after = unpublish(before);
  if (!isDeepStrictEqual(yaml.load(after), { ...yaml.load(before), published: false })) {
    stop(`Nothing was changed: ${file} is written in a way this script can't handle. Give it a line "published: false".`);
  }
  return { file, before, after };
}

// ---------- what is printed ----------

function showChanges() {
  if (first) console.log(`${first}\n\nAfter that, this is what would change:`);
  else console.log('This would change:');
  for (const { file, before, after } of changes) {
    const { gone, added } = changedLines(before, after);
    if (gone.length + added.length) console.log(['', file, ...gone.map((l) => `  - ${l}`), ...added.map((l) => `  + ${l}`)].join('\n'));
  }
}

function showNextSteps() {
  const marked = toLookAt(changes.slice(1).flatMap(({ after }) => yaml.load(after).questions ?? []));
  const steps = [
    !forgetAfter && `In ${TERM_FILE}, give forgetAfter a date: the last day that students' progress is kept online.
   About a month after grades are due is a good one. The privacy page promises it, and no week can be published without it.`,
    `In ${TERM_FILE}, check the weeks in SETS against the new syllabus. Then fill in, as soon as each is known:

${was.SETS.map((s) => `   ${s.test}: testDate, and testTime if it isn't ${s.testTime}`).join('\n')}
   due, only where the last day to submit is another day than the test
   handInUrl, once the assignment exists on ${was.TERM.lms}
   OPENS, only for weeks that should open by themselves`,
    marked.length > 0 && `In ${BANK}/, look at these ${marked.length} questions before their week opens. One with "check" stays off the site
   until the fact is looked up and the line is taken out. One with "dated" is tied to the time it was written.

${marked.map((q) => [`   ${q.id}`, ...['check', 'dated'].filter((k) => q[k]).map((k) => `     ${k}: ${q[k].trim()}`)].join('\n')).join('\n')}`,
    'Run npm test, and look at the changes with git diff. How to try them out and put them online is in docs/RUNBOOK.md.',
  ];
  console.log(`The files are set up for ${next.label}: no test dates, no week published. Nothing is committed. To undo it: git restore .

${steps.filter(Boolean).map((text, i) => `${i + 1}. ${text}`).join('\n\n')}`);
}
