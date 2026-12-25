// Codes as people meet them: in groups of four on a screen, in a message they once
// sent themselves, and typed or pasted back in whatever form. And what went wrong
// with one, in words.

import { TERM } from './term.js';
import { count } from './words.js';

const LENGTHS = { 8: 'code', 20: 'key' }; // from another device; the recovery key

const groups = (code) => code.match(/.{1,4}/g);
// "7KQ4-M2XP"
export const grouped = (code) => groups(code).join('-');
// The same for a screen reader, which would try to say it as a word: "7 K Q 4, M 2 X P"
export const spelled = (code) => groups(code).map((group) => [...group].join(' ')).join(', ');

export const connectLink = (code, origin) => `${origin}/connect/#${code}`;

// The recovery key as it is copied and sent. It has to explain itself: it will be
// found again months later, by someone who has just lost everything.
export function keyMessage(key, origin) {
  return `PAL 9000 recovery key, ${TERM.label}: ${grouped(key)}\nOpen ${origin}/connect/ and enter it, or use this link: ${connectLink(key, origin)}`;
}

// What was typed or pasted → { code, kind }: without spaces and dashes, and what it
// must be, going by its length: 'code', 'key' or null. The whole message above will
// do, and so will the link in it.
export function codeIn(text) {
  const linked = /\/connect\/?#([\w-]+)/.exec(text)?.[1];
  const inGroups = /(?:^|[^0-9a-z])((?:[0-9a-z]{4}[\s\p{Pd}]{1,3}){4}[0-9a-z]{4})(?![0-9a-z])/iu.exec(text)?.[1];
  const code = (linked ?? inGroups ?? text).replace(/[^0-9a-z]/gi, '').toUpperCase();
  return { code, kind: LENGTHS[code.length] ?? null };
}

const WHY = {
  offline: 'There is no connection right now. Connect to the internet, then try again.',
  unreachable: 'The site is not answering right now. Try again in a few minutes.',
  'no-record': 'Nothing is saved online yet.',
  disconnected: 'This device is not connected to your saved progress any more.',
  erased: 'Your progress was deleted online, from another device.',
  'term-over': 'The semester is over, and the progress saved online has been deleted, as announced.',
  'other-term': 'This page is out of date. Reload it, then try again.',
  'not-saved': 'Your latest work is not saved online yet, so nothing was removed. Connect to the internet, then try again.',
  'not-kept': 'This browser could not store it, so nothing was changed.',
  'no-copy': 'This copy is no longer there.',
  'not-removed': 'This browser does not let the site at its storage any more, so nothing was removed. Look for cookies and site data in the browser’s settings, then try again.',
  'look-first': 'There is more progress for this browser than this page has shown. Reload the page, look at it, then try again.',
};

// For anything sync.js answers with an error. `retryAfter` is in seconds.
export function why({ error, retryAfter = 3600 }) {
  if (error === 'too-many') return `There were too many tries from your network. Try again in ${count(Math.ceil(retryAfter / 60), 'minute')}.`;
  return WHY[error] ?? 'That did not work. Try again in a few minutes.';
}
