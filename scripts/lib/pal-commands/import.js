import { count, list } from '../../../src/assets/js/words.js';
import { Problem } from '../pal-api.js';
import { readCopy } from '../pal-copy.js';
import { when } from '../pal-format.js';

const REQUEST_MAX = 500_000; // characters; the site takes 512 KB at a time

// "2 records, 1 recovery key and 30 daily copies"
function inWords(keys) {
  const kinds = { acct: ['record'], key: ['recovery key'], snap: ['daily copy', 'daily copies'], feedback: ['message'], meta: ['note about the last clean-up', 'notes'] };
  return list(Object.entries(kinds).flatMap(([kind, words]) => {
    const n = keys.filter((key) => key.startsWith(`${kind}/`)).length;
    return n ? [count(n, ...words)] : [];
  }));
}

function split(rows) {
  const parts = [];
  const tooLarge = [];
  let size = REQUEST_MAX;
  for (const row of rows) {
    const length = JSON.stringify(row).length + 1;
    if (length > REQUEST_MAX) {
      tooLarge.push(row[0]);
      continue;
    }
    if (size + length > REQUEST_MAX) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1).push(row);
    size += length;
  }
  return { parts, tooLarge };
}

export default {
  name: 'import',
  usage: `import <file>           compare a copy with the site, without changing anything
  import <file> --yes     put back what is missing; what is there stays as it is`,
  async run(args, api) {
    const yes = args.includes('--yes');
    const [file, ...more] = args.filter((a) => a !== '--yes');
    if (!file || more.length || file.startsWith('-')) throw new Problem(`usage:\n  ${this.usage}`);
    const copy = readCopy(file);
    const { term } = await api.health();
    if (copy.term !== term) throw new Problem(`This is a copy of ${copy.term}, and ${api.origin} is at ${term}. Nothing was changed.`);

    const { parts, tooLarge } = split(copy.rows);
    const send = async (check) => {
      const sum = { added: [], same: 0, newer: 0, withdrawn: 0 };
      for (const rows of parts) {
        const part = await api.post('admin/import', { rows, check });
        sum.added.push(...part.added);
        for (const what of ['same', 'newer', 'withdrawn']) sum[what] += part[what];
      }
      return sum;
    };

    const { added: missing, same, newer, withdrawn } = await send(true);
    console.log(`The copy has ${count(copy.rows.length, 'row')} from ${copy.from}, saved ${when(copy.at)}.
On ${api.origin} they are now

  the same                                ${same}
  newer, and stay as they are             ${newer}
  deleted by the student, and stay away   ${withdrawn}
  missing                                 ${missing.length}${missing.length ? ` (${inWords(missing)})` : ''}`);

    if (missing.length) {
      if (missing.some((key) => /^(snap|feedback)\//.test(key))) {
        console.log('\nThe site deletes daily copies after 30 days, and messages when you say so. Those may be missing for that reason.');
      }
      if (yes) {
        await send(false);
        const { added: left } = await send(true);
        if (left.length) throw new Problem(`Still missing: ${inWords(left)}. Run it again.`);
        console.log(`\nPut back: ${inWords(missing)}.`);
      } else {
        console.log('\nNothing was changed. To put back what is missing, add --yes.');
      }
    }
    if (tooLarge.length) throw new Problem(`Too large to be sent back: ${tooLarge.join(', ')}`);
  },
};
