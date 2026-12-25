import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadBank } from './src/lib/bank.js';
import { preview } from './src/lib/preview.js';
import { problemsWith } from './src/lib/semester.js';
import { importsOf, stampOf, weekData, writeBank, writeServiceWorker } from './src/lib/site-build.js';
import * as settings from './src/assets/js/term.js';

const ROOT = import.meta.dirname;
const SCRIPTS = join(ROOT, 'src/assets/js');

export default function (config) {
  const wrong = problemsWith(settings, loadBank().weeks.map((w) => w.week));
  if (wrong.length) throw new Error(`Not built, because of src/assets/js/term.js:\n- ${wrong.join('\n- ')}`);

  const building = (process.env.ELEVENTY_RUN_MODE ?? 'build') === 'build';
  const stamp = stampOf(ROOT, preview ? 'preview' : '');
  const assets = `assets/${stamp}`;

  config.addGlobalData('build', { stamp, assets: `/${assets}`, preview });

  config.addPassthroughCopy({
    'src/assets/js': `${assets}/js`,
    'src/assets/css': `${assets}/css`,
    'src/assets/fonts': 'assets/fonts',
    'src/assets/icons': 'assets/icons',
    'src/boot.js': 'boot.js',
  });
  config.addWatchTarget('./content/questions/');

  config.addFilter('findWeek', (weeks, n) => weeks.find((w) => w.week === Number(n)) ?? null);
  config.addFilter('without', (numbers, weeks) => numbers.filter((n) => !weeks.some((w) => w.week === n)));
  // "Weeks 6 to 11", "Week 5"
  config.addFilter('weekSpan', (weeks) => (weeks.length === 1 ? `Week ${weeks[0]}` : `Weeks ${weeks[0]} to ${weeks.at(-1)}`));
  // "W03" for the eye and "Week 3" for the ear. In a preview, those that aren't published
  // yet are marked, unless none is.
  config.addFilter('weekNumber', ({ week, draft }, weeks) => {
    const mark = draft && weeks.some((w) => !w.draft) ? ' (preview)' : '';
    return `<span class="week-n"><span aria-hidden="true">W${String(week).padStart(2, '0')}${mark}</span><span class="sr-only">Week ${week}${mark}</span></span>`;
  });
  config.addFilter('weekData', weekData);
  // Everything a page's script imports, for <link rel="modulepreload">.
  config.addFilter('imports', (script) => importsOf(script, SCRIPTS).filter((f) => f !== script));

  // Eleventy never removes what an earlier build left behind, and the service
  // worker's list is made from what is there.
  config.on('eleventy.before', ({ directories }) => {
    if (building && existsSync(join(directories.output, 'sw.js'))) rmSync(directories.output, { recursive: true });
  });
  config.on('eleventy.after', ({ directories }) => {
    const out = directories.output;
    writeBank(join(out, assets, 'js/bank'), loadBank(undefined, { drafts: preview }));
    if (building) writeServiceWorker(out, join(ROOT, 'src/sw.js'), stamp);
    copyFileSync(join(ROOT, 'src/sw-gone.js'), join(out, building ? 'sw-gone.js' : 'sw.js'));
  });

  return {
    dir: { input: 'src', includes: '_includes', data: '_data', output: '_site' },
    htmlTemplateEngine: 'njk',
    markdownTemplateEngine: 'njk',
  };
}
