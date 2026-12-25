// "Report a problem with this question", under every explanation.
import { h } from './dom.js';

export function reportProblem(q) {
  return h('a', { href: `/feedback/?question=${q.id}` }, 'Report a problem');
}
