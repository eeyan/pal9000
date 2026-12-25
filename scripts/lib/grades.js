// Fills in one column of a gradebook export, and leaves every other byte of the file
// as it was, because the file is imported back into the course site. An export from
// Brightspace looks like this:
//
//   OrgDefinedId,Username,Last Name,First Name,PAL 9000 Points Grade <Numeric MaxPoints:5>,End-of-Line Indicator
//   #23456789,#mvasquez,Vasquez,Mei-Ling,,#
import { count, list } from '../../src/assets/js/words.js';
import { longerName, sameName, samePerson } from './names.js';
import { Problem } from './pal-api.js';
import { decode } from './submissions.js';

const ITEM_RE = /^(.+?)\s+Points Grade\s*<Numeric\b.*?MaxPoints:\s*([\d.]+)/i;
const CELL_RE = /("(?:[^"]|"")*"|[^",\r\n]*)(,|\r\n?|\n|$)/gy;

const lines = (items) => items.map((x) => `\n  ${x}`).join('');

// Opens an export, or throws a Problem if it isn't clear which column to fill: the
// one for a grade item whose name is `column` or contains it, out of `max` points,
// and empty unless `overwrite`.
//   item    the name of the grade item
//   others  the names of the other grade items in the file
//   fill(students)  → { bytes, filled, waiting, absent, unmatched }
//     students   [{ id, name, points }], with null points if there is no result yet
//     bytes      the new file
//     filled     [{ student, before }], `before` being what the cell had in it
//     waiting    [{ student, before }] for those without a result; not changed
//     absent     [{ name, before }] for those in the file who aren't among the
//                students; not changed
//     unmatched  [{ student, why }] for those who couldn't be found in the file
export function openGradebook(bytes, { column, max, overwrite = false }) {
  if (bytes.includes(0)) throw new Problem('The gradebook export is not a plain CSV file. Export it again, and don\'t open it in between.');
  // One character for each byte, so that nothing is lost or changed on the way.
  const text = bytes.toString('latin1');
  const [header, ...table] = tableIn(text, text.startsWith('\u00ef\u00bb\u00bf') ? 3 : 0);
  const names = header.map(({ value }) => value.trim());
  const place = (name) => names.findIndex((n) => n.toLowerCase() === name.toLowerCase());
  const [last, first] = [place('Last Name'), place('First Name')];
  if (last < 0 || first < 0) throw new Problem('The gradebook export has no columns "Last Name" and "First Name". Export it again with those.');

  const items = names.map((n) => ITEM_RE.exec(n)).flatMap((m, at) => (m ? [{ name: m[1], max: Number(m[2]), at }] : []));
  const same = (item) => item.name.toLowerCase() === column.toLowerCase();
  const fitting = items.some(same) ? items.filter(same) : items.filter((i) => i.name.toLowerCase().includes(column.toLowerCase()));
  if (!fitting.length) throw new Problem(`No column with points in the gradebook export has "${column}" in its name. It has:${lines(items.map((i) => i.name)) || ' none'}`);
  if (fitting.length > 1) throw new Problem(`"${column}" fits ${fitting.length} columns of the gradebook export. Give more of the name:${lines(fitting.map((i) => i.name))}`);
  const [item] = fitting;
  if (item.max !== max) throw new Problem(`"${item.name}" is out of ${item.max} points, but these records are worth ${max} at most. Is it the right column?`);

  const ids = [place('OrgDefinedId'), place('Username')].filter((i) => i >= 0);
  const rows = table.filter((cells) => cells.length > 1 || cells[0].value !== '').map((cells, i) => {
    if (cells.length !== header.length) throw new Problem(`Line ${i + 2} of the gradebook export has ${cells.length} cells instead of ${header.length}.`);
    return {
      name: `${cells[first].value} ${cells[last].value}`.trim(),
      ids: ids.map((at) => cells[at].value.replace(/^#/, '').trim()).filter(Boolean),
      before: cells[item.at].value.trim(),
      cell: cells[item.at],
    };
  });
  const graded = rows.filter((r) => r.before !== '').length;
  if (graded && !overwrite) throw new Problem(`"${item.name}" already has ${graded === 1 ? 'a grade' : `${graded} grades`} in it. Add --overwrite to replace them.`);

  function fill(students) {
    const pairs = pair(students, rows);
    const found = students.filter((s) => pairs.has(s)).map((student) => ({ student, row: pairs.get(student) }));
    const done = found.filter(({ student }) => student.points !== null);
    let at = 0;
    let out = '';
    for (const { student, row } of done.toSorted((a, b) => a.row.cell.start - b.row.cell.start)) {
      out += text.slice(at, row.cell.start) + student.points;
      at = row.cell.end;
    }
    const lost = students.filter((s) => !pairs.has(s));
    const known = new Set(pairs.values());
    return {
      bytes: Buffer.from(out + text.slice(at), 'latin1'),
      filled: done.map(({ student, row }) => ({ student, before: row.before })),
      waiting: found.filter(({ student }) => student.points === null).map(({ student, row }) => ({ student, before: row.before })),
      absent: rows.filter((r) => !known.has(r) && !lost.some((s) => sameName(s.name, r.name))).map(({ name, before }) => ({ name, before })),
      unmatched: lost.map((student) => ({ student, why: whyNot(student, students, rows) })),
    };
  }
  return { item: item.name, others: items.filter((i) => i !== item).map((i) => i.name), fill };
}

// Every cell of every line: where it is in `text`, and its value.
function tableIn(text, start) {
  const table = [[]];
  let at = start;
  CELL_RE.lastIndex = start;
  for (const m of text.matchAll(CELL_RE)) {
    const [whole, cell, after] = m;
    const inside = cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell;
    table.at(-1).push({ start: m.index, end: m.index + cell.length, value: decode(Buffer.from(inside, 'latin1')) });
    at = m.index + whole.length;
    if (after === ',') continue;
    if (at === text.length) return table;
    table.push([]);
  }
  throw new Problem(`Line ${table.length} of the gradebook export has a quote in the wrong place.`);
}

// Which line is each student's? By id, if the export has the same ones, and else by
// name. Only if exactly one student and one line fit each other, because a grade for
// the wrong person is worse than one that has to be typed.
function pair(students, rows) {
  const pairs = new Map();
  const fits = [
    (s, r) => r.ids.includes(s.id) && samePerson(s.name, r.name),
    (s, r) => sameName(s.name, r.name),
    (s, r) => longerName(s.name, r.name),
  ];
  for (const fit of fits) {
    const taken = new Set(pairs.values());
    const left = students.filter((s) => !pairs.has(s));
    for (const s of left) {
      const mine = rows.filter((r) => !taken.has(r) && fit(s, r));
      if (mine.length === 1 && left.every((other) => other === s || !fit(other, mine[0]))) pairs.set(s, mine[0]);
    }
  }
  return pairs;
}

function whyNot({ name }, students, rows) {
  const [here, there] = [students, rows].map((people) => people.filter((p) => sameName(p.name, name)).length);
  if (there) return `${count(here, 'student')} here and ${count(there, 'person', 'people')} in the gradebook have that name`;
  const close = rows.filter((r) => samePerson(r.name, name)).map((r) => r.name);
  return `nobody in the gradebook has that name${close.length ? `, but it has ${list(close)}` : ''}`;
}
