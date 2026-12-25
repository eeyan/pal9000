// npm run dev             the site with its API on http://localhost:8080, rebuilt as files change
// npm run dev -- --drafts  the same, with the weeks that aren't published yet
// npm run dev -- --built   a real build, with the service worker, for trying it offline
//
// Progress saved while developing is kept in .dev/, away from git.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { memoryStore } from '../server/store-memory.js';
import { serve } from './lib/serve.js';

const { values } = parseArgs({ options: { port: { type: 'string', default: '8080' }, drafts: { type: 'boolean' }, built: { type: 'boolean' } } });
const root = join(import.meta.dirname, '..');
const home = join(root, '.dev');
const out = join(home, values.built ? 'built' : 'site');
mkdirSync(home, { recursive: true });

const env = { ...process.env, ...(values.drafts && { PAL_PREVIEW: '1' }) };
const eleventy = ['eleventy', `--output=${out}`, '--quiet'];
if (spawnSync('npx', eleventy, { cwd: root, env, stdio: 'inherit' }).status !== 0) process.exit(1);
if (!values.built) spawn('npx', [...eleventy, '--watch'], { cwd: root, env, stdio: 'inherit' });

const site = await serve(out, { port: Number(values.port), store: memoryStore({ file: join(home, 'progress.json') }), adminToken: 'dev' });
console.log(`${site.url}${values.drafts ? '  (with unpublished weeks)' : ''}`);
