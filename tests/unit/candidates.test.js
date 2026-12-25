import { describe, it, expect } from 'vitest';
import {
  batchStats, buildCandidatesDoc, describeBatch, fromStructured, lintLines, spreadLetters, validateCandidate,
} from '../../src/lib/candidates.js';

const DOC = "Carr - IT Doesn't Matter (2003).md";
const structured = (over = {}) => ({
  type: 'scenario-mcq',
  stem: "A firm weighs two options after reading Carr's 'IT Doesn't Matter'. Which one should the board choose?",
  correct: { text: 'Delay the purchase and cap upgrade costs', feedback: 'Carr says followers spend less and get more, so waiting is the defensive move.' },
  distractors: [
    { text: 'Buy now to capture a first-mover edge', feedback: 'Carr says that hope was unwarranted: rivals can buy the same thing.' },
    { text: 'Buy only if every rival has already bought', feedback: 'Imitating overspending is still overspending, whoever starts it.' },
    { text: 'Cancel all IT spending until returns are in', feedback: 'Essential spending continues in every firm that wants to stay open.' },
  ],
  answerPos: 2,
  selfExplainPrompt: 'Relate this to operational risk.',
  sourceDoc: DOC,
  sourceLoc: 'Part 7',
  sourceLabel: 'Carr, "IT Doesn\'t Matter" (Harvard Business Review, 2003)',
  ...over,
});
const build = (...items) => buildCandidatesDoc({ week: 2, questions: items.map(fromStructured), promptVersion: 'gen-v5', model: 'a-model', sourceNames: [DOC] });

describe('fromStructured', () => {
  it('puts the right answer where it was asked for, and each explanation under its letter', () => {
    const q = fromStructured(structured());
    expect(q.options.map((o) => o.key)).toEqual(['A', 'B', 'C', 'D']);
    expect(q.answer).toBe('C');
    expect(q.options[2].text).toBe('Delay the purchase and cap upgrade costs');
    expect(q.distractorFeedback.map((d) => d.key)).toEqual(['A', 'B', 'D']);
    expect(q.feedbackCorrect).toMatch(/defensive/);
  });

  it('leaves a question alone that came from the API', () => {
    const q = fromStructured(structured());
    expect(fromStructured(q)).toBe(q);
  });
});

describe('validateCandidate', () => {
  it('accepts a complete question', () => {
    expect(validateCandidate(fromStructured(structured()), [DOC])).toBeNull();
  });
  it('rejects one that cites a document the week does not have, or has nothing to think about', () => {
    expect(validateCandidate(fromStructured(structured({ sourceDoc: 'nope.md' })), [DOC])).toMatch(/not a provided source/);
    expect(validateCandidate(fromStructured(structured({ selfExplainPrompt: null })), [DOC])).toMatch(/selfExplainPrompt/);
  });
});

describe('buildCandidatesDoc', () => {
  it('numbers the questions and keeps a malformed one away from the curator', () => {
    const doc = build(structured(), structured({ sourceDoc: 'nope.md' }));
    expect(doc.questions.map((q) => [q.id, q.status])).toEqual([['w02-c01', 'candidate'], ['w02-c02', 'rejected: malformed']]);
    expect(doc.questions[0].feedback.C).toBeUndefined();
    expect(doc.questions[0].feedback.A).toMatch(/unwarranted/);
  });

  it('keeps the name of the source for students, and what will go out of date', () => {
    const [plain, dated] = build(structured(), structured({ dated: 'Built on a 2027 interview.' })).questions;
    expect(plain.source.label).toBe('Carr, "IT Doesn\'t Matter" (Harvard Business Review, 2003)');
    expect(plain).not.toHaveProperty('dated');
    expect(dated.dated).toBe('Built on a 2027 interview.');
  });

  it('writes every title with the same quotes, whatever the reading used', () => {
    const [q] = build(structured({ stem: 'In Carr’s “IT Doesn’t Matter”, which firms pay the most for new technology?' })).questions;
    expect(q.stem).toBe('In Carr\'s "IT Doesn\'t Matter", which firms pay the most for new technology?');
  });
});

