// Is this the same person? For the name on a completion record, the name the course
// site has for whoever submitted it, and the name in the gradebook. Capitals,
// accents and punctuation never matter.

// Letters that Unicode doesn't take apart into a letter and an accent.
const PLAIN = { đ: 'd', ð: 'd', ł: 'l', ø: 'o', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };

const words = (name) => String(name ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[đðłøıßæœþ]/g, (c) => PLAIN[c]).match(/[\p{L}\p{N}]+/gu) ?? [];

// The same words, in any order. "Mei-Ling" and "Meiling" are the same too.
export function sameName(a, b) {
  const [x, y] = [words(a), words(b)];
  return x.length > 0 && (x.join('') === y.join('') || x.toSorted().join(' ') === y.toSorted().join(' '));
}

// One has every word of the other, at least two, and more: a middle name, or a
// second surname.
export function longerName(a, b) {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length);
  return short.length > 1 && short.every((w) => long.includes(w));
}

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

// "Rivera" and "Rivira", or "Ben" and "Benjamin".
function closeWord(a, b) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const typos = short.length >= 8 ? 2 : short.length >= 4 ? 1 : 0;
  return editDistance(a, b) <= typos || (short.length >= 3 && long.length >= short.length + 2 && long.startsWith(short));
}

// The names a person might type for themselves: one of the two may leave words out,
// shorten them or use initials, and longer words may have a typing mistake.
export function samePerson(a, b) {
  if (sameName(a, b)) return true;
  const [few, many] = [words(a), words(b)].map((w) => [...new Set(w)]).sort((x, y) => x.length - y.length);
  const initial = (w, v) => (w.length === 1 || v.length === 1) && w[0] === v[0];
  return few.some((w) => w.length > 1 && many.some((v) => closeWord(w, v)))
    && few.every((w) => many.some((v) => closeWord(w, v) || initial(w, v)));
}
