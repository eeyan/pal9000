#!/usr/bin/env node
// The instructor's way to look after what the site stores.
//
//   node scripts/pal.js                    lists the commands
//   node scripts/pal.js summary
//   node scripts/pal.js summary --url https://deploy-preview-7--pal9000.netlify.app
//
// Everything but `health` needs the site's admin token, in the environment
// variable PAL_ADMIN_TOKEN. It can't be given as an argument, because those stay
// behind in the shell's history, and it is never printed.
//
// Every file in scripts/lib/pal-commands/ is a command. It exports by default:
//
//   name    what is typed: 'export'
//   usage   its line in the list of commands: 'export [file]   keep a copy …'
//   run     async (args, api) => …, which prints its own output
//             args   the words after the name, without --url
//             api    talks to the site (scripts/lib/pal-api.js):
//                    `await api.post('admin/…', body)` gives the answer
//
// Something the instructor can do about is thrown as a Problem (pal-api.js) and
// shown as one line; anything else is a bug and shows where it happened.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import site from '../src/_data/site.js';
import { connect, Problem } from './lib/pal-api.js';

const FOLDER = join(import.meta.dirname, 'lib/pal-commands');

async function commands() {
  const files = readdirSync(FOLDER).filter((f) => f.endsWith('.js')).sort();
  return Promise.all(files.map(async (f) => (await import(join(FOLDER, f))).default));
}

// → the value of --url, taken out of `args`
function takeUrl(args) {
  const i = args.findIndex((a) => a === '--url' || a.startsWith('--url='));
  if (i < 0) return site.origin;
  const [word, next] = args.splice(i, args[i] === '--url' ? 2 : 1);
  const url = word === '--url' ? next : word.slice('--url='.length);
  if (!url) throw new Problem('--url needs an address after it.');
  return url;
}

async function main([name, ...args]) {
  const all = await commands();
  const command = all.find((c) => c.name === name);
  if (!command) {
    const list = [`usage: node scripts/pal.js <command> [--url ${site.origin}]`, '', ...all.map((c) => `  ${c.usage}`)].join('\n');
    if (name && !/^(--?h(elp)?|help)$/.test(name)) throw new Problem(`There is no command "${name}".\n\n${list}`);
    console.log(list);
    return;
  }
  const url = takeUrl(args);
  await command.run(args, connect({ url, token: process.env.PAL_ADMIN_TOKEN }));
}

try {
  await main(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Problem ? err.message : err);
  process.exitCode = 1;
}
