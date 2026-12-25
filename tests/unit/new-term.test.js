// Runs `npm run new-term` for real, in a small repo of its own: the site's term.js,
// filled in as at the end of a semester, and an invented question bank.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as yaml from 'js-yaml';
import { WEEK_FILE_RE } from '../../src/lib/bank.js';
import { semester } from '../../src/lib/semester.js';
import { unpublish } from '../../scripts/lib/new-term.js';

const ROOT = join(import.meta.dirname, '../..');
const TERM = 'src/assets/js/term.js';
const WEEK = (n) => `content/questions/week-0${n}.yaml`;

const VALUE = String.raw`(null|'[^']*')`;
function termFile({ opens, ...values }) {
  const real = readFileSync(join(ROOT, TERM), 'utf8').replace(/OPENS = \{[^}]*\}/, `OPENS = ${opens}`);
  return Object.entries(values).reduce((text, [name, value]) => text.replace(new RegExp(`\\b${name}: ${VALUE}`, 'g'), `${name}: ${value}`), real);
}
const ENDING = termFile({
  id: "'SP2031'",
  label: "'Spring 2031'",
  forgetAfter: "'2031-08-31'",
  testDate: "'2031-03-11'",
  testTime: "'18:05'",
  due: "'2031-03-14'",
  handInUrl: "'https://lms.example/assignment?id=7&course=9'",
  opens: "{\n  1: '2031-02-04T21:00', // after class\n}",
});

const question = (id, status, marks = '') => `  - id: ${id}
    status: ${status}
${marks}    stem: >
      A long story, folded by hand
      in the middle of a sentence. What now?
`;
const WEEK_1 = `week: 1
# Where it comes from
published: true   # since February 4
title: "IS vs. IT"
questions:
${question('w01-q01', 'accepted', '    dated: "Uses a price from 2030."\n')}${question('w01-q02', 'edited', '    check: >-\n      Is the company still\n      independent?\n')}`;
const WEEK_2 = `week: 2
title: Older than the published line
questions:
${question('w02-q01', 'accepted')}${question('w02-q02', 'rejected', '    dated: Retired anyway.\n')}`;
const WEEK_3 = `week: 3
published: false
title: Not finished
questions: []
`;

