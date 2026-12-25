// Reading a sitting (doc.js): where the student is in it, how it went, and the
// order in which the answers were shown. Questions that have left the bank since
// are passed over.
//
// `questions` is a Map from question id to question.

// → { phase: 'ask' | 'result' | 'done', id, n, of, again }
// First every question once, then a second try at each one missed. (A practice
// test has no second tries, and shows no results until the end.)
export function position(s, questions) {
  const ids = s.ids.filter((id) => questions.has(id));
  const wrong = (id) => s.picks[id] && s.picks[id] !== questions.get(id).answer;
  const missed = s.atEnd ? [] : ids.filter(wrong);
  const place = (id) => (s.again[id] || (s.picks[id] && !(s.on === id))
    ? { id, n: missed.indexOf(id) + 1, of: missed.length, again: true }
    : { id, n: ids.indexOf(id) + 1, of: ids.length, again: false });

  if (!s.atEnd && questions.has(s.on) && s.picks[s.on]) return { phase: 'result', ...place(s.on) };
  const next = ids.find((id) => !s.picks[id]) ?? missed.find((id) => !s.again[id]);
  return next ? { phase: 'ask', ...place(next) } : { phase: 'done' };
}

// → { ids, total, answered, right, missed, complete }: first tries only
export function tally(s, questions) {
  const ids = s.ids.filter((id) => questions.has(id));
  const answered = ids.filter((id) => s.picks[id]);
  const missed = answered.filter((id) => s.picks[id] !== questions.get(id).answer);
  return {
    ids, total: ids.length, answered: answered.length, right: answered.length - missed.length, missed, complete: ids.length > 0 && answered.length === ids.length,
  };
}

// The same shuffle every time for the same seed, so that a reload or another
// device shows the answers where they were.
function shuffled(list, seed) {
  let x = 2166136261;
  for (const c of seed) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    x = Math.imul(x ^ (x >>> 15), 2246822519);
    x = Math.imul(x ^ (x >>> 13), 3266489917);
    const j = (x >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// A question's answers as shown: → [{ key, letter, text }]. `key` is the answer's
// letter in the bank, which is what gets recorded; `letter` is the one on screen.
//
// The first time through a week they are in the bank's order, the same for
// everyone, so that a class can talk about them. After that, and on every second
// try, they move, so that it's the answer that is remembered and not its place.
export function arrange(q, s, again = false) {
  const options = s.mix || again ? shuffled(q.options, `${s.at} ${q.id} ${again}`) : q.options;
  return options.map((o, i) => ({ key: o.key, letter: 'ABCD'[i], text: o.text }));
}

// "Scenario. More scenario. The question?" → { scenario, ask }
export function splitStem(stem) {
  const m = /^(.*[.!?:]["'”’)]*)\s+(\S[^.!?]*(?:\.\S[^.!?]*)*\?["'”’)]*)$/.exec(stem);
  return m ? { scenario: m[1], ask: m[2] } : { scenario: '', ask: stem };
}

// A question in a line, for lists: how it starts. The story is what people
// remember a question by; "Which response is most consistent with Chapter 1?"
// could be any of them.
const GIST_MAX = 110;
export function gist(stem) {
  if (stem.length <= GIST_MAX) return stem;
  return `${stem.slice(0, stem.lastIndexOf(' ', GIST_MAX - 1)).replace(/[\s,;:.–—-]+$/, '')}…`;
}
