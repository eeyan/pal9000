import { describe, expect, it } from 'vitest';
import { emptyDoc, moveOnInSitting, pickInSitting, sitting, startSitting } from '../../src/assets/js/doc.js';
import { arrange, gist, position, splitStem, tally } from '../../src/assets/js/sitting.js';
import { loadBank } from '../../src/lib/bank.js';

const T0 = Date.parse('2027-02-02T18:00:00Z');
const question = (id) => ({ id, answer: 'B', options: ['A', 'B', 'C', 'D'].map((key) => ({ key, text: `${id} ${key}` })) });
const IDS = ['w01-q01', 'w01-q02', 'w01-q03'];
const questions = new Map(IDS.map((id) => [id, question(id)]));

// Go through a sitting the way the page does: answer, look at the result, go on.
function sit({ atEnd = false, bank = questions } = {}) {
  let doc = startSitting(emptyDoc('SP2027'), 'week-1', { ids: IDS, atEnd }, T0);
  let now = T0;
  const s = () => sitting(doc, 'week-1');
  return {
    get s() { return s(); },
    get at() { return position(s(), bank); },
    answer(pick) { doc = pickInSitting(doc, 'week-1', position(s(), bank).id, pick, now += 1000); },
    goOn() { doc = moveOnInSitting(doc, 'week-1', now += 1000); },
  };
}

describe('where a student is in a sitting', () => {
  it('goes through every question, shows each result, then tries the missed ones again', () => {
    const run = sit();
    const steps = [];
    for (const pick of ['B', 'A', 'C', 'B', 'D']) {
      steps.push(run.at);
      run.answer(pick);
      steps.push(run.at);
      run.goOn();
    }
    const [q1, q2, q3] = IDS;
    expect(steps).toEqual([
      { phase: 'ask', id: q1, n: 1, of: 3, again: false }, { phase: 'result', id: q1, n: 1, of: 3, again: false },
      { phase: 'ask', id: q2, n: 2, of: 3, again: false }, { phase: 'result', id: q2, n: 2, of: 3, again: false },
      { phase: 'ask', id: q3, n: 3, of: 3, again: false }, { phase: 'result', id: q3, n: 3, of: 3, again: false },
      { phase: 'ask', id: q2, n: 1, of: 2, again: true }, { phase: 'result', id: q2, n: 1, of: 2, again: true },
      { phase: 'ask', id: q3, n: 2, of: 2, again: true }, { phase: 'result', id: q3, n: 2, of: 2, again: true },
    ]);
    expect(run.at).toEqual({ phase: 'done' });
    expect(tally(run.s, questions)).toMatchObject({ total: 3, answered: 3, right: 1, missed: [q2, q3], complete: true });
  });

  it('a practice test shows no results on the way and gives no second tries', () => {
    const run = sit({ atEnd: true });
    for (const pick of ['A', 'A', 'A']) {
      expect(run.at.phase).toBe('ask');
      run.answer(pick);
    }
    expect(run.at).toEqual({ phase: 'done' });
  });

  it('a question taken out of the bank mid-week is passed over, and the rest still counts', () => {
    const run = sit({ bank: new Map([...questions].filter(([id]) => id !== IDS[1])) });
    for (let i = 0; i < 2; i += 1) { run.answer('B'); run.goOn(); }
    const left = new Map([...questions].filter(([id]) => id !== IDS[1]));
    expect(position(run.s, left)).toEqual({ phase: 'done' });
    expect(tally(run.s, left)).toMatchObject({ total: 2, right: 2, complete: true });
  });
});

describe('the order of the answers', () => {
  const s = { at: T0, mix: false };
  const keys = (options) => options.map((o) => o.key).join('');

  it('is the same for the whole class the first time', () => {
    expect(keys(arrange(question('w01-q01'), s))).toBe('ABCD');
  });

  it('moves on the second try and when taking a week again, and holds still through a reload', () => {
    const orders = (sitting, again) => new Set(IDS.map((id) => keys(arrange(question(id), sitting, again)))).size;
    expect(orders({ ...s, mix: true }, false)).toBeGreaterThan(1);
    expect(orders(s, true)).toBeGreaterThan(1);
    for (const id of IDS) {
      const q = question(id);
      expect(arrange(q, { ...s, mix: true })).toEqual(arrange(q, { ...s, mix: true }));
      expect([...keys(arrange(q, s, true))].sort().join('')).toBe('ABCD');
    }
  });

  it('letters what is on screen, and still knows which answer in the bank it is', () => {
    const shown = arrange(question('w01-q02'), { ...s, mix: true });
    expect(shown.map((o) => o.letter)).toEqual(['A', 'B', 'C', 'D']);
    for (const o of shown) expect(o.text).toBe(`w01-q02 ${o.key}`);
  });

  it('puts every answer in every place about equally often', () => {
    const places = { A: 0, B: 0, C: 0, D: 0 };
    for (let i = 0; i < 4000; i += 1) places[arrange(question('w01-q01'), { at: T0 + i, mix: true })[0].key] += 1;
    for (const n of Object.values(places)) expect(Math.abs(n - 1000)).toBeLessThan(130);
  });
});

describe('the text of a question', () => {
  it('sets the question itself apart from the story before it', () => {
    expect(splitStem('A firm buys a tool. It fails. Why does it fail?')).toEqual({ scenario: 'A firm buys a tool. It fails.', ask: 'Why does it fail?' });
    expect(splitStem('Costs fell 3.5% in the U.S. market. What explains that?')).toEqual({ scenario: 'Costs fell 3.5% in the U.S. market.', ask: 'What explains that?' });
    expect(splitStem('Which of these is a platform?')).toEqual({ scenario: '', ask: 'Which of these is a platform?' });
    expect(splitStem("Carr says 'IT doesn't matter.' What does he mean by 'IT'?")).toEqual({ scenario: "Carr says 'IT doesn't matter.'", ask: "What does he mean by 'IT'?" });
  });

  it('never loses a word of any question in the bank', () => {
    for (const w of loadBank(undefined, { drafts: true }).weeks) {
      for (const { id, stem } of w.questions) {
        const flat = stem.replace(/\s+/g, ' ').trim();
        const { scenario, ask } = splitStem(flat);
        expect(`${scenario} ${ask}`.trim(), id).toBe(flat);
      }
    }
  });

  it('in a list, no two questions of a week look the same', () => {
    for (const w of loadBank(undefined, { drafts: true }).weeks) {
      const lines = w.questions.map((q) => gist(q.stem.replace(/\s+/g, ' ').trim()));
      expect(new Set(lines).size, `week ${w.week}`).toBe(lines.length);
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(110);
    }
  });
});
