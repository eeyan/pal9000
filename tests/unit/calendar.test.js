// Reads /calendar.ics back the way a calendar app does: from the text alone, with
// the rules it brings for the time zone.
import { describe, expect, it } from 'vitest';
import site from '../../src/_data/site.js';
import { calendar } from '../../src/lib/calendar.js';
import { practiceTestOpen } from '../../src/assets/js/status.js';
import { SETS, TERM, testAt, zoned } from '../../src/assets/js/term.js';

const BUILT = Date.UTC(2027, 0, 25, 15, 4, 5);
const make = (sets, now = BUILT) => calendar(sets, { origin: site.origin, now });
const set = (more) => ({ set: 1, weeks: [1, 2, 3, 4, 5], test: 'Test 1', testDate: '2027-03-09', testTime: '18:00', due: null, handInUrl: null, ...more });

// In a text, a comma, a semicolon or a backslash has a backslash in front of it.
// An app that finds one without can stop reading there: here it becomes a question mark.
const TEXTS = ['X-WR-CALNAME', 'SUMMARY', 'DESCRIPTION'];
const read = (name, value) => (TEXTS.includes(name) ? value.replace(/\\([\\;,])|[\\;,]/g, (all, char) => char ?? '?') : value);

function parse(ics) {
  const root = { parts: [] };
  const open = [root];
  for (const line of ics.replace(/\r\n /g, '').split('\r\n').slice(0, -1)) {
    const [, name, params, value] = /^([A-Z-]+)((?:;[A-Z]+=[^;:]+)*):(.*)$/.exec(line);
    if (name === 'BEGIN') {
      const part = { kind: value, parts: [] };
      open.at(-1).parts.push(part);
      open.push(part);
    } else if (name === 'END') {
      expect(open.pop().kind).toBe(value);
    } else {
      open.at(-1)[name] = { params, value: read(name, value) };
    }
  }
  expect(open).toEqual([root]);
  const [cal] = root.parts;
  return { cal, zone: cal.parts.find((p) => p.kind === 'VTIMEZONE'), events: cal.parts.filter((p) => p.kind === 'VEVENT') };
}

const numbers = (clock) => /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)$/.exec(clock).slice(1).map(Number);

// The moment a local time happens, by the zone's rules in the file: the change of
// the clocks that came last before it says how far from UTC it is.
function momentOf({ DTSTART: { params, value } }, zone) {
  expect(params).toBe(`;TZID=${zone.TZID.value}`);
  const [year, month, ...rest] = numbers(value);
  const local = Date.UTC(year, month - 1, ...rest);
  const changes = [year - 1, year].flatMap((y) => zone.parts.map((rule) => {
    const [, inMonth, nth] = /^FREQ=YEARLY;BYMONTH=(\d+);BYDAY=(\d)SU$/.exec(rule.RRULE.value).map(Number);
    const [, , , hour] = numbers(rule.DTSTART.value);
    const firstSunday = 1 + ((7 - new Date(Date.UTC(y, inMonth - 1, 1)).getUTCDay()) % 7);
    return { at: Date.UTC(y, inMonth - 1, firstSunday + 7 * (nth - 1), hour), offset: Number(rule.TZOFFSETTO.value) / 100 };
  }));
  return local - changes.filter((c) => c.at <= local).sort((a, b) => b.at - a.at)[0].offset * 3_600_000;
}

const titled = (events, title) => events.find((e) => e.SUMMARY.value === `${TERM.course}: ${title}`);

