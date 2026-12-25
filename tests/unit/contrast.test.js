// Every color on the site can be read, in both themes: computed from the tokens
// in base.css, so a change to the palette that breaks this fails here.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '../../src/assets/css');
const css = readFileSync(join(DIR, 'base.css'), 'utf8');

function tokens(selector) {
  const from = css.indexOf(`${selector} {`);
  expect(from, `${selector} not found`).toBeGreaterThan(-1);
  const block = css.slice(from, css.indexOf('\n}', from));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}

const light = tokens(':root');
const themes = { light, dark: { ...light, ...tokens(':root[data-theme="dark"]') } };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5; // WCAG 1.4.3
const EDGE = 3; //   WCAG 1.4.11: the edge of a control, the ring around what has the focus

const PAIRS = [
  ...['page', 'surface', 'raised'].flatMap((bg) => [
    ['text', bg, TEXT], ['quiet', bg, TEXT], ['accent', bg, TEXT], ['right', bg, TEXT], ['wrong', bg, TEXT], ['control', bg, EDGE],
  ]),
  // The light at the top of a page.
  ['text', 'glow', TEXT], ['quiet', 'glow', TEXT], ['accent', 'glow', TEXT],
  // Notices, "Think it through", and a question before something is done.
  ['note', 'note-tint', TEXT], ['text', 'note-tint', TEXT], ['quiet', 'note-tint', TEXT], ['accent', 'note-tint', TEXT], ['control', 'note-tint', EDGE],
  // An answer that was right or wrong. A question before something that can't be undone is red too.
  ['text', 'right-tint', TEXT], ['right', 'right-tint', TEXT],
  ['text', 'wrong-tint', TEXT], ['wrong', 'wrong-tint', TEXT], ['control', 'wrong-tint', EDGE],
  ['page', 'right', TEXT], // the letter on the key of the right answer, and the number on its lamp
  ['on-amber', 'amber', TEXT],
  ['on-amber', 'amber-hover', TEXT],
];

describe.each(Object.entries(themes))('%s theme', (_, theme) => {
  it.each(PAIRS)('%s on %s is at least %d:1', (fg, bg, min) => {
    expect(ratio(theme[fg], theme[bg])).toBeGreaterThanOrEqual(min);
  });
});

it('no other style sheet brings a color of its own, which one of the themes would not know', () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.css'))) {
    const code = readFileSync(join(DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const outside = file === 'base.css' ? code.slice(code.indexOf('*, *::before')) : code;
    expect(outside.match(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/gi) ?? [], file).toEqual([]);
  }
});
