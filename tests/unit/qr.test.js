import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { qrMatrix } from '../../src/assets/js/qr.js';

const drawn = (text) => qrMatrix(text).map((row) => row.map((dark) => (dark ? '#' : '.')).join('')).join('\n');

// The pictures below were made with another encoder (the one that comes with npm),
// told to use the same mask. Whether a camera can read one from the page is checked
// in the browser (tests/e2e/connect.e2e.js).
describe('the code a phone\'s camera reads', () => {
  it('is what another encoder draws', () => {
    expect(drawn('PAL 9000')).toBe(`
#######..#.#..#######
#.....#....#..#.....#
#.###.#..#.##.#.###.#
#.###.#...###.#.###.#
#.###.#....##.#.###.#
#.....#.#.#...#.....#
#######.#.#.#.#######
.........#...........
#..#.##.#.####.#.....
###.#..#.#.#.#..##.#.
###.######.#.##..##.#
####.#.####.####.#.##
..##..####.#..#.#.#.#
........###..##...##.
#######..####.#.####.
#.....#.#.#...##.#.#.
#.###.#..##.###....#.
#.###.#.#....##.#..##
#.###.#...##.##.#.#.#
#.....#...###...##...
#######.###..#.....#.`.trim());
  });

  it.each([
    [2, '0576ff4707e48ec1', 'https://pal.example/#A1B2'],
    [3, '051833179ece2664', 'https://pal9000.example/connect/#7F3K'],
    [4, '7c0f06de9464856e', 'https://pal9000.example/connect/#7F3K9QXM2B4D6F8HJKMN'],
    [5, 'd6004833a7b3503e', 'https://a-rather-long-name-for-a-preview--pal9000.example/connect/#7F3K9QXM2B4D6F8HJ'],
    [6, '3427ff89a261652c', 'https://a-rather-long-name-for-a-preview--pal9000.example/connect/#7F3K9QXM2B4D6F8HJKMN'],
  ])('and also in size %i', (version, digest, text) => {
    const picture = drawn(text);
    expect(picture.split('\n')).toHaveLength(17 + 4 * version);
    expect(createHash('sha256').update(picture).digest('hex').slice(0, 16)).toBe(digest);
  });

  it('is never drawn for a text that does not fit', () => {
    expect(qrMatrix('x'.repeat(106))).toHaveLength(41);
    expect(() => qrMatrix('x'.repeat(107))).toThrow(/too long/);
  });
});
