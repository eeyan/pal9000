import { count } from '../../../src/assets/js/words.js';
import { messagesText, shortId } from '../digest.js';
import { Problem } from '../pal-api.js';

const DID = { done: 'Marked as done', delete: 'Deleted' };

async function list(api, all) {
  const feedback = await api.post('admin/feedback', { all });
  const what = count(feedback.total, all ? 'message' : 'open message');
  console.log(feedback.total ? `${what}\n\n${messagesText(feedback)}` : `No ${all ? '' : 'open '}messages.`);
}

export default {
  name: 'feedback',
  usage: `feedback                what students wrote, without what you marked as done
  feedback --all          all of it
  feedback done <id>      mark a message as done; <id> is the 8 characters in front of it
  feedback delete <id>    delete a message; a copy saved with export before keeps it`,
  async run([verb, ...ids], api) {
    if (verb === undefined || (verb === '--all' && !ids.length)) return list(api, verb === '--all');
    if (!Object.keys(DID).includes(verb) || !ids.length) throw new Problem(`usage:\n  ${this.usage}`);

    const { entries } = await api.post('admin/feedback', { all: true });
    const named = ids.map((id) => entries.filter((m) => id.length >= 8 && m.id.startsWith(id)));
    const unknown = ids.filter((_, i) => !named[i].length);
    if (unknown.length) throw new Problem(`There is no message ${unknown.join(' or ')}. Nothing was changed.`);
    for (const { id } of named.flat()) {
      await api.post(`admin/feedback/${verb}`, { id });
      console.log(`${DID[verb]}: ${shortId(id)}`);
    }
  },
};
