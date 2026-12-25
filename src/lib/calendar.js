// /calendar.ics: when the semester's tests are, for a student's own calendar, in
// the format that calendar apps read (RFC 5545).
//
// A date can be corrected and the file opened again. An app then knows an event by
// its UID and keeps the one with the higher SEQUENCE. So a UID says which test an
// event is about and never when it is, and SEQUENCE is the minute in which the site
// was built: a corrected date always comes from a later build.
//
// Events have a start and no end. The site knows when a test begins, not how long
// it takes.

import { practiceTestDay } from '../assets/js/status.js';
import { longDate, TERM, testAt, testKey, testTitle, weekRange } from '../assets/js/term.js';

// How New York sets its clocks, for apps that don't know the zone by name. It is
// also what makes a calendar without any events a valid one.
const ZONE = `BEGIN:VTIMEZONE
TZID:${TERM.zone}
BEGIN:DAYLIGHT
DTSTART:20070311T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
TZNAME:EDT
END:DAYLIGHT
BEGIN:STANDARD
DTSTART:20071104T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
TZNAME:EST
END:STANDARD
END:VTIMEZONE`.split('\n');

// `sets` as in term.js. `origin` is the site's address and `now` the time of the build.
export function calendar(sets, { origin, now }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PAL 9000//Course dates//EN',
    `X-WR-CALNAME:${escaped(`${TERM.course} ${TERM.label}`)}`,
    ...ZONE,
    ...sets.filter((s) => s.testDate).flatMap((s) => eventsOf(s, origin)).flatMap((e) => eventLines(e, now)),
    'END:VCALENDAR',
  ];
  return lines.map((line) => `${folded(line)}\r\n`).join('');
}

function eventsOf(s, origin) {
  const key = testKey(s);
  const otherDay = s.due && s.due !== s.testDate;
  const submit = (by) => `Submit your completion record for ${weekRange(s)} on ${TERM.lms} by ${by}: ${origin}/progress/#${key}`;
  const events = [{
    id: `${key}-practice`,
    start: allDay(practiceTestDay(s)),
    title: `Practice test for ${s.test} opens`,
    text: `Mixed questions, with the results at the end: ${origin}/practice-test/#${key}`,
  }, {
    id: key,
    start: at(testAt(s)),
    title: testTitle(s),
    text: submit(otherDay ? longDate(s.due) : 'the end of this day'),
  }];
  if (otherDay) {
    events.push({
      id: `${key}-submit`,
      start: allDay(s.due),
      title: `Last day to submit for ${s.test}`,
      text: submit('the end of this day'),
    });
  }
  return events;
}

// TRANSPARENT: a reminder shouldn't show a student as busy for the whole day.
const eventLines = ({ id, start, title, text }, now) => [
  'BEGIN:VEVENT',
  `UID:${TERM.id}-${id}@pal9000`,
  `DTSTAMP:${new Date(now).toISOString().replace(/[-:]|\.\d+/g, '')}`,
  `SEQUENCE:${Math.floor(now / 60_000)}`,
  `DTSTART${start}`,
  `SUMMARY:${escaped(`${TERM.course}: ${title}`)}`,
  `DESCRIPTION:${escaped(text)}`,
  'TRANSP:TRANSPARENT',
  'END:VEVENT',
];

// A moment as the clock on the classroom wall shows it. (Swedes write
// "2027-03-09 18:00:00", which is nearly what is needed.)
function at(ms) {
  const clock = new Intl.DateTimeFormat('sv', { timeZone: TERM.zone, dateStyle: 'short', timeStyle: 'medium' }).format(ms);
  return `;TZID=${TERM.zone}:${clock.replace(/[-:]/g, '').replace(' ', 'T')}`;
}

const allDay = (date) => `;VALUE=DATE:${date.replaceAll('-', '')}`;

const escaped = (text) => text.replace(/[\\;,]/g, '\\$&');

// A line has 75 bytes at most. A longer one goes on in the next, after a space.
function folded(line) {
  let out = '';
  let room = 75;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (size > room) {
      out += '\r\n ';
      room = 74;
    }
    out += char;
    room -= size;
  }
  return out;
}
