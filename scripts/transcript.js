// Prints a class transcript as plain text, without timestamps and without the names
// of the students who speak: how it has to be read when questions are written in a
// session instead of with scripts/generate.js, which does the same by itself.
//
//   node scripts/transcript.js content/sources/week-03/class-2027-02-11.vtt
import { readFileSync } from 'node:fs';
import { transcriptToText } from '../src/lib/transcript.js';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('usage: node scripts/transcript.js <file.vtt or file.srt>');
  process.exit(1);
}
console.log(transcriptToText(readFileSync(file, 'utf8')));
