// Runs the checker (scripts/verify.js) the way the instructor does: on a whole class of
// invented students (class-kit.js), and on small cases of their own.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { SHARED_WEEKS, WORTH } from '../../scripts/grading.config.js';
import { longerName, sameName, samePerson } from '../../scripts/lib/names.js';
import { readSubmissions } from '../../scripts/lib/submissions.js';
import { goalFor, SETS, testTitle } from '../../src/assets/js/term.js';
import { CLASS_SIZE, classZip, decisions, every, FINAL, record, ROOT, runChecker, TEST, typedRecords, WEEKS, worth, zipOf } from './class-kit.js';

// Nearly every test starts the command, which can take a while on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const DIR = mkdtempSync(join(tmpdir(), 'pal-verify-'));
afterAll(() => rmSync(DIR, { recursive: true }));

let made = 0;
function put(content, name = `${made += 1}.txt`) {
  const file = join(DIR, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

// Always with decisions of its own, so that the instructor's are never read here.
async function verify(files, { decided = {}, options = [] } = {}) {
  const csv = join(DIR, `${made += 1}.csv`);
  const own = put(typeof decided === 'string' ? decided : JSON.stringify(decided));
  const result = await runChecker(DIR, [...files, '--csv', csv, '--decisions', own, ...options]);
  return { ...result, rows: result.status === 0 ? rowsOf(readFileSync(csv, 'utf8')) : null };
}

// The report's file, by the student's id, or the name of one without an id.
function rowsOf(csv) {
  const [header, ...lines] = csv.slice(1).trimEnd().split('\r\n')
    .map((line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1]?.replaceAll('""', '"') ?? m[2]));
  const rows = lines.map((cells) => Object.fromEntries(header.map((name, i) => [name, cells[i]])));
  return new Map(rows.map((row) => [row.Id || row.Student, row]));
}

const from = (id, name, day = 8) => `${id}-1 - ${name} - Mar ${day}, 2027 545 PM`;
// { '1 Ana Beltrán': 'what she submitted' or [several] } → a zip
const zip = (submissions) => put(zipOf(Object.entries(submissions).flatMap(([who, texts]) => {
  const [, id, name] = /^(\d+) (.+)$/.exec(who);
  return [texts].flat().map((text, i) => [`${from(id, name, 8 + i)}/TextSubmission.html`, `<p>${text.replaceAll('\n', '<br>')}</p>`]);
})), `${made += 1}.zip`);

const counted = (weeks, status = 'counted') => ({ Status: status, Points: String(worth(weeks.length)), 'Weeks that count': weeks.join(' ') });
const OPEN = { Status: 'needs a decision', Points: '', 'Weeks that count': '' };
const [W1, W2, W3, W4] = WEEKS;

describe.concurrent('a class that submits its records', () => {
  const files = [put(classZip(), 'submissions.zip'), put(typedRecords, 'typed.txt')];
  let [status, out, err, rows] = [];
  beforeAll(async () => { ({ status, out, err, rows } = await verify(files, { decided: decisions })); });

  it('gets a report with every student in it, also two who have the same name', () => {
    expect([status, err]).toEqual([0, '']);
    expect(rows.size).toBe(CLASS_SIZE + 1); // and the one who sent her record by email
  });

  it.each([
    ['a student who left the accent out of her name', '101', WEEKS],
    ['a student with three complete weeks and one below the goal', '102', [W1, W2, W3]],
    ['one of two students with the same name', '103', WEEKS],
    ['the other one', '104', [W1, W2]],
    ['a student who submitted twice, from an old and a new phone', '108', WEEKS],
    ['a record on a single line, with a typing mistake in the name', '109', WEEKS],
    ['a screenshot that was typed out', '110', [W1, W2]],
    ['a student who did all weeks in one night', '112', WEEKS],
    ['a name with the last name first', '114', WEEKS],
    ['a score that was typed over: the real one counts', '115', [W1, W3]],
    ['one week finished at the same time as a classmate', '119', WEEKS],
    ['and the classmate', '120', WEEKS],
    ['a single week, below the goal', '123', []],
    ['a record that came by email', 'Wen Zhao', WEEKS],
  ])('counts the weeks of %s', (_, who, weeks) => expect(rows.get(who)).toMatchObject(counted(weeks)));

  it.each([
    ['submitted a classmate\'s record', '105', 'The record is for Jordan Rivera, who submitted one too (103).'],
    ['put their own name on a classmate\'s record', '117', 'The codes are for Mei-Ling Vasquez, who submitted one too (102).'],
    ['has the same progress as a classmate', '106', 'Sam Park (107) finished them in the same minutes with the same scores.'],
    ['is that classmate', '107', 'Devon Ortiz (106) finished them in the same minutes with the same scores.'],
    ['has a name on the record that nobody here has', '122', 'The record is for Lulu F, and no other student here has that name.'],
    ['lost a code on the way', '113', `1 line without a code: “Week ${W2}: complete, 10 of 12`],
    ['submitted the record for the other test', '116', `The record is for ${FINAL.test}, `],
    ['sent a message without a record', '111', 'it says “Hi Professor, I finished all of the weeks but'],
    ['sent only a photo', '121', 'only IMG_0412.HEIC'],
  ])('leaves the student who %s to the instructor, and says why', (_, who, why) => {
    expect(rows.get(who)).toMatchObject(OPEN);
    expect(rows.get(who).Notes).toContain(why);
    expect(out).toContain(why);
  });

  it('counts what the instructor decided, and nothing else', () => {
    expect(rows.get('118')).toMatchObject(counted(WEEKS, 'decided'));
    expect(out).toContain(decisions[TEST.set][118].why);
  });

  it('says of every other week how it stands', () => {
    expect(rows.get('102')).toMatchObject({ [`Week ${W1}`]: '9 of 12', [`Week ${W4}`]: `${goalFor(12) - 1} of 12, ${goalFor(12)} needed` });
    expect(rows.get('104')).toMatchObject({ [`Week ${W3}`]: 'not done' });
    expect(rows.get('105')).toMatchObject({ [`Week ${W1}`]: 'on a record for Jordan Rivera' });
    expect(rows.get('113')).toMatchObject({ [`Week ${W2}`]: 'line without a code' });
    expect(rows.get('121')).toMatchObject({ [`Week ${W1}`]: 'nothing to read' });
  });

  it('points out what is unusual about weeks that count, and leaves everyone else alone', () => {
    const about = (who) => rows.get(who).Notes;
    const rest = WEEKS.length - 1;
    expect(about('112')).toMatch(new RegExp(`^Weeks .*, ${rest * 12} questions: finished within ${rest} minutes of week ${W1}\\.$`));
    expect(about('119')).toBe(`Week ${W1}: Inês Duarte (120) finished it in the same minute with the same score.`);
    expect(about('120')).toBe(`Week ${W1}: Leo Marchetti (119) finished it in the same minute with the same score.`);
    expect(about('115')).toMatch(/12 of 12.* The code is for week \d+, 8 of 12, and that is what counts\.$/);
    expect(about('103')).toBe('Casey Lin (105) submitted a record for this name too.');
    for (const who of ['101', '104', '108', '109', '110', '114', 'Wen Zhao']) expect(about(who)).toBe('');
  });

  it('begins with who has no points yet, and with the submissions that nothing could be read in', () => {
    const [top, nothing, ...rest] = out.split(/\n\n(?=[^\n]+\n-{5,}\n)/);
    expect(top).toMatch(/^9 NEED YOUR DECISION and have no points until then\./m);
    expect(top).toContain('0 points: Eli Stone (123).');
    expect(nothing).toMatch(/^NOTHING TO READ from 2 students/);
    expect(nothing.match(/^\S.*\(\d+\)$/gm)).toEqual(['Grace Okafor (111)', 'Kofi Mensah (121)']);
    expect(rest[0]).toMatch(/^YOUR DECISION about 7 students/);
  });

  it('prints lines to decide with, which settle everything when they are used', async () => {
    const lines = JSON.parse(/^\{\n.*?^\}$/ms.exec(out)[0]);
    for (const [who, decision] of Object.entries(lines[TEST.set])) decision.why = `asked ${who}`;
    const again = await verify(files, { decided: { [TEST.set]: { ...decisions[TEST.set], ...lines[TEST.set] } } });
    expect(again.out).toContain('Nothing needs your decision.');
    expect(again.rows.get('106')).toMatchObject(counted(WEEKS, 'decided'));
    expect(again.rows.get('117')).toMatchObject(counted([W1, W2, W3], 'decided'));
    expect(again.rows.get('121')).toMatchObject(counted([], 'decided'));
  });

  it('gets the same report from the folder that the zip was unzipped into', async () => {
    const { submissions } = readSubmissions(files[0]);
    for (const { id, student, date, text, files: attached } of submissions) {
      const folder = `class/${id}-88210 - ${student.normalize('NFD')} - ${date.replace(', 5:45', ' 545')}`;
      if (text) put(text, `${folder}/TextSubmission.txt`);
      for (const name of attached) put('', `${folder}/${name}`);
    }
    const again = await verify([join(DIR, 'class'), files[1]], { decided: decisions });
    const points = (report) => [...report.rows].map(([who, row]) => `${who}: ${row.Points}`).sort();
    expect(points(again)).toEqual(points({ rows }));
  });
});

describe.concurrent('a student', () => {
  it('who has a better result for a week in one submission keeps it, whichever came first', async () => {
    const both = (name, hour) => [record(name, [12, 3], { hour }), record(name, [3, 12], { hour: hour + 1 })];
    const { rows } = await verify([zip({ '1 Ana Beltrán': both('Ana Beltrán', 0), '2 Omar Haddad': both('Omar Haddad', 5).reverse() })]);
    for (const id of ['1', '2']) expect(rows.get(id)).toMatchObject({ Submissions: '2', ...counted([W1, W2]) });
  });

  it('who submits the record of a classmate with the same name doesn\'t get the points unseen', async () => {
    const text = record('Jordan Rivera', every(11));
    const { rows } = await verify([zip({ '1 Jordan Rivera': text, '2 Jordan Rivera': text })]);
    expect(rows.get('1')).toMatchObject(OPEN);
    expect(rows.get('2')).toMatchObject(OPEN);
    expect(rows.get('2').Notes).toContain('Jordan Rivera (1) finished them in the same minutes');
  });

  it('waits, and so does the classmate, from as many weeks in common as grading.config.js says', async () => {
    const pair = async (shared) => {
      const text = (name, hour) => record(name, every(11), { at: (i) => Date.UTC(2027, 1, 1 + 5 * i, i < shared ? 12 : hour) });
      const { rows } = await verify([zip({ '1 Ana Beltrán': text('Ana Beltrán', 1), '2 Omar Haddad': text('Omar Haddad', 2) })]);
      return [...rows.values()].map((row) => row.Status);
    };
    expect(await pair(SHARED_WEEKS - 1)).toEqual(['counted', 'counted']);
    expect(await pair(SHARED_WEEKS)).toEqual(['needs a decision', 'needs a decision']);
  });

  it('whose name is nearly a classmate\'s doesn\'t get that classmate\'s weeks', async () => {
    const { rows } = await verify([zip({ '1 Maria Chen': record('Maria Chen', every(11)), '2 Maria Chan': record('Maria Chen', every(11)) })]);
    expect(rows.get('1')).toMatchObject(counted(WEEKS));
    expect(rows.get('2')).toMatchObject(OPEN);
  });

  it('who already has every point there is doesn\'t have to wait for a line that adds nothing', async () => {
    const most = WORTH[FINAL.set].max / WORTH[FINAL.set].perWeek;
    const text = record('Nia Brooks', every(12, FINAL), { set: FINAL });
    const broken = text.replace(/(.*)\. Code \S+/s, '$1.');
    const { rows } = await verify([zip({ '1 Nia Brooks': broken, '2 Eli Stone': record('Eli Stone', every(12, FINAL), { set: FINAL, hour: 1 }) })]);
    expect(FINAL.weeks.length).toBeGreaterThan(most);
    expect(rows.get('1')).toMatchObject({ Status: 'counted', Points: String(WORTH[FINAL.set].max) });
    expect(rows.get('2')).toMatchObject({ Status: 'counted', Points: String(WORTH[FINAL.set].max) });
  });

  it('who submitted a photo still shows up when the text file has only their name in it', async () => {
    const photo = put(zipOf([[`${from(1, 'Kofi Mensah')}/IMG_1.png`, '']]), 'photo.zip');
    const { rows } = await verify([photo, put('Name: Kofi Mensah\n')], { options: ['--test', String(TEST.set)] });
    expect(rows.get('1')).toMatchObject(OPEN);
    expect(rows.get('1').Notes).toContain('only IMG_1.png');
  });

  it('with a photo next to the record gets a word about it, unless they have every point', async () => {
    const files = (id, name, scores) => [[`${from(id, name)}/TextSubmission.txt`, record(name, scores, { hour: id })], [`${from(id, name)}/photo.png`, '']];
    const { rows } = await verify([put(zipOf([...files(1, 'Ana Beltrán', [12]), ...files(2, 'Omar Haddad', every(12))]), 'photos.zip')]);
    expect(rows.get('1')).toMatchObject({ ...counted([W1]), Notes: 'Attached to the record: photo.png.' });
    expect(rows.get('2')).toMatchObject({ ...counted(WEEKS), Notes: '' });
  });

  it('whose typed record could be for two people is reported, and so is a line without a name', async () => {
    const class2 = zip({ '1 Jordan Rivera': record('Jordan Rivera', [12]), '2 Jordan Rivera': record('Jordan Rivera', [10], { hour: 7 }) });
    const { out, rows } = await verify([class2, put(record('Jordan Rivera', every(9), { hour: 3 })), put(`Week ${W1}: complete, 12 of 12`)]);
    expect(out).toContain('LEFT OVER, and counted for nobody');
    expect(out).toMatch(/The record for Jordan Rivera in \d+\.txt fits Jordan Rivera \(1\) and Jordan Rivera \(2\)\./);
    expect(out).toContain(`“Week ${W1}: complete, 12 of 12” in`);
    expect(rows.get('1')).toMatchObject(counted([W1]));
  });
});

describe.concurrent('which test', () => {
  const mixed = zip({
    '1 Ana Beltrán': record('Ana Beltrán', [12]),
    '2 Omar Haddad': record('Omar Haddad', [12], { set: FINAL, hour: 1 }),
    '3 Hana Kim': record('Hana Kim', [12], { set: FINAL, hour: 2 }),
  });

  it('is the one that most of the records are for, or the one that is asked for', async () => {
    expect((await verify([mixed])).rows.get('2')).toMatchObject({ Status: 'counted', 'Weeks that count': String(FINAL.weeks[0]) });
    expect((await verify([mixed], { options: ['--test', String(TEST.set)] })).rows.get('1')).toMatchObject(counted([W1]));
  });

  it('must be one that there is', async () => {
    const { status, err } = await verify([mixed], { options: ['--test', '9'] });
    expect(status).toBe(1);
    expect(err).toBe(`--test has to be ${SETS.map((s) => `${s.set} (${testTitle(s)})`).join(' or ')}.\n`);
  });

  it('can\'t be told from submissions without a record, which are never reported as nothing at all', async () => {
    const files = [zip({ '1 Ana Beltrán': 'See the picture', '2 Omar Haddad': '' })];
    expect((await verify(files)).err).toContain(`--test ${SETS[0].set}`);
    const { out, rows } = await verify(files, { options: ['--test', String(TEST.set)] });
    expect(out).toContain('NOTHING TO READ from 2 students');
    expect(rows.get('2').Notes).toContain('it is empty');
  });

  it('has a price in grading.config.js', () => {
    expect(Object.keys(WORTH)).toEqual(SETS.map((s) => String(s.set)));
  });
});

describe.concurrent('a decision', () => {
  const files = [zip({ '1 Ana Beltrán': record('Ana Beltrán', [12, 12, 12]) })];
  const about = (decision, set = TEST.set) => ({ [set]: { 1: decision } });

  it('takes weeks away as well, and the report says so', async () => {
    const { out, rows } = await verify(files, { decided: about({ weeks: [W1], why: 'told me that a friend did the others' }) });
    expect(rows.get('1')).toMatchObject(counted([W1], 'decided'));
    expect(out).toContain(`The record has weeks ${W2} and ${W3} too.`);
  });

  it('about somebody who submitted nothing is not dropped without a word', async () => {
    const { out } = await verify(files, { decided: { [TEST.set]: { 77: { weeks: [W1], why: 'was ill' } } } });
    expect(out).toContain('Your decision about 77: nobody with that id has submitted anything.');
  });

  it('about a student without an id goes by the name', async () => {
    const typed = put(record('Wen Zhao', [12]));
    const { rows } = await verify([typed], { decided: { [TEST.set]: { 'Wen Zhao': { weeks: [W1, W2], why: 'did it on paper' } } } });
    expect(rows.get('Wen Zhao')).toMatchObject(counted([W1, W2], 'decided'));
  });

  it.each([
    ['without a reason', about({ weeks: [W1], why: '' }), '1 needs a "why".'],
    ['without weeks', about({ why: 'ill' }), '1 needs "weeks", a list with any of'],
    ['about a week that isn\'t in this test', about({ weeks: [FINAL.weeks[0]], why: 'ill' }), '1 needs "weeks", a list with any of'],
    ['with a word that means nothing', about({ weeks: [W1], why: 'ill', points: 5 }), '1 has "points", which means nothing here.'],
    ['about a test that doesn\'t exist', about({ weeks: [W1], why: 'ill' }, 9), 'there is no set "9".'],
    ['with a comma too many', '{ "1": {}, }', 'JSON'],
  ])('%s stops the checker, instead of being passed over', async (_, decided, message) => {
    const { status, out, err } = await verify(files, { decided });
    expect([status, out]).toEqual([1, '']);
    expect(err).toContain(message);
    expect(err).not.toContain('    at ');
  });
});

describe.concurrent('the files', () => {
  put(zipOf([[`${from(1, '=HYPERLINK("example.edu")')}/TextSubmission.txt`, record('Ana Beltrán', [12])]]), 'formula.zip');
  const own = ['--decisions', put('{}', 'none.json')];

  it('are looked for where the instructor is, and the report has nothing before its first line', async () => {
    expect(await runChecker(DIR, ['formula.zip', '--csv', 'report.csv', ...own])).toMatchObject({ status: 0, err: '' });
    expect(readFileSync(join(DIR, 'report.csv'), 'utf8')).toMatch(/^\ufeffStudent,Id,/);
  });

  it('can\'t run anything in a spreadsheet', async () => {
    await runChecker(DIR, ['formula.zip', '--csv', 'formula.csv', ...own]);
    expect(readFileSync(join(DIR, 'formula.csv'), 'utf8').split('\r\n')[1]).toMatch(/^"'=HYPERLINK/);
  });

  it.each([
    ['what students submitted', ['README.md']],
    ['the report', ['../formula.zip', '--csv', 'docs/report.txt']],
    ['the decisions', ['../formula.zip', '--decisions', 'package.json']],
    ['the gradebook', ['../formula.zip', '--grades', 'docs/export.txt', '--column', 'PAL']],
  ])('can\'t be where git would pick them up, because this repository is public: %s', async (_, args) => {
    const { status, out, err } = await runChecker(ROOT, args.map((arg) => arg.replace('..', DIR)));
    expect([status, out]).toEqual([1, '']);
    expect(err).toContain('is about students, and this repository is public.');
  });

  it('are ignored by git under the names they usually have', () => {
    const names = ['Set 2.zip', 'set-2/report.csv', 'export-filled.csv', 'digest.txt', 'digest.html', 'scripts/grading.local.json'];
    const { stdout } = spawnSync('git', ['check-ignore', ...names], { cwd: ROOT, encoding: 'utf8' });
    expect(stdout.trim().split('\n')).toEqual(names);
  });

  it.each([
    ['nothing was given', [], /^usage: npm run -s verify/],
    ['a file is missing', ['missing.zip'], /^There is no file .*missing\.zip\.$/],
    ['an option is misspelled', ['formula.zip', '--grade', 'x.csv'], /^Unknown option '--grade'/],
    ['the name of the column is left out', ['formula.zip', '--grades', 'x.csv'], /^--grades and --column go together/],
    ['the report would replace what students submitted', ['formula.zip', '--csv', 'formula.zip'], /is in use for something else/],
    ['a file is of another kind', ['none.json'], /is neither a zip, nor a folder, nor a text file/],
  ])('get a plain message when %s', async (_, args, message) => {
    const { status, err } = await runChecker(DIR, [...args, ...own]);
    expect(status).toBe(1);
    expect(err.trim()).toMatch(message);
    expect(err).not.toContain('    at ');
  });
});

describe('what the course site hands out is read', () => {
  const read = (entries, name = `${made += 1}.zip`) => readSubmissions(put(Array.isArray(entries) ? zipOf(entries) : entries, name));

  it('with the student, the date, the text and the names of attachments', () => {
    const { submissions, others } = read([
      ['index.html', 'a list'],
      ['__MACOSX/._x', ''],
      [`Test 1 record Download Mar 9, 2027 1000 AM/${from(20417, 'Jordan Rivera')}/TextSubmission-1.html`, '<style>p { x: y }</style><p>One<br>two</p><p>three <img src="x.png"></p>'],
      [`Test 1 record Download Mar 9, 2027 1000 AM/${from(20417, 'Jordan Rivera')}/photo.HEIC`, ''],
      ['roster.pdf', ''],
    ]);
    expect(submissions).toHaveLength(1);
    expect(submissions[0]).toMatchObject({ id: '20417', student: 'Jordan Rivera', date: 'Mar 8, 2027, 5:45 PM', files: ['photo.HEIC'] });
    expect(submissions[0].text.replace(/ +/g, ' ').split('\n').map((line) => line.trim()).filter(Boolean)).toEqual(['One', 'two', 'three [picture]']);
    expect(others).toEqual(['roster.pdf']);
  });

  it('when the student is in the names of the files, and not of folders', () => {
    const { submissions } = read([
      [`${from(1, 'Mary-Jane O\'Neil - Smith')} - TextSubmission.html`, '<p>one</p>'],
      [`${from(2, 'Hana Kim')} - photo.png`, ''],
      [`${from(3, 'Eli Stone')} - Test 1/record.txt`, 'three'],
      [`${from(3, 'Eli Stone')} - Test 1/photo.png`, ''],
    ]);
    expect(submissions).toMatchObject([
      { id: '1', student: 'Mary-Jane O\'Neil - Smith', text: expect.stringMatching(/^one\s*$/), files: [] },
      { id: '2', student: 'Hana Kim', text: '', files: ['photo.png'] },
      { id: '3', student: 'Eli Stone', text: 'three\n', files: ['photo.png'] },
    ]);
  });

  it('when names have accents, whatever wrote the zip', () => {
    const dos = Buffer.concat([Buffer.from('1-1 - Ana Beltr'), Buffer.from([0xa0]), Buffer.from('n - Mar 8, 2027 545 PM/a.txt')]);
    expect(read([[dos, 'x']]).submissions[0].student).toBe('Ana Beltrán');
    expect(read([[`${from(1, 'Trần Ánh 陳')}/a.txt`, 'x']]).submissions[0].student).toBe('Trần Ánh 陳');
  });

  it('when a text is in the encoding of old Windows programs', () => {
    expect(read([[`${from(1, 'A B')}/a.txt`, Buffer.from('Name: Ana Beltr\u00e1n', 'latin1')]]).submissions[0].text).toBe('Name: Ana Beltrán\n');
  });

  it('even if one page is thousands of elements deep, so that it can\'t stop the check of the others', () => {
    const { submissions } = read([
      [`${from(1, 'Ana Beltrán')}/a.html`, `${'<div>'.repeat(9000)}W01`],
      [`${from(2, 'Hana Kim')}/a.html`, '<table><tr><td>W01<td>80%</table>'],
    ]);
    expect(submissions.map((s) => s.text.trim())).toEqual(['W01', 'W01 80%']);
  });

  it('or refused, if the download is damaged, and never read by half', () => {
    const whole = zipOf([[`${from(1, 'Ana Beltrán')}/a.txt`, record('Ana Beltrán', every(12))], [`${from(2, 'Hana Kim')}/a.txt`, 'x']]);
    const flipped = Buffer.from(whole);
    flipped[200] ^= 0xff;
    expect(() => read(whole.subarray(0, whole.length / 2))).toThrow(/is not a complete zip file/);
    expect(() => read(Buffer.alloc(0))).toThrow(/is not a complete zip file/);
    expect(() => read(flipped)).toThrow(/can't be unpacked/);
  });

  it('or refused, if it is something else', () => {
    expect(() => read([['holiday/photo.jpg', '']])).toThrow(/has no submissions in it/);
  });
});

describe('two names', () => {
  it.each([
    ['Mei-Ling Vasquez', 'VASQUEZ, Meiling', true],
    ['Trần Ánh', 'Anh Tran', true],
    ['Łukasz Øster', 'Lukasz Oster', true],
    ['Benjamin Whitfield', 'Ben Whitfield', true],
    ['Riley Novak', 'Riley Novack', true],
    ['Jordan Q. Rivera', 'Jordan Rivera', true],
    ['Maria Lopez Garcia', 'Maria Garcia', true],
    ['J. Rivera', 'Jordan Rivera', true],
    ['Jordan Rivera', 'Casey Lin', false],
    ['Jordan Rivera', 'Jordan Lin', false],
    ['Lucia Ferrari', 'Lulu F', false],
    ['J R', 'Jordan Rivera', false],
    ['', 'Jordan Rivera', false],
  ])('%s and %s: %s', (a, b, same) => {
    expect(samePerson(a, b)).toBe(same);
    expect(samePerson(b, a)).toBe(same);
  });

  it('are only the same, or one longer than the other, if every word fits', () => {
    expect(sameName('Riley Novak', 'novak riley')).toBe(true);
    expect(sameName('Łukasz Đỗ Strauß', 'Strauss, Lukasz Do')).toBe(true);
    expect(sameName('Riley Novak', 'Riley Novack')).toBe(false);
    expect(sameName('', '')).toBe(false);
    expect(longerName('Jordan Q. Rivera', 'Jordan Rivera')).toBe(true);
    expect(longerName('Jordan Q. Rivera', 'Jordan Q. Riviera Lin')).toBe(false);
    expect(longerName('Jordan', 'Jordan Rivera')).toBe(false);
  });
});