const env = {
  ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com',
};
let dir;
const git = (...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' });
const read = (path) => readFileSync(join(dir, path), 'utf8');
function put(path, text) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}
function newTerm(args, more = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/new-term.js', ...args], { cwd: dir, env: { ...env, ...more }, encoding: 'utf8' });
  return { status, said: stdout + stderr };
}
const nothingChanged = () => expect(git('status', '--porcelain')).toBe('');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pal9000-term-'));
  for (const file of ['package.json', 'scripts/new-term.js', 'scripts/lib/new-term.js', 'src/lib/bank.js', 'src/lib/semester.js']) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(dir, file));
  }
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
  put('.gitignore', 'node_modules\n');
  put(TERM, ENDING);
  [WEEK_1, WEEK_2, WEEK_3].forEach((text, i) => put(WEEK(i + 1), text));
  git('init', '--quiet', '--template=');
  git('add', '.');
  git('commit', '--quiet', '-m', 'A semester');
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('starting a semester', () => {
  beforeEach(() => { git('tag', 'spring-2031'); });

  it('leaves no date, link or opening time of the old one on the site, and changes nothing else in term.js', () => {
    expect(newTerm(['FA2031'])).toMatchObject({ status: 0 });
    expect(read(TERM)).toBe(termFile({
      id: "'FA2031'", label: "'Fall 2031'", forgetAfter: 'null', testDate: 'null', testTime: "'18:05'", due: 'null', handInUrl: 'null', opens: '{}',
    }));
  });

  it('starts with every week closed, and the questions as they were written', () => {
    newTerm(['FA2031']);
    expect(read(WEEK(1))).toBe(WEEK_1.replace('published: true ', 'published: false '));
    expect(read(WEEK(2))).toBe(WEEK_2.replace('week: 2\n', 'week: 2\npublished: false\n'));
    expect(read(WEEK(3))).toBe(WEEK_3);
  });

  it('puts in the day after which everything is deleted, and asks for it if it is left out', () => {
    expect(newTerm(['FA2031']).said).toContain('give forgetAfter a date');
    git('restore', '.');
    const { status, said } = newTerm(['FA2031', '--forget-after', '2032-02-03']);
    expect(status).toBe(0);
    expect(read(TERM)).toContain("  forgetAfter: '2032-02-03',\n");
    expect(said).not.toContain('forgetAfter');
  });

  // The server would delete everything that students save the night after.
  it.each(['2032-02-31', 'February 3', '2020-02-03', '2031-02-03', '2031-12-30', '2042-02-03'])('does not take %s for that day', (day) => {
    const { status, said } = newTerm(['FA2031', '--forget-after', day]);
    expect(status).toBe(1);
    expect(said).toContain(day);
    nothingChanged();
  });

  it('names the questions to look at before they are asked again, and why', () => {
    const { said } = newTerm(['FA2031']);
    expect(said).toContain('w01-q01\n     dated: Uses a price from 2030.');
    expect(said).toContain('w01-q02\n     check: Is the company still independent?');
    expect(said).not.toContain('w02-');
  });

  it('commits nothing, so that it can be looked over and taken back', () => {
    newTerm(['FA2031']);
    expect(git('log', '--oneline').trim().split('\n')).toHaveLength(1);
    git('restore', '.');
    expect(read(TERM)).toBe(ENDING);
  });

  it('only shows the changes with --dry-run, even when npm keeps that word for itself', () => {
    for (const { status, said } of [newTerm(['FA2031', '--dry-run']), newTerm(['FA2031'], { npm_config_dry_run: 'true' })]) {
      expect(status).toBe(0);
      expect(said).toContain("+   label: 'Fall 2031',");
      expect(said).toContain(`${WEEK(1)}\n  - published: true`);
      expect(said).not.toContain(WEEK(3));
      nothingChanged();
    }
  });

  it.each(['SP2031', 'WI2031', 'FA2030', 'FA31', 'Fall 2031'])('does not take %s for the next one', (id) => {
    expect(newTerm([id]).status).toBe(1);
    nothingChanged();
  });

  it('changes nothing when term.js is written in a way it would get wrong', () => {
    put(TERM, ENDING.replace("testDate: '2031-03-11'", "testDate: ['2031-03-11'][0]"));
    git('commit', '--quiet', '-am', 'Too clever');
    const { status, said } = newTerm(['FA2031']);
    expect(status).toBe(1);
    expect(said).toContain('SETS');
    nothingChanged();
  });
});

describe('before the old semester is safe', () => {
  it('stops until it is archived, and the command it prints does that', () => {
    const { status, said } = newTerm(['FA2031']);
    expect(status).toBe(1);
    nothingChanged();
    execFileSync('sh', ['-c', /git tag .*/.exec(said)[0]], { cwd: dir, env });
    expect(newTerm(['FA2031']).status).toBe(0);
  });

  it('stops while something is not committed, a new file included', () => {
    git('tag', 'spring-2031');
    put(WEEK(4), 'week: 4\n');
    const { status, said } = newTerm(['FA2031']);
    expect(status).toBe(1);
    expect(said).toContain('week-04.yaml');
    expect(read(TERM)).toBe(ENDING);
  });
});

it('puts the semesters of a year in the order they are taught', () => {
  const ids = ['FA2030', 'WI2031', 'SP2031', 'SU2031', 'FA2031', 'WI2032'];
  const places = ids.map((id) => semester(id).place);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(new Set(places).size).toBe(ids.length);
});

const bank = join(ROOT, 'content/questions');
it.each(readdirSync(bank).filter((f) => WEEK_FILE_RE.test(f)))('can close %s without touching a question', (file) => {
  const before = readFileSync(join(bank, file), 'utf8');
  const after = unpublish(before);
  expect(yaml.load(after)).toEqual({ ...yaml.load(before), published: false });
  expect(after.slice(after.indexOf('questions:'))).toBe(before.slice(before.indexOf('questions:')));
});
