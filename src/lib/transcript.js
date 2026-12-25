// Turns a class transcript (WebVTT or SRT, from Zoom, Otter or Whisper) into plain
// text for writing questions from: no timestamps, cue numbers or tags, a speaker's
// consecutive cues in one paragraph, and no students' names.
//
// The text goes to a language model on someone else's computer, and who said
// something doesn't matter for a question. So whoever speaks most is "Instructor",
// the others are "Student 1", "Student 2", and their names are taken out of what is
// said, too. A student who is only talked about, and never speaks, keeps their
// name: read the text before it goes out.

export const TRANSCRIPT_FILE_RE = /\.(vtt|srt)$/i;

const TIMING_RE = /^\s*\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s+-->\s+\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}/;
const CUE_NUMBER_RE = /^\s*\d+\s*$/;
const SPEAKER_RE = /^([^:\n]{1,60}):\s*(.*)$/;

export function transcriptToText(raw) {
  return withoutNames(paragraphsOf(raw)).map(({ speaker, text }) => (speaker ? `${speaker}: ${text}` : text)).join('\n\n');
}

// → [{ speaker, text }], with null for a speaker who isn't named
function paragraphsOf(raw) {
  const paragraphs = [];
  let lastLine = null;
  let inBlock = false; // NOTE / STYLE / REGION blocks run until a blank line

  for (let line of String(raw).replace(/\r\n?/g, '\n').split('\n')) {
    if (inBlock) { if (line.trim() === '') inBlock = false; continue; }
    if (/^WEBVTT\b/.test(line)) continue;
    if (/^(NOTE|STYLE|REGION)\b/.test(line)) { inBlock = true; continue; }
    if (TIMING_RE.test(line) || CUE_NUMBER_RE.test(line) || line.trim() === '') continue;

    // <v Ana Silva>text</v> → "Ana Silva: text"; drop other tags.
    line = line.replace(/<v\s+([^>]+)>/g, '$1: ').replace(/<\/?[^>]+>/g, '').trim();
    if (!line || line === lastLine) continue; // Zoom repeats a cue that it splits over two times
    lastLine = line;

    const m = SPEAKER_RE.exec(line);
    const speaker = m ? m[1].trim() : null;
    const text = m ? m[2].trim() : line;
    const last = paragraphs.at(-1);
    if (speaker && last?.speaker === speaker) last.text += ` ${text}`;
    else paragraphs.push({ speaker, text });
  }
  return paragraphs;
}

function withoutNames(paragraphs) {
  const said = new Map(); // speaker → how much
  for (const { speaker, text } of paragraphs) if (speaker) said.set(speaker, (said.get(speaker) ?? 0) + text.length);
  const most = Math.max(...said.values());
  const instructor = [...said.keys()].find((name) => said.get(name) === most);
  const labels = new Map();
  for (const name of said.keys()) labels.set(name, name === instructor ? 'Instructor' : `Student ${[...labels.values()].filter((l) => l !== 'Instructor').length + 1}`);

  // The full name first, then its parts. A part that is also an ordinary word here
  // ("will", "mark") is left alone, or half the sentences would lose one.
  const all = paragraphs.map((p) => p.text).join(' ');
  const partsOf = (name) => name.split(/[^\p{L}'’-]+/u).filter((w) => w.length > 2 && !wordRe(w.toLowerCase()).test(all)).map((w) => w[0].toUpperCase() + w.slice(1));
  const parts = [...labels].flatMap(([name, label]) => [name, ...partsOf(name)].map((word) => [word, label]))
    .sort(([a], [b]) => b.length - a.length);
  const clean = (text) => parts.reduce((t, [word, label]) => t.replace(wordRe(word, 'gu'), label), text);
  return paragraphs.map(({ speaker, text }) => ({ speaker: speaker && labels.get(speaker), text: clean(text) }));
}

const wordRe = (word, flags = 'u') => new RegExp(`(?<![\\p{L}\\d])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d])`, flags);

// "week-01-class-2026-09-01.vtt" → "2026-09-01"; null when the name has no date.
export function dateFromFilename(name) {
  return /(\d{4}-\d{2}-\d{2})/.exec(name)?.[1] ?? null;
}
