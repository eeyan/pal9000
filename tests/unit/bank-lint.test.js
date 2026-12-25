import { describe, it, expect } from 'vitest';
import { lintQuestion, lintWeek } from '../../src/lib/bank-lint.js';

// A question with nothing to say about it. Each test spoils one part.
const question = (over = {}) => ({
  id: 'w02-q01',
  type: 'scenario-mcq',
  status: 'accepted',
  stem: "A retailer has read Carr's 'IT Doesn't Matter' and plans to replace its payment system. What should its board do first?",
  options: [
    { key: 'A', text: 'Buy early to stay ahead of its rivals' },
    { key: 'B', text: 'Wait until the technology is cheaper' },
    { key: 'C', text: 'Build the system with its own people' },
    { key: 'D', text: 'Stop all spending on new technology' },
  ],
  answer: 'B',
  feedback: {
    correct: 'Carr says that firms who follow spend less and get more, so patience is the safer course here.',
    A: 'This treats a shared technology as an edge. Rivals can buy the same thing within months.',
    C: 'Building makes sense for something that sets a firm apart, and payments do not.',
    D: 'Carr wants firms to manage costs and risks. A shop still needs to take payments.',
  },
  selfExplainPrompt: 'How does this fit with what Porter says about advantages that rivals can copy?',
  source: { doc: 'Carr - IT Doesn\'t Matter (2003).md', loc: 'Part 7', label: 'Carr, "IT Doesn\'t Matter" (Harvard Business Review, 2003)' },
  ...over,
});
const answers = (...texts) => question().options.map((o, i) => ({ ...o, text: texts[i] ?? o.text }));
const feedback = (over) => ({ ...question().feedback, ...over });
const errors = (over) => lintQuestion(question(over)).errors.join('\n');
const warnings = (over) => lintQuestion(question(over)).warnings.join('\n');

it('has nothing to say about a good question', () => {
  expect(lintQuestion(question())).toEqual({ errors: [], warnings: [] });
});

describe('errors: the question has to be fixed before anyone sees it', () => {
  it.each([
    ['the second option fits this case better than any other one'],
    ['Option B is what most firms would do in this situation'],
    ['both A and C describe what the firm did before the crisis'],
    ['a firm that did all of the above would still have no edge'],
  ])('a place or a letter is wrong once the page mixes the answers: %s', (text) => {
    expect(errors({ feedback: feedback({ A: text }) })).toMatch(/feedback for A refers to an answer by its place or letter/);
  });

  it('says where the problem is, in every text a student reads', () => {
    const talk = 'As we saw in class, firms that follow spend less.';
    expect(errors({ stem: `${talk} What should the board do first?` })).toMatch(/^question refers to what happened in class/);
    expect(errors({ options: answers(talk) })).toMatch(/^answer A refers/m);
    expect(errors({ feedback: feedback({ correct: talk }) })).toMatch(/^feedback for the right answer refers/);
    expect(errors({ selfExplainPrompt: talk })).toMatch(/^reflection question refers/);
  });

  it.each([
    ["the instructor's main point was that followers spend less"],
    ['a student suggested that the firm could wait for a year'],
    ['the class discussion of Porter (2001) came to the same end'],
    ['this is the framework of the Week 3 reading on strategy'],
    ['the drawing on slide 14 shows the same five forces again'],
    ['the firm recently bought a rival with a system of its own'],
    ['this week the company said that it would close its stores'],
  ])('a student next term has not been there: %s', (text) => {
    expect(errors({ feedback: feedback({ D: text }) })).toMatch(/feedback for D (refers to|uses)/);
  });

  it.each([
    ['The class slides for Chapter 7 call this a barrier to entry.'],
    ['This class of assets loses value faster than the others do.'],
    ['First class service costs the airline more than it earns.'],
    ['Porter says that the last weeks of a project cost the most.'],
    ['A vitamin deficiency is the example that plan B stands for.'],
  ])('ordinary words are left alone: %s', (text) => {
    expect(errors({ feedback: feedback({ D: text }) })).toBe('');
  });

  it.each([
    ['Carr says that **followers** spend less and get more.'],
    ['Carr says that followers spend  less and get more too.'],
    ['Carr says that followers’ costs are lower than others.'],
    ['Carr says that followers spend less &amp; get more too.'],
  ])('the page would show this as it is: %s', (text) => {
    expect(errors({ feedback: feedback({ correct: text }) })).toMatch(/has formatting|has a character/);
  });

  it('a long quotation may be copied from the source, two quoted titles are not one', () => {
    const copied = 'He wrote: "the key to success for most firms is no longer to look for an edge but to manage their costs and their risks with care" and went on.';
    expect(errors({ feedback: feedback({ correct: copied }) })).toMatch(/quotes more than 15 words/);
    const titles = 'In "Why Software Is Eating the World" Andreessen describes how the largest bookseller in the world came to be a software company, and Carr\'s "IT Doesn\'t Matter" says otherwise.';
    expect(errors({ feedback: feedback({ correct: titles }) })).toBe('');
  });

  it('the page sets the last sentence in bold, so that has to be the question', () => {
    expect(errors({ stem: "A retailer has read Carr's 'IT Doesn't Matter'. Choose what its board should do first." })).toMatch(/does not end with a question mark/);
    expect(errors({ stem: "A retailer has read Carr's 'IT Doesn't Matter' and works with Acme Inc. on payments. what should its board do first?" })).toMatch(/cannot tell the question from the story/);
  });

  it('a wrong answer without an explanation teaches nothing', () => {
    expect(errors({ feedback: feedback({ C: undefined }) })).toMatch(/feedback for C is missing or too short/);
    expect(errors({ feedback: feedback({ correct: 'Correct. Well done.' }) })).toMatch(/feedback for the right answer is missing or too short/);
  });

  it('students see the source by name, never as a file', () => {
    expect(errors({ source: { doc: 'a.pdf', loc: 'p. 1' } })).toMatch(/no name for students/);
    expect(errors({ source: { doc: 'a.pdf', loc: 'p. 1', label: 'Ch11_slides.pdf' } })).toMatch(/looks like a file name/);
  });

  it('two answers that differ in a comma are the same answer', () => {
    expect(errors({ options: answers('Buy early, to stay ahead of its rivals', undefined, 'Buy early to stay ahead of its rivals.') })).toMatch(/differ only in punctuation/);
  });

  it('the longest answer is the first one a student who is guessing picks', () => {
    expect(errors({ options: answers(undefined, 'Wait until the technology gets cheaper and the firms that went first have found the mistakes') })).toMatch(/clearly the longest/);
    // A set of short terms has the lengths it has.
    const terms = { stem: 'In terms of Chapter 8, which force keeps new firms away from this market?', options: answers('Rivalry', 'Threat of new entrants', 'Buyer power', 'Substitutes') };
    expect(errors(terms)).toBe('');
  });
});