describe('the dates in a student\'s calendar', () => {
  it.each([
    ['2027-03-09', '2027-02-23'], ['2027-03-16', '2027-03-02'], ['2027-11-02', '2027-10-19'], ['2027-11-09', '2027-10-26'],
  ])('a test on %s is at the hour it happens, whatever the clocks do around it', (testDate, twoWeeksBefore) => {
    const s = set({ testDate });
    const { zone, events } = parse(make([s]));
    expect(momentOf(titled(events, 'Test 1'), zone)).toBe(testAt(s));

    // The practice test opens on the site at the beginning of the day the calendar says.
    expect(titled(events, 'Practice test for Test 1 opens').DTSTART).toEqual({ params: ';VALUE=DATE', value: twoWeeksBefore.replaceAll('-', '') });
    const opens = zoned(twoWeeksBefore);
    const weeks = s.weeks.map((week) => ({ week, ids: [] }));
    expect([opens - 1000, opens + 1000].map((now) => practiceTestOpen(s, weeks, now))).toEqual([false, true]);
  });

  it('the last day to submit is there when it is not the day of the test, and doesn\'t make the student look busy', () => {
    const { events } = parse(make([set({ due: '2027-03-12' })]));
    const last = titled(events, 'Last day to submit for Test 1');
    expect(last.DTSTART).toEqual({ params: ';VALUE=DATE', value: '20270312' });
    expect(last.TRANSP.value).toBe('TRANSPARENT');
    expect(titled(events, 'Test 1').DESCRIPTION.value).toContain('by Friday, March 12:');

    for (const due of [null, '2027-03-09']) {
      const same = parse(make([set({ due })])).events;
      expect(same).toHaveLength(2);
      expect(titled(same, 'Test 1').DESCRIPTION.value).toContain('by the end of this day:');
    }
  });

  it('every date says what to do, and where', () => {
    const { events } = parse(make([set({ due: '2027-03-12' })]));
    expect(events.map((e) => e.DESCRIPTION.value.split(': '))).toEqual([
      ['Mixed questions, with the results at the end', `${site.origin}/practice-test/#test-1`],
      [`Submit your completion record for weeks 1 to 5 on ${TERM.lms} by Friday, March 12`, `${site.origin}/progress/#test-1`],
      [`Submit your completion record for weeks 1 to 5 on ${TERM.lms} by the end of this day`, `${site.origin}/progress/#test-1`],
    ]);
  });

  it('a corrected date replaces the old one when the file is opened again', () => {
    const two = [set({}), set({ set: 2, test: 'the final exam', testDate: '2027-05-25' })];
    const before = parse(make(two)).events;
    const after = parse(make([two[0], { ...two[1], testDate: '2027-05-27' }], BUILT + 60_000)).events;
    const ids = before.map((e) => e.UID.value);
    expect(new Set(ids).size).toBe(4);
    expect(after.map((e) => e.UID.value)).toEqual(ids);
    after.forEach((e, i) => {
      expect(Number(e.SEQUENCE.value)).toBeGreaterThan(Number(before[i].SEQUENCE.value));
      expect(e.DTSTAMP.value > before[i].DTSTAMP.value).toBe(true);
    });
    expect(titled(after, 'Final exam').DTSTART.value).toBe('20270527T180000');
  });

  it('a name with commas, accents or a long title arrives as it was written', () => {
    const test = 'the oral exam; “Übung, Stratégie” \\ part 2, with a title that takes more than one line of the file: 日本語の試験';
    const ics = make([set({ test })]);
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(ics.replaceAll('\r\n', '')).not.toMatch(/[\r\n\ufffd]/);
    expect(titled(parse(ics).events, `Practice test for ${test} opens`)).toBeTruthy();
  });

  it('opens without an error while no date is known', () => {
    const { cal, zone, events } = parse(make([set({ testDate: null })]));
    expect(cal.VERSION.value).toBe('2.0');
    expect(zone.parts).toHaveLength(2);
    expect(events).toEqual([]);
  });
});

it('this semester\'s own dates can be read back', () => {
  const { zone, events } = parse(make(SETS));
  const dated = SETS.filter((s) => s.testDate);
  expect(events.filter((e) => e.UID.value.endsWith('-practice@pal9000'))).toHaveLength(dated.length);
  for (const s of dated) expect(events.filter((e) => /^;TZID/.test(e.DTSTART.params)).map((e) => momentOf(e, zone))).toContain(testAt(s));
});
