import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { TERM } from '../../../src/assets/js/term.js';
import { count } from '../../../src/assets/js/words.js';
import { Problem } from '../pal-api.js';
import { writeCopy } from '../pal-copy.js';
import { size } from '../pal-format.js';

// '2027-03-02-033000', where the class is. (Swedes write dates like this.)
const stamp = (ms) => new Intl.DateTimeFormat('sv', { timeZone: TERM.zone, dateStyle: 'short', timeStyle: 'medium' }).format(ms).replace(' ', '-').replaceAll(':', '');

export default {
  name: 'export',
  usage: 'export [file]           save a copy of what the site stores, if no file is given in ~/Backups/pal9000/',
  async run([file, ...more], api) {
    if (more.length || file?.startsWith('-')) throw new Problem(`usage:\n  ${this.usage}`);
    const at = Date.now();
    const rows = [];
    const tooLarge = [];
    let page;
    do {
      page = await api.post('admin/export', { after: page?.next ?? '' });
      rows.push(...page.rows);
      tooLarge.push(...page.tooLarge);
    } while (page.next);

    const to = resolve(file ?? join(homedir(), 'Backups/pal9000', `pal9000-${page.term}-${stamp(at)}.jsonl`));
    const bytes = writeCopy(to, { term: page.term, from: api.origin, at }, rows);
    console.log(`Saved ${count(rows.length, 'row')} (${size(bytes)}) from ${api.origin} in
${to}

Progress is in it the way it is stored: only a student's own device or recovery key can open it.
Messages from students can be read, so keep the file to yourself.
Class totals are not part of the copy, and neither are pairing codes, which are good for minutes only.`);
    if (tooLarge.length) throw new Problem(`\nThe copy is not complete. Too large to be sent: ${tooLarge.join(', ')}`);
  },
};
