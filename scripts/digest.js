#!/usr/bin/env node
// The evening before class: what students found hard about a week, which
// questions to check, and what they wrote.
//
//   npm run digest -- 4
//   npm run digest -- 4 --html week-4.html     and a page with the most missed
//                                              questions, for the projector
//   npm run digest -- 4 --url https://…        another address than the site's own
//
// Needs the site's admin token in the environment variable PAL_ADMIN_TOKEN, as
// scripts/pal.js does. The questions are the ones in content/questions/ here, so
// a key that has been corrected counts even before the site has it.
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import site from '../src/_data/site.js';
import { forStudents, loadBank } from '../src/lib/bank.js';
import { asPage, asText, digest } from './lib/digest.js';
import { connect, Problem } from './lib/pal-api.js';

const USAGE = 'usage: npm run digest -- <week> [--html <file>] [--url <address>]';

function read(args) {
  try {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { html: { type: 'string' }, url: { type: 'string', default: site.origin } },
    });
    if (positionals.length === 1) return { ...values, week: positionals[0] };
  } catch (err) {
    throw new Problem(`${err.message}\n${USAGE}`);
  }
  throw new Problem(USAGE);
}

async function main() {
  const { week: number, html, url } = read(process.argv.slice(2));
  const week = loadBank(undefined, { drafts: true }).weeks.find((w) => String(w.week) === number);
  if (!week) throw new Problem(`There are no questions for week ${number} in content/questions/.`);

  const api = connect({ url, token: process.env.PAL_ADMIN_TOKEN });
  const [{ weeks: [stats] }, feedback] = await Promise.all([api.post('admin/stats', { week: week.week }), api.post('admin/feedback')]);
  const found = digest({ week: { ...week, questions: week.questions.map(forStudents) }, stats, feedback });
  console.log(asText(found));

  if (html === undefined) return;
  if (!found.missed.length) throw new Problem(`\n${html} was not written: there is no missed question to show.`);
  writeFileSync(html, asPage(found));
  console.log(`\nFor the projector: open ${html} in a browser. It works without a connection.`);
}

try {
  await main();
} catch (err) {
  console.error(err instanceof Problem ? err.message : err);
  process.exitCode = 1;
}
