// /calendar.ics, which the Progress page links to once there are dates.
import { SETS } from './assets/js/term.js';
import { calendar } from './lib/calendar.js';

export const data = { permalink: '/calendar.ics', eleventyExcludeFromCollections: true };

export const render = ({ site }) => calendar(SETS, { origin: site.origin, now: Date.now() });
