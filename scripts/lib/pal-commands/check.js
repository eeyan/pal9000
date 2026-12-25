import { Problem } from '../pal-api.js';

export default {
  name: 'check',
  usage: 'check                   try on the site itself whether saves that happen at the same moment all survive',
  async run(args, api) {
    const { changes, lost, ms } = await api.post('admin/check');
    if (lost) throw new Problem(`${lost} of ${changes} changes are gone, although each was confirmed. Do not rely on ${api.origin} to keep progress until this is understood.`);
    console.log(`${api.origin} kept all of ${changes} changes that were made five at a time to the same row.
One look into its storage takes about ${ms} ms.`);
  },
};
