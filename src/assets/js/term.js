// Everything that changes from one semester to the next. Nothing else in the
// site, the API or the scripts names a semester, a date or a week number.
//
// Starting a new one: `npm run new-term` (docs/RUNBOOK.md). Progress, completion
// codes and storage are all keyed by TERM.id, so last semester's can never mix with
// this one's. The build stops at anything in here that can't be right
// (src/lib/semester.js).
//
// The browser, the API, the Eleventy build and the scripts all import this, so
// keep it free of dependencies and side effects.

export const TERM = {
  id: 'SP2027', // two letters and a year
  label: 'Spring 2027',
  course: 'CIS 9000',
  courseTitle: 'IT Strategy',
  school: 'Baruch College',
  lms: 'Brightspace',
  zone: 'America/New_York', // where the dates and times below happen
  // Progress is deleted from the server after this date (the privacy page
  // prints it). null: not decided yet, nothing is deleted.
  forgetAfter: '2027-06-30',
};

// Keep a copy of every student's progress on the server, under a random number
// and locked with their own key, so that a lost phone or a wiped browser loses
// nothing? false makes the whole site device-only, and its wording follows.
export const SERVER_COPY = true;

// Weeks are grouped into sets. A set closes with a test, and students submit their
// completion record once per set.
//
//   test       the test's name, as it reads mid-sentence
//   testDate   'YYYY-MM-DD', or null until it is known
//   testTime   'HH:MM' it starts (24-hour)
//   due        last day to submit the record; null means the day of the test
//   handInUrl  link to the assignment in the LMS, once it exists
export const SETS = [
  { set: 1, weeks: [1, 2, 3, 4, 5], test: 'Test 1', testDate: null, testTime: '18:00', due: null, handInUrl: null },
  { set: 2, weeks: [6, 7, 8, 9, 10, 11], test: 'the final exam', testDate: null, testTime: '18:00', due: null, handInUrl: null },
];

// Does each test also cover the sets before it?
export const CUMULATIVE = false;

// When each week's questions open, as 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM'. A
// week without a date opens as soon as it is published.
export const OPENS = {};

// The share right that counts as a finished week. Below it, the site suggests
// a retake; the best score is always the one kept.
export const GOAL = 0.7;

// ---------- reading it ----------

export const WEEKS = SETS.flatMap((s) => s.weeks);

export function setForWeek(week) {
  return SETS.find((s) => s.weeks.includes(Number(week))) ?? null;
}

// The moment a local date and time in TERM.zone happens, wherever this runs.
export function zoned(date, time = '00:00') {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TERM.zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  });
  const seenAt = (ms) => {
    const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  };
  let at = wanted;
  for (let i = 0; i < 2; i += 1) at += wanted - seenAt(at);
  return at;
}

export function opensAt(week) {
  const when = OPENS[week];
  if (!when) return null;
  const [date, time] = when.split('T');
  return zoned(date, time);
}

export function isOpen(week, now) {
  const at = opensAt(week);
  return at === null || now >= at;
}

export function testAt(s) {
  return s.testDate ? zoned(s.testDate, s.testTime) : null;
}

// The end of the last day to submit the record for a set.
export function dueBy(s) {
  const date = s.due ?? s.testDate;
  return date ? zoned(date, '23:59') + 59_999 : null;
}

// The next test a week's questions are on, for spacing reviews around it.
export function testFor(week, now) {
  const own = SETS.findIndex((s) => s.weeks.includes(Number(week)));
  if (own < 0) return null;
  const sets = CUMULATIVE ? SETS.slice(own) : [SETS[own]];
  return sets.map(testAt).find((at) => at !== null && at > now) ?? null;
}

// The set students are working toward: the first that can still be submitted.
export function currentSet(now) {
  return SETS.find((s) => { const by = dueBy(s); return by === null || by >= now; }) ?? SETS.at(-1);
}

// How many right answers a finished week of `total` questions takes.
export function goalFor(total) {
  return Math.ceil(GOAL * total - 1e-9);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Calendar dates, never instants: 'YYYY-MM-DD' → "Mar 9" / "Tuesday, March 9".
export function shortDate(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}`;
}
export function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`;
}

// "Test 1", "Final exam": the test's name on its own.
export function testTitle(s) {
  const name = s.test.replace(/^the /, '');
  return name[0].toUpperCase() + name.slice(1);
}

// "test-1": the part of the Progress page about this test, and the name of its
// practice test in the student's progress.
export function testKey(s) {
  return `test-${s.set}`;
}

// "weeks 1 to 5"
export function weekRange(s) {
  const [first, last] = [s.weeks[0], s.weeks.at(-1)];
  return first === last ? `week ${first}` : `weeks ${first} to ${last}`;
}
