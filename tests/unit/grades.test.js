// Filling in a gradebook export: scripts/lib/grades.js, and `verify --grades`. The file
// goes back into the course site, so a wrong line or a changed cell is a wrong grade.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WORTH } from '../../scripts/grading.config.js';
import { openGradebook } from '../../scripts/lib/grades.js';
import { classZip, COLUMN, decisions, gradebook, runChecker, TEST, typedRecords, WEEKS, worth } from './class-kit.js';

const { max } = WORTH[TEST.set];
const open = (bytes, options) => openGradebook(Buffer.from(bytes), { column: COLUMN, max, ...options });
const [ana, casey, eli] = [[101, 'Ana Beltrán', max], [105, 'Casey Lin', null], [123, 'Eli Stone', 0]].map(([id, name, points]) => ({ id: String(id), name, points }));
const namesOf = (found) => found.map((f) => f.student.name);

describe('a gradebook export that is filled in', () => {
  it('has the points of those who have some, and is the same everywhere else', () => {
    const { bytes, filled, waiting, absent, unmatched } = open(gradebook()).fill([eli, casey, ana]);
    expect(bytes.toString()).toBe(gradebook({ grades: { 101: max, 123: 0 } }).toString());
    expect(namesOf(filled)).toEqual(['Eli Stone', 'Ana Beltrán']);
    expect(namesOf(waiting)).toEqual(['Casey Lin']);
    expect(absent.map((a) => a.name)).toContain('Paul Dubois');
    expect(unmatched).toEqual([]);
  });

  it.each([
    ['with other line breaks', (csv) => Buffer.from(csv.toString().replaceAll('\r\n', '\n'))],
    ['without the mark that Excel puts first', (csv) => csv.subarray(3)],
    ['without a line break at the end', (csv) => csv.subarray(0, -2)],
    ['in the encoding of old Windows programs', (csv) => Buffer.from(csv.toString().slice(1).replace('Ł', 'L'), 'latin1')],
  ])('stays the way it was, %s', (_, shape) => {
    const { bytes, filled } = open(shape(gradebook())).fill([ana, eli]);
    expect(filled).toHaveLength(2);
    expect(bytes.equals(shape(gradebook({ grades: { 101: max, 123: 0 } })))).toBe(true);
  });

  it('can have quotes, commas and line breaks in its cells', () => {
    const csv = `\ufeff"Last Name","First Name","Notes, all","${COLUMN} Points Grade <Numeric MaxPoints:${max}>"\r\n"Stone, Jr.","Eli","said ""hi""\r\nand left",""\r\n`;
    expect(open(csv).fill([eli]).bytes.toString()).toBe(csv.replace(/""\r\n$/, '0\r\n'));
  });

  it('keeps the grades it had for everyone without a new one, and tells what it replaced', () => {
    const before = { 101: 1, 105: 2, 124: 3 };
    const { bytes, filled, waiting, absent } = open(gradebook({ grades: before }), { overwrite: true }).fill([ana, casey]);
    expect(bytes.toString()).toBe(gradebook({ grades: { ...before, 101: max } }).toString());
    expect(filled).toMatchObject([{ before: '1' }]);
    expect(waiting).toMatchObject([{ before: '2' }]);
    expect(absent.find((a) => a.name === 'Paul Dubois').before).toBe('3');
  });
});

describe('a student gets the grade on their own line', () => {
  const jordans = [{ id: '103', name: 'Jordan Rivera', points: max }, { id: '104', name: 'Jordan Rivera', points: 2 }];
  const fill = (students, options) => open(gradebook(options)).fill(students);

  it('when two have the same name: by the id, or else by hand', () => {
    expect(fill(jordans, { ids: true }).bytes.toString()).toBe(gradebook({ ids: true, grades: { 103: max, 104: 2 } }).toString());
    const { bytes, unmatched } = fill(jordans);
    expect(bytes.toString()).toBe(gradebook().toString());
    expect(unmatched.map((u) => u.why)).toEqual(Array(2).fill('2 students here and 2 people in the gradebook have that name'));
    expect(fill(jordans.slice(0, 1)).unmatched[0].why).toBe('1 student here and 2 people in the gradebook have that name');
    const one = gradebook().toString().replace(/^.*jrivera104,.*\r\n/m, '');
    expect(open(one).fill(jordans).bytes.toString()).toBe(one);
  });

  it('when the id is somebody else\'s in the gradebook', () => {
    const { bytes, unmatched } = fill([{ id: '101', name: 'Wei Zhang', points: 1 }], { ids: true });
    expect(bytes.toString()).toBe(gradebook({ ids: true }).toString());
    expect(unmatched[0].why).toBe('nobody in the gradebook has that name');
  });

  it.each([
    ['the names are the other way around, and have no accents', 'Tran Anh', 114],
    ['the gradebook has more of the name', 'Omar Haddad', 113],
    ['the gradebook has less of the name', 'Kofi Yaw Mensah', 121],
  ])('when %s', (_, name, id) => {
    expect(fill([{ id: '1', name, points: 1 }]).bytes.toString()).toBe(gradebook({ grades: { [id]: 1 } }).toString());
  });

  it('and not on the line of someone whose name is only close to theirs', () => {
    const { bytes, unmatched } = fill([{ id: '1', name: 'Riley Novack', points: 1 }]);
    expect(bytes.toString()).toBe(gradebook().toString());
    expect(unmatched[0].why).toBe('nobody in the gradebook has that name, but it has Riley Novak');
  });
});