describe('spreadLetters', () => {
  const week = (answers, over = {}) => answers.split('').map((answer, i) => {
    const { questions: [q] } = build(structured({ answerPos: 'ABCD'.indexOf(answer), ...over }));
    return { ...q, id: `w02-q${String(i + 1).padStart(2, '0')}` };
  });
  const letters = (questions) => questions.map((q) => q.answer).join('');
  const byText = (q) => Object.fromEntries(q.options.map((o) => [o.text, q.feedback[o.key === q.answer ? 'correct' : o.key]]));

  it('leaves no letter that is right much more often than another', () => {
    for (const answers of ['AAAAAAAAAAAA', 'ACABBCBBBBCC', 'DDDDDDDCBA']) {
      const spread = letters(spreadLetters(week(answers)));
      const counts = ['A', 'B', 'C', 'D'].map((k) => spread.split(k).length - 1);
      expect(Math.max(...counts) - Math.min(...counts), `${answers} became ${spread}`).toBeLessThanOrEqual(2);
    }
  });

  it('keeps every answer with its own explanation, and the same answer right', () => {
    const before = week('AAAAAAAAAAAA');
    const after = spreadLetters(before);
    expect(letters(after)).not.toBe(letters(before));
    after.forEach((q, i) => {
      expect(byText(q)).toEqual(byText(before[i]));
      expect(q.options.map((o) => o.key)).toEqual(['A', 'B', 'C', 'D']);
      expect(q.options.find((o) => o.key === q.answer).text).toBe('Delay the purchase and cap upgrade costs');
    });
  });

  it('changes nothing in a week that is mixed well, so the order the author chose stays', () => {
    const questions = week('ABCDABCDABC');
    expect(spreadLetters(questions)).toEqual(questions);
  });

  it('fits new questions to those the week already has', () => {
    expect(letters(spreadLetters(week('AA'), week('ABCABCABC')))).toBe('DD');
  });

  it('leaves amounts in order of size', () => {
    const amounts = { correct: { text: '$10', feedback: 'The fee is paid once a year, for ten seats at a dollar each.' }, distractors: ['$20', '$30', '$40'].map((text) => ({ text, feedback: 'This counts the seats more than once in the same year.' })) };
    expect(letters(spreadLetters(week('AAAAAAAA', amounts)))).toBe('AAAAAAAA');
  });
});

describe('what is said about a batch', () => {
  it('counts letters, types and lengths', () => {
    const s = batchStats(build(structured(), structured({ answerPos: 0, type: 'definitional' })).questions);
    expect(s.keys).toEqual({ A: 1, B: 0, C: 1, D: 0 });
    expect(s.types).toEqual({ 'scenario-mcq': 1, definitional: 1 });
    expect([s.longestCorrect, s.shortestCorrect]).toEqual([0, 0]);
  });

  it('lists what has to be fixed before the review, but not for a rejected question', () => {
    const vague = { stem: 'As we saw in class, this firm waits. Which option should the board choose?' };
    const doc = build(structured(), structured(vague), structured({ ...vague, sourceDoc: 'nope.md' }));
    expect(lintLines(doc.questions, 'errors')).toEqual([expect.stringContaining('w02-c02: question refers to what happened in class')]);
    const text = describeBatch(doc, 'the-file.yaml');
    expect(text).toMatch(/Fix these in the-file\.yaml before the review:\n {2}w02-c02/);
    expect(text).toMatch(/Rejected as malformed: w02-c03/);
    expect(text).toMatch(/Next: node scripts\/review\.js 2$/);
  });

  it('says nothing about fixing when there is nothing to fix', () => {
    expect(describeBatch(build(structured()), 'the-file.yaml')).not.toMatch(/Fix these|second look/);
  });
});
