import { loadBank } from '../lib/bank.js';
import { preview } from '../lib/preview.js';

export default function () {
  return loadBank(undefined, { drafts: preview });
}
