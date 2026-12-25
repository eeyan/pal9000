// What `npm run new-term` changes and looks for (scripts/new-term.js).
//
// The files are changed as text, a few words at a time, so that whatever isn't
// about the old semester stays as somebody wrote it, comments included.

// src/assets/js/term.js for another semester: of its dates nothing is known yet, but
// perhaps `forgetAfter`.
export function renewTerm(source, { id, label, forgetAfter }) {
  const values = { id: `'${id}'`, label: `'${label}'`, forgetAfter: forgetAfter ? `'${forgetAfter}'` : null, testDate: null, due: null, handInUrl: null };
  return Object.entries(values)
    .reduce((text, [name, value]) => text.replace(new RegExp(String.raw`\b(${name}: )(null|'[^']*'|"[^"]*")`, 'g'), `$1${value}`), source)
    .replace(/(export const OPENS = )\{[^}]*\}/, '$1{}');
}

// A week's file, taken off the site. Without the line, the week would be on it.
export function unpublish(yaml) {
  const line = /^(published:[ \t]*)\S+/m;
  return line.test(yaml) ? yaml.replace(line, '$1false') : yaml.replace(/^week:.*/m, '$&\npublished: false');
}

// The questions that need a look before they are asked again. In the bank,
// `check` says which fact somebody has to look up, and the question stays off the
// site until then; `dated` says what ties it to the time it was written.
export function toLookAt(questions) {
  return questions.filter((q) => (q.check || q.dated) && !String(q.status).startsWith('rejected'));
}

// → the lines that are only in `before`, and those that are only in `after`
export function changedLines(before, after) {
  const [a, b] = [before, after].map((text) => text.split('\n'));
  return { gone: a.filter((line) => !b.includes(line)), added: b.filter((line) => !a.includes(line)) };
}
