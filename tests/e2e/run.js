// npm run e2e                            everything, in every browser
// npm run e2e -- review "two tabs"       scenarios whose file or name has one of these in it
// npm run e2e -- week --browser webkit   chromium | webkit | firefox, may be repeated
// npm run e2e -- --url https://…         against a site on the host, such as a deploy preview
//
// Each *.e2e.js file exports a list of scenarios:
//
//   export default [{
//     name: 'what would go wrong for a student',
//     browsers: ['webkit'],               default: all three
//     serve: { rewrite, clock },          options for scripts/lib/serve.js (without `rewrite`: no test has a date yet)
//     local: true,                        does things to `t.site` that no real host lets one do
//     async run(t) {
//       const phone = await t.phone();    a new device, with a page open; t.laptop() likewise
//       await t.open(phone, '/week-1/');  and wait until it is drawn
//       const line = await t.line();      a connection that can go wrong (line.js)
//     },
//   }]
//
// A scenario gets a site and a store of its own, so they run at the same time. It
// fails on anything it throws (use node:assert), and on any error in a page. With
// `--url`, those that need `serve` or `local` are left out.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import * as playwright from 'playwright';
import { serve } from '../../scripts/lib/serve.js';
import { build, LAPTOP, open, PHONE, withDates } from './kit.js';
import { line } from './line.js';

const LIMIT_MS = 60_000;
// Never asked for from here: the visit counter, and the toolbar that the host puts into
// every page of a preview (our security policy blocks it, with an error).
const LEFT_OUT = ['https://stats.**', '**/.netlify/scripts/**'];

const { values, positionals } = parseArgs({ allowPositionals: true, options: { browser: { type: 'string', multiple: true, default: ['chromium', 'webkit', 'firefox'] }, url: { type: 'string' } } });
const remote = values.url?.replace(/\/$/, '');
// A host that gets too much from one address shuts it out for some minutes, with all of its
// sites. Six at a time did that once.
const AT_ONCE = remote ? 2 : 6;

const jobs = [];
for (const file of readdirSync(import.meta.dirname).filter((f) => f.endsWith('.e2e.js')).sort()) {
  for (const scenario of (await import(join(import.meta.dirname, file))).default) {
    const title = `${file.replace('.e2e.js', '')}: ${scenario.name}`;
    if (remote && (scenario.serve || scenario.local)) continue;
    if (positionals.length && !positionals.some((p) => title.toLowerCase().includes(p.toLowerCase()))) continue;
    for (const engine of scenario.browsers ?? ['chromium', 'webkit', 'firefox']) if (values.browser.includes(engine)) jobs.push({ title, engine, scenario });
  }
}

const site = remote ? null : build();
const browsers = Object.fromEntries(await Promise.all([...new Set(jobs.map((j) => j.engine))].map(async (e) => [e, await playwright[e].launch()])));

async function play({ engine, scenario }) {
  const host = site ? await serve(site.dir, { rewrite: withDates({}), ...scenario.serve }) : { url: remote, close() {} };
  const contexts = [];
  const lines = [];
  const errors = [];
  async function device(shape, options = {}) {
    // Firefox has no phone mode.
    const { isMobile, ...rest } = shape;
    const context = await browsers[engine].newContext({ ...(engine === 'firefox' ? rest : shape), ...options });
    contexts.push(context);
    for (const url of LEFT_OUT) await context.route(url, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    context.on('weberror', (e) => errors.push(e.error().stack ?? String(e.error())));
    // ("Unexpected error" is Firefox for what was still loading when a page was left. When
    // the worker does fail, Firefox says that it rejected. And on a preview, that toolbar has
    // a style and a frame, which our policy blocks as well.)
    const isOurs = (text) => !/Failed to load resource|NetworkError|due to access control checks|downloadable font: download failed|intercepted the request and encountered an unexpected error/.test(text)
      && !(remote && /style-src|\/cdp\//.test(text));
    context.on('console', (m) => { if (m.type() === 'error' && isOurs(m.text())) errors.push(m.text()); });
    return context.newPage();
  }
  async function ownLine() {
    lines.push(await line(host.url));
    return lines.at(-1);
  }
  const t = {
    site: host, engine, phone: (o) => device(PHONE, o), laptop: (o) => device(LAPTOP, o), open: (page, path) => open(page, host.url + path), line: ownLine, errors,
  };
  try {
    await Promise.race([scenario.run(t), new Promise((_, no) => { setTimeout(() => no(new Error(`not done after ${LIMIT_MS / 1000} s`)), LIMIT_MS).unref(); })]);
    if (errors.length) throw new Error(`errors in the page:\n${errors.join('\n')}`);
  } finally {
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
    await Promise.all(lines.map((l) => l.close()));
    await host.close();
  }
}

const failed = [];
const started = Date.now();
const total = jobs.length;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const from = Date.now();
    try {
      await play(job);
      console.log(`  ok    ${job.title} [${job.engine}] ${((Date.now() - from) / 1000).toFixed(1)} s`);
    } catch (err) {
      failed.push(job);
      console.log(`  FAIL  ${job.title} [${job.engine}]\n${String(err.stack ?? err).replace(/^/gm, '        ')}`);
    }
  }
}));

await Promise.all(Object.values(browsers).map((b) => b.close()));
site?.remove();
console.log(`\n${total - failed.length} of ${total} passed in ${Math.round((Date.now() - started) / 1000)} s`);
process.exitCode = failed.length || !total ? 1 : 0;
