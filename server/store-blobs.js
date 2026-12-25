// The API's storage on the host: @netlify/blobs behind the four methods that
// store-memory.js describes.
//
// "Saved" rests on knowing whether a write went through, and three habits of
// that client get in the way:
//
// - When an answer gets lost it sends the write again, and the second try runs
//   into the first: a save that worked is reported as "someone else was faster".
//   So each row is stored as { mark, value }, with a mark made up for that one
//   write. After a "no", the row itself tells whose it is.
// - A condition that is left empty is ignored, and the write replaces whatever is
//   there. Here it is refused.
// - A write to a row that was deleted in the meantime is an error to it. To the API
//   it is a condition that failed, like any other.
//
// Reads always ask for the latest version. Lists can't: a row may show up in one,
// or disappear from it, up to a minute late.
//
// `open` returns the client. It is called for every operation, because on the host
// the permission to use the storage arrives with each request and may not outlast it.
export function blobStore(open) {
  const read = (key) => open().getWithMetadata(checked(key), { type: 'json', consistency: 'strong' });

  return {
    async get(key) {
      const row = await read(key);
      return row && { value: row.data.value, etag: row.etag };
    },

    async set(key, value, condition = {}) {
      const { ifMatch, ifNew } = condition;
      if ('ifMatch' in condition && !ifMatch) throw new Error('a conditional write without a version to compare with');
      const only = ifMatch ? { onlyIfMatch: ifMatch } : ifNew ? { onlyIfNew: true } : {};
      const mark = crypto.randomUUID();
      try {
        const { modified } = await open().setJSON(checked(key), { mark, value }, only);
        if (modified) return true;
      } catch (err) {
        if (!ifMatch || err.status !== 404) throw err;
      }
      return (await read(key))?.data.mark === mark;
    },

    async delete(key) {
      await open().delete(checked(key));
    },

    async list(prefix) {
      const { blobs } = await open().list({ prefix });
      return [...new Set(blobs.map((b) => b.key))].sort();
    },
  };
}

// A key becomes part of an address as it is, so one with anything in it that
// means something there ("..", "?", "%") would reach another row. The host takes
// up to 600 bytes. (The message leaves the key out: it may name a record.)
function checked(key) {
  if (key.length > 600 || !/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(key)) throw new Error('not a key the storage can take');
  return key;
}

const TRIES = 3;
const TRY_MS = 4_000;

// What the client sends its requests with. By itself it waits for an answer
// without end, and five seconds before each new try, while a student looks at
// "Saving" on a page that gives up after fifteen. Connections do break: the
// host puts an idle function to sleep, and those it had open are dead when it
// wakes up. So a try gets a few seconds, the next one follows at once, and after
// the third the call has failed.
export function quickFetch({ fetch = globalThis.fetch, pause = (ms) => new Promise((r) => { setTimeout(r, ms); }) } = {}) {
  return async (url, options) => {
    // A compressed answer can come with an altered etag, which no conditional write would match.
    const headers = { ...options.headers, 'accept-encoding': 'identity' };
    let why;
    for (let n = 0; n < TRIES; n += 1) {
      if (n > 0) await pause(100 * 5 ** (n - 1));
      try {
        const res = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(TRY_MS) });
        if (res.status < 500) return res;
        why = `HTTP ${res.status}`;
        await res.body?.cancel();
      } catch (err) {
        why = err.cause?.code ?? err.name;
      }
    }
    // Not a 5xx, which would make the client start over at its own pace.
    return new Response(null, { status: 424, headers: { 'x-nf-error': `no answer from the storage: ${why}` } });
  };
}