describe('an export is refused', () => {
  const item = (name, points = max) => `${name} Points Grade <Numeric MaxPoints:${points}>`;
  const csv = (header, ...rows) => [header, ...rows].map((cells) => `${cells.join(',')}\r\n`).join('');

  it.each([
    ['when no column has that name, and it says which there are', gradebook(), { column: 'Quiz 7' }, /No column with points .* "Quiz 7" .*\n {2}Midterm, part A\n {2}PAL 9000 Test 1\n {2}PAL 9000 Final$/],
    ['when the name fits more than one column', gradebook(), { column: 'pal 9000' }, /"pal 9000" fits 2 columns .*\n {2}PAL 9000 Test 1\n {2}PAL 9000 Final$/],
    ['when the column is out of other points than the records are worth', gradebook(), { column: 'Midterm' }, /"Midterm, part A" is out of 100 points, but these records are worth \d+ at most/],
    ['when the column has grades in it already', gradebook({ grades: { 124: 3 } }), {}, /already has a grade in it\. Add --overwrite/],
    ['when it has no names', csv(['OrgDefinedId', item(COLUMN)], ['#1', '']), {}, /no columns "Last Name" and "First Name"/],
    ['when a line lacks a cell', csv(['Last Name', 'First Name', item(COLUMN)], ['Lin', 'Casey', ''], ['Stone', '']), {}, /^Line 3 of the gradebook export has 2 cells instead of 3\.$/],
    ['when its quotes are broken', csv(['Last Name', 'First Name', item(COLUMN)], ['"Li"n', 'Casey', '']), {}, /^Line 2 of the gradebook export has a quote in the wrong place\.$/],
    ['when a spreadsheet saved it as something else', Buffer.from(gradebook().toString(), 'utf16le'), {}, /not a plain CSV file/],
  ])('%s', (_, bytes, options, message) => expect(() => open(bytes, options)).toThrow(message));

  it('but not when the exact name is part of another one', () => {
    const text = csv(['Last Name', 'First Name', item(`${COLUMN}0`), item(COLUMN)], ['Stone', 'Eli', '', '']);
    expect(open(text).fill([eli]).bytes.toString()).toBe(text.replace(/\r\n$/, '0\r\n'));
  });
});

describe.concurrent('verify --grades', () => {
  vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 }); // a busy machine starts the command slowly
  const dir = mkdtempSync(join(tmpdir(), 'pal-grades-'));
  afterAll(() => rmSync(dir, { recursive: true }));
  const files = { 'submissions.zip': classZip(), 'typed.txt': typedRecords, 'decisions.json': JSON.stringify(decisions), 'export.csv': gradebook(), 'graded.csv': gradebook({ grades: { 101: 1 } }) };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  const verify = (...options) => runChecker(dir, ['submissions.zip', 'typed.txt', '--decisions', 'decisions.json', ...options]);
  const all = worth(WEEKS.length);

  let status;
  let out;
  beforeAll(async () => { ({ status, out } = await verify('--grades', 'export.csv', '--column', COLUMN)); });

  it('writes a copy that is ready to import, and leaves the export alone', () => {
    expect(status).toBe(0);
    const grades = { 101: all, 102: worth(3), 108: all, 109: all, 110: worth(2), 112: all, 114: all, 115: worth(2), 118: all, 120: all, 123: 0, 125: all };
    expect(readFileSync(join(dir, 'export-filled.csv'), 'utf8')).toBe(gradebook({ grades }).toString());
    expect(readFileSync(join(dir, 'export.csv')).equals(files['export.csv'])).toBe(true);
  });

  it('lists everyone who has no new grade in it, and why', () => {
    const report = out.slice(out.indexOf('GRADEBOOK'));
    expect(report).toContain(`“${COLUMN}” is filled in for 12 students`);
    expect(report).toMatch(/NOT FOUND there, so type these in yourself:\n +Jordan Rivera \(103\): \d+\. 2 students here .*\n +Jordan Rivera \(104\): \d+\. .*\n +Leo Marchetti \(119\): \d+\. Nobody in the gradebook has that name\.\n/);
    expect(report).toContain('until you decide: Casey Lin, Devon Ortiz, Grace Okafor, Ivan Petrov, Kofi Mensah, Lucia Ferrari, Nia Brooks, Omar Haddad and Sam Park.');
    expect(report).toContain('with nothing submitted: Paul Dubois.');
    expect(report).toContain('The file also has “Midterm, part A” and “PAL 9000 Final”.');
  });

  it('stops before it writes anything when it isn\'t clear what to fill in', async () => {
    const result = await verify('--grades', 'graded.csv', '--column', COLUMN);
    expect(result).toMatchObject({ status: 1, out: '' });
    expect(result.err).toMatch(/already has a grade in it/);
    expect(existsSync(join(dir, 'graded-filled.csv'))).toBe(false);
  });
});
