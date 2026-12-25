// What students write to the instructor: feedback about the site, and problems
// with a question.
//
// Nothing here says who wrote it, and no two messages can be told to come from
// the same person. The request brings no pass and no cookie, and all that is
// kept is the message, what it is about and the day it arrived: not the time,
// the address or the browser. `nonce` is a random number the page makes up for
// one message only. The message is stored under it, so a page that never heard
// back can send the same again without it being there twice.
//
//   feedback/<term>/<nonce>   { on, kind, about, text, question, pick, mixed, page, build, done }
//                             { deleted }  by the instructor

import { TERM } from '../src/assets/js/term.js';
import { ABOUT, needsText, TEXT_MAX } from '../src/assets/js/topics.js';
import { each, HttpError, json } from './api.js';

const NONCE_RE = /^[\w-]{16,40}$/;
const QUESTION_RE = /^w\d{2}-q\d{2,3}$/;
const LISTED_MAX = 400; // the host refuses an answer over 6 MB, and a message can take 12 KB

const folder = (term) => `feedback/${term}/`;
const matches = (re, x) => typeof x === 'string' && re.test(x);
const has = (map, key) => Object.keys(map).includes(key);

// The day a moment falls on where the class is, as 'YYYY-MM-DD' (which is how
// Swedes write a date).
const dayOf = (now) => new Intl.DateTimeFormat('sv', { timeZone: TERM.zone }).format(now);

// Line breaks stay. Other control characters, and the invisible ones that turn
// the direction of text around, could garble the terminal this is read in.
function clean(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/\r\n?|[\u2028\u2029]/g, '\n').replaceAll('\t', ' ')
    .replace(/[^\P{Cc}\n]|[\u202A-\u202E\u2066-\u2069]/gu, '').trim();
}

function messageIn({ kind, about = null, question, pick, mixed, page, build, text: typed }) {
  const known = has(ABOUT, kind) && (about === null || has(ABOUT[kind], about));
  const onQuestion = kind === 'question';
  if (!known || (onQuestion && !matches(QUESTION_RE, question))) throw new HttpError(400, 'bad-feedback');
  const text = clean(typed);
  if (text.length > TEXT_MAX) throw new HttpError(400, 'too-long', { max: TEXT_MAX });
  if (!text && needsText(kind, about)) throw new HttpError(400, 'empty');
  return {
    kind,
    about,
    text,
    question: onQuestion ? question : null,
    // The rest is only helpful, and never a reason to turn a message away.
    // `pick` is what the student had answered. `mixed`: the answers were in another
    // order on their screen, so a letter in the text may mean another answer here.
    pick: onQuestion && matches(/^[A-D]$/, pick) ? pick : null,
    mixed: onQuestion && mixed === true,
    // What follows a ? or # could be a code meant for one student.
    page: matches(/^\/[\w./-]{0,99}([?#]|$)/, page) ? page.split(/[?#]/)[0] : null,
    build: matches(/^[\w.-]{1,40}$/, build) ? build : null,
  };
}

async function send({ body, ip, now, store, limit, term }) {
  limit('feedback', ip, 100, now);
  // A field nobody can see on the page. What fills it in is a program, and it
  // may as well believe that this worked.
  if (body.website) return json(200, { ok: true });
  if (!matches(NONCE_RE, body.nonce)) throw new HttpError(400, 'bad-feedback');
  await store.set(folder(term) + body.nonce, { on: dayOf(now), ...messageIn(body), done: false }, { ifNew: true });
  return json(200, { ok: true });
}

// ---------- for the instructor ----------

// The newest first. Within a day the order means nothing: it isn't known.
async function list({ body, store, read, term }) {
  const entries = [];
  await each(await store.list(folder(term)), async (key) => {
    const message = await read(key);
    if (message && !message.deleted && (body.all === true || !message.done)) entries.push({ id: key.slice(folder(term).length), ...message });
  });
  entries.sort((a, b) => (a.on + a.id > b.on + b.id ? -1 : 1));
  return json(200, { ok: true, entries: entries.slice(0, LISTED_MAX), total: entries.length });
}

function keyOf(id, term) {
  if (!matches(NONCE_RE, id)) throw new HttpError(404, 'no-message');
  return folder(term) + id;
}

async function done({ body, swap, term }) {
  const message = await swap(keyOf(body.id, term), (x) => (x && !x.done ? { ...x, done: true } : undefined));
  if (!message || message.deleted) throw new HttpError(404, 'no-message');
  return json(200, { ok: true });
}

// The number stays behind, without the message. Otherwise a page that sends it
// once more, or an older copy that is put back (admin.js), would bring it back.
async function remove({ body, swap, term }) {
  await swap(keyOf(body.id, term), (x) => (x && !x.deleted ? { deleted: true } : undefined));
  return json(200, { ok: true });
}

export const feedbackRoutes = {
  'POST feedback': send,
  'POST admin/feedback': list,
  'POST admin/feedback/done': done,
  'POST admin/feedback/delete': remove,
};
