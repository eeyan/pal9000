// What a completion record is worth, and when scripts/verify.js leaves a record to
// the instructor. Nothing here is part of the site, which never says what a record is
// worth.
import { join } from 'node:path';

// For each set (src/assets/js/term.js): the points for a complete week, and the most
// there is to get.
export const WORTH = {
  1: { perWeek: 1, max: 5 },
  2: { perWeek: 1, max: 5 },
};

// Two students who finished this many of the same weeks in the same minutes with the
// same scores both wait for a decision: that is what copied progress looks like. One
// such week is pointed out, and counts. In a class of 70, that happens to one to three
// pairs by chance before a test, most of all when many do their weeks the night before.
export const SHARED_WEEKS = 2;

// Weeks that took less than this for each question are pointed out, and count.
export const SECONDS_PER_QUESTION = 10;

// The instructor's decisions about single students. They are in a file that git
// ignores, because this repository is public:
//
//   {
//     "1": {
//       "20417": { "weeks": [1, 2, 4], "why": "lost week 4 with the phone" }
//     }
//   }
//
// For set 1 and the student with this id, these weeks count and no others, whatever
// the record says; [] is for none. verify.js prints the ids, and lines to start from.
// A student without an id, in a text file on its own, goes by name.
export const DECISIONS = join(import.meta.dirname, 'grading.local.json');