describe('warnings: the curator has a second look', () => {
  it('the right answer stands out by its form', () => {
    expect(warnings({ options: answers(undefined, 'Wait until the technology gets a lot cheaper') })).toMatch(/right answer is the longest/);
    expect(warnings({ options: answers(undefined, 'Wait, since the price will usually fall') })).toMatch(/only the right answer is cautious/);
    expect(warnings({ options: answers(undefined, 'Wait, since the price is going to fall') })).toMatch(/only the right answer gives a reason/);
    expect(warnings({ options: answers('Buy early, before rivals', undefined, undefined, 'Stop all of its spending on any new technology') })).toMatch(/uneven in length/);
  });

  it('a word of the question leads to the right answer', () => {
    const stem = "A retailer has read Carr's 'IT Doesn't Matter' and runs a warehouse. What should its board do first?";
    const right = 'Wait for cheaper warehouse technology';
    expect(warnings({ stem, options: answers(undefined, right) })).toMatch(/repeats a word of the question: warehouse/);
    expect(warnings({ stem, options: answers('Buy early for its largest warehouses', right) })).toBe('');
  });

  it('the source being silent is no reason why an answer is wrong', () => {
    expect(warnings({ feedback: feedback({ D: 'The article does not mention this. Nothing in the case suggests it either.' }) })).toMatch(/feedback for D only says that the source does not say so/);
    expect(warnings({ feedback: feedback({ D: 'The article does not mention this. It treats spending as something to manage, not to stop.' }) })).toBe('');
  });

  it('an abbreviation has to be spelled out once', () => {
    const ask = 'What should its board do first?';
    expect(warnings({ stem: `A retailer has read Carr's 'IT Doesn't Matter' and plans to buy an ERP system. ${ask}` })).toMatch(/ERP is never spelled out/);
    expect(warnings({ stem: `A retailer has read Carr's 'IT Doesn't Matter' and plans to buy an enterprise resource planning (ERP) system. ${ask}` })).toBe('');
  });

  it('a question is hard to place or to read', () => {
    expect(warnings({ stem: 'A retailer has read the article and plans to replace its payment system. What should its board do first?' })).toMatch(/does not name its source/);
    expect(warnings({ stem: `Carr's 'IT Doesn't Matter' is on the reading list. ${'What should a retailer that plans to replace its payment system with a new one '.repeat(2)}do first?` })).toMatch(/the question itself has \d+ words/);
    expect(warnings({ stem: `${'A retailer has shops in many cities and sells online too. '.repeat(8)}After Carr's 'IT Doesn't Matter', what should its board do first?` })).toMatch(/\d+ words together/);
  });

  it('a form of question that did not work with students before', () => {
    expect(warnings({ stem: "Which of the following is true, according to Carr's 'IT Doesn't Matter'?" })).toMatch(/which statement is true/);
    expect(warnings({ options: answers('Yes, the edge will last for years', 'No, the edge is going to be copied', 'Yes, its rivals are much too slow', 'No, the costs are going to go up') })).toMatch(/yes or no with a reason/);
    expect(warnings({ options: answers('ERP', 'CRM', 'SCM', 'TPS') })).toMatch(/bare acronyms/);
    expect(warnings({ options: answers('Nothing, the old system still works') })).toMatch(/easy to rule out/);
  });
});

describe('lintWeek: what shows only in several questions together', () => {
  const week = (n, over) => Array.from({ length: n }, (_, i) => question(over(i)));
  const inOrder = (i) => ({ answer: 'ABCD'[i % 4] });

  it('one letter that is nearly always right', () => {
    expect(lintWeek(week(12, inOrder)).errors).toEqual([]);
    expect(lintWeek(week(12, (i) => ({ answer: i < 7 ? 'C' : 'A' }))).errors).toEqual(['C is the right answer to 7 of 12 questions']);
  });

  it('a right answer that can be told by being short', () => {
    const short = { options: answers(undefined, 'Wait for a while') };
    expect(lintWeek(week(12, (i) => (i < 4 ? { ...short } : {}))).warnings).toEqual([]);
    expect(lintWeek(week(12, (i) => (i < 5 ? { ...short } : {}))).warnings).toEqual(['the right answer is the shortest one in 5 of 12 questions, where chance gives a quarter']);
  });

  it('says nothing about a handful of questions, where it is chance', () => {
    expect(lintWeek(week(5, () => ({ answer: 'C' })))).toEqual({ errors: [], warnings: [] });
  });
});
