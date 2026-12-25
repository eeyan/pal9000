// What a message to the instructor can be about, in the words students choose from.
// The form shows them (report.js), the server takes nothing else (server/feedback.js),
// and the instructor reads them (scripts/lib/digest.js).

export const ABOUT = {
  question: {
    wrong: 'The answer looks wrong',
    unclear: 'The wording is unclear',
    typo: 'There is a typo',
    lost: 'I still do not understand it',
    other: 'Something else',
  },
  site: {
    broken: 'Something does not work',
    missing: 'Some of my work is missing',
    idea: 'I have a suggestion',
    other: 'Something else',
  },
};

// "There is a typo" under a question says something without another word.
export const needsText = (kind, about) => kind === 'site' || about === null || about === 'other';

export const TEXT_MAX = 2000;
