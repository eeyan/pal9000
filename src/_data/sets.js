import { SETS, setHeading, shortDate, weekRange } from '../assets/js/sets.js';

// On the page the date and checkpoint ("DEC 15 (FINAL EXAM)") stay on one
// line: the heading wraps on phones, and "OCT / 6" split across lines reads
// badly. The completion log keeps plain spaces (setHeading as-is).
const NBSP = ' ';
function pageHeading(s) {
  const tail = `${s.dueLabel ?? shortDate(s.checkpointDate)} (${s.checkpoint})`;
  return setHeading(s).replace(tail, tail.replaceAll(' ', NBSP));
}

// Default export ONLY (see CLAUDE.md gotcha on Eleventy data files).
export default function () {
  return SETS.map((s) => ({ ...s, heading: pageHeading(s), range: weekRange(s), dateShort: shortDate(s.checkpointDate) }));
}
