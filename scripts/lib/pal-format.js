// Times and sizes, the way the instructor's commands print them.
import { TERM } from '../../src/assets/js/term.js';

// "Tue, Mar 2, 2027, 3:30 AM ET": where the class is, whatever this machine is set to
export const when = (ms) => new Intl.DateTimeFormat('en-US', {
  timeZone: TERM.zone,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'shortGeneric',
}).format(ms);

// "24.1 MB", "12 KB"
export const size = (bytes) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`);
