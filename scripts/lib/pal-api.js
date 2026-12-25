// How the instructor's commands (scripts/pal.js) talk to the site.

import site from '../../src/_data/site.js';

const PATIENCE_MS = 65_000; // the host stops a request after 60 seconds
const PAUSES_MS = [1_000, 4_000]; // before trying again when the connection or the site fails

// Something the instructor can do something about. Shown as its message alone.
export class Problem extends Error {}

const MEANING = {
  'not-allowed': 'The site did not accept the token in PAL_ADMIN_TOKEN.',
  'not-configured': 'This site has no admin token, or one with fewer than 32 characters. Set PAL_ADMIN_TOKEN in its host\'s settings, then deploy it again.',
  'too-many': 'Too many wrong tokens. Try again in an hour.',
};

// The token opens the way to what every student has saved. So it goes to this site and to
// nobody else: where it lives (src/_data/site.js), the address that the host gave it and those
// of its previews, and a copy that runs on this machine.
const OURS = /^([\w-]+--)?pal9000\.netlify\.app$/;

// → the address without anything after the host, or a Problem
function originOf(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    throw new Problem(`"${address}" is not a web address. It should look like ${site.origin}.`);
  }
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(here && url.protocol === 'http:')) {
    throw new Problem(`${address} has to start with https://, or the token could be read on its way.`);
  }
  if (!here && url.origin !== site.origin && !OURS.test(url.hostname)) {
    throw new Problem(`${url.origin} is not an address of this site (src/_data/site.js), so it does not get the token.`);
  }
  return url.origin;
}

// `pausesMs: []` gives up at the first failure.
export function connect({ url, token, pausesMs = PAUSES_MS }) {
  const origin = originOf(url);

  // Checked here because fetch would print a token it can't send.
  function authorization() {
    const clean = token?.trim();
    if (!clean) throw new Problem('Set the environment variable PAL_ADMIN_TOKEN to the site\'s admin token first.');
    if (!/^[\x21-\x7e]+$/.test(clean)) throw new Problem('PAL_ADMIN_TOKEN has spaces or characters in it that no token has.');
    return `Bearer ${clean}`;
  }

  // → { status, answer }, or a Problem if what answered isn't the site's API.
  async function ask(path, options) {
    let res;
    let text;
    try {
      res = await fetch(`${origin}/api/${path}`, { ...options, redirect: 'manual', signal: AbortSignal.timeout(PATIENCE_MS) });
      text = await res.text();
    } catch (err) {
      const why = err.name === 'TimeoutError' ? `no answer within ${PATIENCE_MS / 1000} seconds` : (err.cause?.code ?? err.message);
      throw Object.assign(new Problem(`Could not reach ${origin} (${why}).`), { again: true });
    }
    if (res.status >= 300 && res.status < 400) {
      const to = new URL(res.headers.get('location') ?? '/', origin).origin;
      throw new Problem(`${origin} sends its visitors on to ${to}. Use --url ${to}`);
    }
    if (!/json/.test(res.headers.get('content-type') ?? '')) {
      throw new Problem(`${origin} has no PAL 9000 API: ${path} answered HTTP ${res.status} with something else.`);
    }
    return { status: res.status, answer: JSON.parse(text) };
  }

  async function post(path, body = {}) {
    const options = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization() },
      body: JSON.stringify(body),
    };
    for (let attempt = 0; ; attempt += 1) {
      let problem;
      try {
        const { status, answer } = await ask(path, options);
        if (status === 200) return answer;
        const known = MEANING[answer.error];
        problem = new Problem(known ?? `The site refused ${path}: ${answer.error ?? `HTTP ${status}`}.`);
        problem.again = status >= 500 && !known;
      } catch (err) {
        problem = err;
      }
      if (!problem.again || attempt >= pausesMs.length) throw problem;
      await new Promise((r) => { setTimeout(r, pausesMs[attempt]); });
    }
  }

  return {
    origin,
    // → { ok, term }: does the storage answer, and for which semester? No token needed.
    health: async () => (await ask('health')).answer,
    // Every admin route may safely be asked twice, which this does when the
    // first try fails for reasons that may pass.
    post,
  };
}
