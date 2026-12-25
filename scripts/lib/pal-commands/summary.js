import { count } from '../../../src/assets/js/words.js';
import { size, when } from '../pal-format.js';

export default {
  name: 'summary',
  usage: 'summary                 how much the site is used, and what it stores',
  async run(args, api) {
    const { term, now, records: r, first, latest, stored, tidied } = await api.post('admin/summary');
    const lines = [
      ['Records', r.all],
      ['  used in the last day', r.lastDay],
      ['  used in the last 7 days', r.lastWeek],
      ['  new in the last 7 days', r.newThisWeek],
      ['  with a recovery key', r.withKey],
      ['  on two or more devices', r.onSeveralDevices],
      ['  first one made', first ? when(first) : '-'],
      ['  last one used', latest ? when(latest) : '-'],
      ['Combined into another', r.combined],
      ['Deleted by their student', r.deleted],
      ['Stored', `${count(stored.rows, 'row')}, ${size(stored.bytes)}`],
      ['Last nightly clean-up', tidied ? when(tidied.at) : 'none yet'],
    ];
    console.log(`${api.origin}, ${term}, ${when(now)}

${lines.map(([what, value]) => `${what.padEnd(30)}${value}`).join('\n')}

A record is one student's progress. Someone who uses two devices without connecting them has two.
Use is noted twice a day, so its times can be up to 12 hours off.`);
  },
};
