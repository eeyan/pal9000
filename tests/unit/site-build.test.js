import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { bankModules, changeAll, filesIn, importsOf, stampOf, weekData, writeServiceWorker } from '../../src/lib/site-build.js';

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

describe('the site in one piece, for the service worker', () => {
  const write = () => writeServiceWorker(dir, join(import.meta.dirname, '../../src/sw.js'), 'abc');
  const read = (path) => readFileSync(join(dir, path), 'utf8');

  it('has every page and file of the build, by address, as the host would send it', () => {
    for (const f of ['index.html', 'week-1/index.html', '404.html', 'assets/abc/js/app.js', 'assets/icons/icon-512.png', 'assets/fonts/a.woff2', 'boot.js', '.DS_Store']) put(f, `this is ${f}`);
    write();
    const build = JSON.parse(/const BUILD = (.*?);/.exec(read('sw.js'))[1]);
    expect(build).toEqual({ stamp: 'abc', all: '/assets/abc/site.json', files: ['/assets/abc/js/app.js', '/boot.js', '/', '/week-1/'], fonts: ['/assets/fonts/a.woff2'] });
    const { stamp, files } = JSON.parse(read('assets/abc/site.json'));
    expect([stamp, Object.keys(files)]).toEqual(['abc', build.files]);
    expect([files['/week-1/'], files['/boot.js']]).toEqual([['text/html; charset=utf-8', 'this is week-1/index.html'], ['text/javascript; charset=utf-8', 'this is boot.js']]);
  });

  it('stops the build at a file that it would store wrongly', () => {
    put('assets/abc/photo.jpg');
    expect(write).toThrow(/photo\.jpg/);
  });

  it('can be changed on its way, one file at a time', () => {
    put('index.html', 'one');
    put('boot.js', 'one');
    write();
    const changed = JSON.parse(changeAll(read('assets/abc/site.json'), (address, text) => (address === '/' ? text.replace('one', 'two') : text)));
    expect(changed).toEqual({ stamp: 'abc', files: { '/boot.js': ['text/javascript; charset=utf-8', 'one'], '/': ['text/html; charset=utf-8', 'two'] } });
  });
});
