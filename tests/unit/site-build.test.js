import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { bankModules, filesIn, importsOf, stampOf, weekData, writeServiceWorker } from '../../src/lib/site-build.js';

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'pal9000-build-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function put(path, text = '') {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

const q = {
  id: 'w01-q01', week: 1, status: 'accepted', stem: 'Ends </script> early.\n  Why?', answer: 'A', rubric: 'for the curator only', difficulty: 'hard',
  options: [{ key: 'A', text: 'yes' }, { key: 'B', text: 'no' }], feedback: { correct: 'so', B: 'not' }, source: { file: 'private.pdf', label: 'Chapter 1' },
};
const bank = { weeks: [{ week: 1, title: 'One', draft: false, questions: [q] }] };

describe('the address of a build\'s scripts', () => {
  beforeEach(() => {
    put('eleventy.config.js', 'x');
    put('src/assets/js/app.js', 'one');
    put('content/questions/week-01.yaml', 'week: 1');
  });

  it('changes with any file of the site and any question', () => {
    const before = stampOf(dir);
    expect(stampOf(dir)).toBe(before);
    put('src/assets/js/app.js', 'two');
    const after = stampOf(dir);
    put('content/questions/week-01.yaml', 'week: 1 ');
    expect(new Set([before, after, stampOf(dir)]).size).toBe(3);
  });

  it('is not moved by files that are not in the site', () => {
    const before = stampOf(dir);
    put('content/questions/week-01.candidates.yaml', 'x');
    put('src/.hidden', 'x');
    expect(stampOf(dir)).toBe(before);
  });
});

describe('what of the bank reaches the browser', () => {
  it('is what a student sees: no notes to the curator, no file names', () => {
    const all = Object.values(bankModules(bank)).join() + weekData(bank.weeks[0]);
    expect(all).toContain('Chapter 1');
    for (const secret of ['for the curator only', 'private.pdf', 'accepted', 'hard']) expect(all).not.toContain(secret);
  });

  it('cannot break out of the page it is written into', () => {
    const json = weekData(bank.weeks[0]);
    expect(json).not.toContain('</script');
    expect(JSON.parse(json).questions[0].stem).toBe('Ends </script> early. Why?');
  });
});

it('a page can ask for all of its scripts at once', () => {
  put('home.js', 'import { a } from \'./a.js\';\nimport {\n  b,\n  c,\n} from \'./sub/b.js\';\nimport x from \'./made/later.js\';\nconst s = "import nothing from \'./no.js\'";');
  put('a.js', 'export { b } from \'./sub/b.js\';\n');
  put('sub/b.js', 'import \'../side.js\';\n');
  put('side.js');
  expect(importsOf('home.js', dir).sort()).toEqual(['a.js', 'home.js', 'made/later.js', 'side.js', 'sub/b.js']);
});

it('the service worker is given every page and file of the build, by address', () => {
  for (const f of ['index.html', 'week-1/index.html', '404.html', 'assets/abc/js/app.js', 'assets/icons/icon-512.png', 'assets/fonts/a.woff2', 'boot.js', '.DS_Store']) put(f);
  put('worker-source.js', 'const BUILD = null; // filled in\nstart(BUILD);');
  writeServiceWorker(dir, join(dir, 'worker-source.js'), 'abc');
  const { stamp, files } = JSON.parse(/const BUILD = (.*?);/.exec(readFileSync(join(dir, 'sw.js'), 'utf8'))[1]);
  expect(stamp).toBe('abc');
  expect(files.filter((f) => f !== '/worker-source.js')).toEqual(['/assets/abc/js/app.js', '/assets/fonts/a.woff2', '/boot.js', '/', '/week-1/']);
  expect(filesIn(dir)).not.toContain('.DS_Store');
});
