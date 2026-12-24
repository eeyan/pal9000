// "Is this the same person?" for a name typed into a log against the name the
// LMS has for whoever handed it in.

const words = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

function sameWord(a, b) {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  return n >= 4 && editDistance(a, b) <= (n >= 8 ? 2 : 1);
}

// Same words in any order, ignoring case, accents and punctuation. One side may
// carry extra words (a middle name, a second surname) or use an initial, and a
// longer word may be off by a typo.
export function samePerson(a, b) {
  const [x, y] = [[...new Set(words(a))], [...new Set(words(b))]];
  if (!x.length || !y.length) return false;
  const [small, big] = x.length <= y.length ? [x, y] : [y, x];
  const initial = (w, v) => (w.length === 1 && v.startsWith(w)) || (v.length === 1 && w.startsWith(v));
  return small.some((w) => big.some((v) => w.length > 1 && sameWord(w, v)))
    && small.every((w) => big.some((v) => sameWord(w, v) || initial(w, v)));
}
