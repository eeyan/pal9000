// For the browser tests: the real build, served with the real API, in real
// browsers. They need Playwright, which is not a dependency of this project:
//
//   PLAYWRIGHT=~/somewhere/node_modules/playwright/index.mjs npm run e2e
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../../scripts/lib/serve.js';

export const { chromium, webkit, firefox, devices } = await import(process.env.PLAYWRIGHT ?? 'playwright');

const ROOT = join(import.meta.dirname, '../..');

// Build the site, with unpublished weeks, into a folder of its own.
export function build({ drafts = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pal9000-'));
  const made = spawnSync('npx', ['eleventy', `--output=${dir}`, '--quiet'], { cwd: ROOT, env: { ...process.env, PAL_PREVIEW: drafts ? '1' : '' }, encoding: 'utf8' });
  if (made.status !== 0) throw new Error(made.stderr || made.stdout);
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

// A phone, about as much of it as is left when Safari shows its bars.
export const PHONE = { ...devices?.['iPhone 13'], viewport: { width: 390, height: 664 } };
export const LAPTOP = { viewport: { width: 1280, height: 800 } };

export { serve };

// Answer the question on screen, rightly or wrongly, and go on to the next.
export async function answer(page, right = true, { next = true } = {}) {
  const key = await page.evaluate(() => {
    const data = JSON.parse(document.getElementById('week-data')?.textContent ?? 'null');
    const id = document.querySelector('.ask').id.slice(0, 7);
    return data?.questions.find((q) => q.id === id)?.answer;
  });
  const wanted = right ? `input[value="${key}"]` : `input:not([value="${key}"])`;
  await page.locator(`.option ${wanted}`).first().check({ force: true });
  await page.waitForTimeout(450); // the page ignores a double tap
  await page.locator('.dock .btn').click();
  if (next) {
    await page.waitForTimeout(450);
    await page.locator('.dock .btn').click();
  }
}
