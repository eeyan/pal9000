// Numbers, dates and lists as the site writes them. Moments are shown in the
// device's own time zone; class dates come from term.js, already in words.

const parts = (ms, options) => new Intl.DateTimeFormat('en-US', options).format(ms);

// "1 question", "5 questions"
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// "2", "2 and 3", "2, 3 and 4"
export function list(items) {
  const all = items.map(String);
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}

// "8:15 AM"
export const clock = (ms) => parts(ms, { hour: 'numeric', minute: '2-digit' });

// "Thursday, October 1"
export const day = (ms) => parts(ms, { weekday: 'long', month: 'long', day: 'numeric' });

// "October 1", with the year when it isn't this one
export function date(ms, now = Date.now()) {
  const otherYear = new Date(ms).getFullYear() !== new Date(now).getFullYear();
  return parts(ms, { month: 'long', day: 'numeric', ...(otherYear && { year: 'numeric' }) });
}

const midnight = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const daysApart = (ms, now) => Math.round((midnight(ms) - midnight(now)) / 86_400_000);

// When something comes back or is due: "today", "tomorrow", "on Thursday, October 1"
export function onDay(ms, now = Date.now()) {
  const days = daysApart(ms, now);
  if (days <= 0) return 'today';
  return days === 1 ? 'tomorrow' : `on ${day(ms)}`;
}

// When something was saved: "8:15 AM" for today, else "September 24 at 8:15 AM"
export function moment(ms, now = Date.now()) {
  return daysApart(ms, now) === 0 ? clock(ms) : `${date(ms, now)} at ${clock(ms)}`;
}
