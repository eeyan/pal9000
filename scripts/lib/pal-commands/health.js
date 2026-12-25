import { Problem } from '../pal-api.js';

export default {
  name: 'health',
  usage: 'health                  does the site answer, and does its storage?',
  async run(args, api) {
    const { ok, term } = await api.health();
    if (!ok) throw new Problem(`${api.origin} answers, but its storage does not. Nothing is lost: devices keep their work and send it later.`);
    console.log(`${api.origin} is fine: ${term}, and its storage answers.`);
  },
};
