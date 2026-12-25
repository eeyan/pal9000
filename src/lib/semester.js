// Semesters, and what a program can see is wrong with the settings of one
// (src/assets/js/term.js).
//
// The build stops at such a problem, and nothing goes online. A slip in a date is easily
// made and hard to see, and one of them would be the end of everybody's work: the night
// after `forgetAfter`, the server deletes what the students have saved.

// In the order they come in a year: the winter session is the one in January. The two days
// are the earliest and the latest that belong to it, up to when its grades are due.
const SEASONS = {
  WI: { name: 'Winter', first: '01-01', last: '02-01' },
  SP: { name: 'Spring', first: '01-15', last: '06-01' },
  SU: { name: 'Summer', first: '05-15', last: '08-31' },
  FA: { name: 'Fall', first: '08-15', last: '12-31' },
};
const LONGEST = 366; // days that progress may be kept after that

// 'FA2027' → { id, label: 'Fall 2027', tag: 'fall-2027', place, first, last }, or null for
// anything else. `place` puts semesters in order.
export function semester(text) {
  const [, id, season, year] = /^((WI|SP|SU|FA)(20\d\d))$/.exec(text) ?? [];
  if (!id) return null;
  const { name, first, last } = SEASONS[season];
  const label = `${name} ${year}`;
  return {
    id, label, tag: label.toLowerCase().replace(' ', '-'), place: 4 * year + Object.keys(SEASONS).indexOf(season), first: `${year}-${first}`, last: `${year}-${last}`,
  };
}

// 'YYYY-MM-DD', and a day that exists.
export function isDay(text) {
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text) ?? [];
  return Boolean(year) && new Date(Date.UTC(year, month - 1, day)).toISOString().startsWith(text);
}

// → what is wrong with these settings, a line for each. `published` are the numbers of the
// weeks that are on the site.
export function problemsWith({ TERM, SETS, OPENS }, published = []) {
  const now = semester(TERM.id);
  if (!now) return [`id: "${TERM.id}" is not a semester. It is written like SP2027`];
  const problems = [];
  const say = (what) => problems.push(what);
  // → is it one that can be compared with others?
  const day = (name, text) => {
    if (!isDay(text)) say(`${name}: "${text}" is not a day. It is written like ${now.first}`);
    else if (text < now.first || text > now.last) say(`${name}: ${text} is not in ${now.label}`);
    else return true;
    return false;
  };

  if (TERM.label !== now.label) say(`label: "${TERM.label}" should be "${now.label}"`);
  const weeks = SETS.flatMap((s) => s.weeks);
  if (weeks.some((week, i) => week !== i + 1)) say('weeks: each has to be in one set, in order, from 1 on');
  if (SETS.some((s, i) => s.set !== i + 1)) say('set: they are numbered in order, from 1 on');
  for (const week of published) if (!weeks.includes(week)) say(`week ${week} is published, and in no set`);

  let before = null;
  for (const s of SETS) {
    const test = s.testDate !== null && day(`testDate of ${s.test}`, s.testDate);
    if (test && before && s.testDate < before.testDate) say(`testDate of ${s.test}: ${s.testDate} is before ${before.test}`);
    if (test) before = s;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.testTime)) say(`testTime of ${s.test}: "${s.testTime}" is not a time. It is written like 18:00`);
    if (s.due !== null && day(`due of ${s.test}`, s.due) && test && s.due < s.testDate) say(`due of ${s.test}: ${s.due} is before the test`);
    if (s.handInUrl !== null && !s.handInUrl.startsWith('https://')) say(`handInUrl of ${s.test}: "${s.handInUrl}" is not a link that starts with https://`);
  }
  for (const [week, when] of Object.entries(OPENS)) {
    const [date, time = '00:00'] = String(when).split('T');
    const test = SETS.find((s) => s.weeks.includes(Number(week)));
    if (!test) say(`OPENS: there is no week ${week}`);
    else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) say(`OPENS, week ${week}: "${when}" is written like ${now.first}T21:00`);
    else if (day(`OPENS, week ${week}`, date) && test.testDate && date >= test.testDate) say(`OPENS, week ${week}: ${date} is not before ${test.test}`);
  }

  const end = TERM.forgetAfter;
  if (end === null) {
    if (published.length) say('forgetAfter: it needs a date before a week can be published. The Privacy page promises it');
  } else if (!isDay(end)) {
    say(`forgetAfter: "${end}" is not a day. It is written like ${now.last}`);
  } else if (end <= now.last) {
    say(`forgetAfter: ${end} is before ${now.label} is over. Everything that students have saved would be deleted in the night after it`);
  } else if (Date.parse(end) - Date.parse(now.last) > LONGEST * 86_400_000) {
    say(`forgetAfter: ${end} is more than a year after ${now.label}`);
  }
  return problems;
}
