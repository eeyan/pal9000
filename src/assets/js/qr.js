// A QR code of a short address, for the camera of another phone.
//
// It does what that takes and nothing else: text as bytes, error correction
// level M, versions 1 to 6 (at most 106 bytes). The rules are those of
// ISO/IEC 18004.

import { svg } from './dom.js';

// For versions 1 to 6: blocks, data bytes in each, error correction bytes in each.
const VERSIONS = [[1, 16, 10], [1, 28, 16], [1, 44, 26], [2, 32, 18], [2, 43, 24], [4, 27, 16]];
const QUIET = 4; // modules of white around it, or cameras don't see where it starts

// ---------- error correction: Reed-Solomon over GF(256) ----------

const EXP = [];
const LOG = [];
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  LOG[x] = i;
  x = x * 2 ^ (x > 127 ? 0x11d : 0);
}
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function correction(data, n) {
  let divisor = [1];
  for (let i = 0; i < n; i += 1) divisor = [...divisor, 0].map((c, j) => c ^ times(divisor[j - 1] ?? 0, EXP[i]));
  const rest = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const factor = rest[i];
    divisor.forEach((c, j) => { rest[i + j] ^= times(c, factor); });
  }
  return rest.slice(data.length);
}

// The text as the bytes of the symbol: length and text, padded, cut into blocks,
// each with its error correction, and dealt out in turn.
function codewords(bytes, [blocks, size, ec]) {
  const nibbles = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((b) => [b >> 4, b & 15]), 0];
  const data = Array.from({ length: nibbles.length / 2 }, (_, i) => nibbles[2 * i] * 16 + nibbles[2 * i + 1]);
  for (let pad = 0xec; data.length < blocks * size; pad ^= 0xec ^ 0x11) data.push(pad);
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * size, (i + 1) * size));
  const deal = (lists) => lists[0].flatMap((_, i) => lists.map((list) => list[i]));
  return [...deal(parts), ...deal(parts.map((part) => correction(part, ec)))];
}

// ---------- the pattern ----------

const MASKS = [
  (r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2,
  (r, c) => (r * c) % 2 + (r * c) % 3, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2,
];

// What is the same in every symbol of a version: the three corners, the lines
// between them and the small square. null where the text goes.
function frame(version) {
  const n = 17 + 4 * version;
  const m = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r === 6 || c === 6 ? (r + c) % 2 === 0 : null)));
  const square = (row, col, reach, dark) => {
    for (let r = Math.max(0, row - reach); r <= Math.min(n - 1, row + reach); r += 1) {
      for (let c = Math.max(0, col - reach); c <= Math.min(n - 1, col + reach); c += 1) m[r][c] = dark(Math.max(Math.abs(r - row), Math.abs(c - col)));
    }
  };
  for (const [r, c] of [[3, 3], [3, n - 4], [n - 4, 3]]) square(r, c, 4, (d) => d !== 2 && d !== 4);
  if (version > 1) square(n - 7, n - 7, 2, (d) => d !== 1);
  setFormat(m, 0);
  return m;
}

// Which mask was used, with error correction of its own, in two places.
function setFormat(m, mask) {
  const n = m.length;
  let rest = mask << 10;
  for (let bit = 14; bit > 9; bit -= 1) if (rest >> bit & 1) rest ^= 0x537 << (bit - 10);
  const bits = (mask << 10 | rest) ^ 0x5412;
  for (let i = 0; i < 15; i += 1) {
    const dark = (bits >> i & 1) === 1;
    m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = dark;
    m[8][i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i] = dark;
  }
  m[n - 8][8] = true;
}

// How hard a pattern is on a camera: long runs, blocks, what looks like a corner,
// and more dark than light or the other way around.
function penalty(m) {
  const n = m.length;
  const rows = m.map((row) => row.map(Number));
  const lines = [...rows, ...rows.map((_, i) => rows.map((row) => row[i]))].map((line) => line.join(''));
  let sum = 0;
  for (const line of lines) {
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) sum += run.length - 2;
    sum += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length;
  }
  for (let r = 1; r < n; r += 1) {
    for (let c = 1; c < n; c += 1) if ([rows[r - 1][c], rows[r][c - 1], rows[r - 1][c - 1]].every((x) => x === rows[r][c])) sum += 3;
  }
  const share = rows.flat().reduce((a, b) => a + b) / n ** 2;
  return sum + 10 * Math.floor(Math.abs(share - 0.5) * 20);
}

// → rows of true (dark) and false, without the white around it
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = 1 + VERSIONS.findIndex(([blocks, size]) => bytes.length <= blocks * size - 2);
  if (!version) throw new Error('too long for this QR code');
  const empty = frame(version);
  const n = empty.length;
  const bits = codewords(bytes, VERSIONS[version - 1]).flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => b >> i & 1));

  // Two columns at a time from the right, up and down in turn, around the frame.
  const places = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i += 1) {
      const r = up ? n - 1 - i : i;
      for (const c of [right, right - 1]) if (empty[r][c] === null) places.push([r, c]);
    }
  }
  const drawn = MASKS.map((flips, mask) => {
    const m = empty.map((row) => [...row]);
    places.forEach(([r, c], i) => { m[r][c] = ((bits[i] ?? 0) === 1) !== (flips(r, c) === 0); });
    setFormat(m, mask);
    return m;
  });
  const cost = drawn.map(penalty);
  return drawn[cost.indexOf(Math.min(...cost))];
}

// Dark on white in both themes: cameras are not good at the reverse.
export function qrCode(text, label) {
  const m = qrMatrix(text);
  const size = m.length + 2 * QUIET;
  const d = m.map((row, r) => row.map((dark, c) => (dark ? `M${c + QUIET} ${r + QUIET}h1v1h-1z` : '')).join('')).join('');
  return svg('svg', { class: 'qr', viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges' },
    svg('rect', { width: size, height: size, fill: '#fff' }), svg('path', { d, fill: '#000' }));
}
