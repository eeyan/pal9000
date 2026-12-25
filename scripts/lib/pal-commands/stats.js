import { FEWEST } from '../../../server/stats.js';
import { WEEKS } from '../../../src/assets/js/term.js';
import { loadBank } from '../../../src/lib/bank.js';
import { finishedText, percent } from '../digest.js';
import { Problem } from '../pal-api.js';

const COLUMNS = [10, 8, 7, 7, 7, 7, 7, 12]; // characters
const line = (cells) => cells.map((cell, i) => (i ? String(cell).padStart(COLUMNS[i]) : cell.padEnd(COLUMNS[i]))).join('');

function table({ questions }) {
  const answers = new Map(loadBank(undefined, { drafts: true }).weeks.flatMap((w) => w.questions).map((q) => [q.id, q.answer]));
  const rows = Object.entries(questions).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, { n, picked, separation }]) => {
    const key = answers.get(id); // none, once the question has left the bank
    const shares = Object.keys(picked).map((k) => (k === key ? '*' : '') + percent(picked[k] / n));
    return line([id, n, key ? percent(picked[key] / n) : '-', ...shares, separation[key]?.toFixed(2) ?? '-']);
  });
  return `${line(['', 'answers', 'right', 'A', 'B', 'C', 'D', 'separation'])}
${rows.join('\n')}

*           the right answer
separation  from -1 to 1: near 0 or below, students who know the week did no better on this
            question than the others, and it may be the question that is wrong`;
}

export default {
  name: 'stats',
  usage: `stats                   how many students have finished each week
  stats <week>            how the class answered each question of a week`,
  async run([week, ...more], api) {
    if (more.length || (week !== undefined && !WEEKS.includes(Number(week)))) throw new Problem(`usage:\n  ${this.usage}`);
    const { weeks } = await api.post('admin/stats', week === undefined ? {} : { week: Number(week) });
    if (week === undefined) {
      for (const w of weeks) console.log(`Week ${String(w.week).padStart(2)}: ${w.finished === null ? `fewer than ${FEWEST}` : `at least ${w.finished}`}`);
      return;
    }
    console.log(`Week ${week}: ${finishedText(weeks[0].finished)}`);
    if (weeks[0].finished !== null) console.log(`\n${table(weeks[0])}`);
  },
};
