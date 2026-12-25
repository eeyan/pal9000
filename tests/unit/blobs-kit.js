// The host's storage in miniature: what @netlify/blobs talks to, as a `fetch`.
// The package comes with a local server too (functions.test.js uses it), but that
// one isn't atomic and never fails. This one is, as the real one is said to be,
// and it does.
import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const etagOf = (body) => `"${createHash('md5').update(body).digest('hex')}"`;
const lost = (name = 'TypeError') => Object.assign(new Error('fetch failed'), { name, cause: { code: 'ECONNRESET' } });

export function fakeHost() {
  const rows = new Map(); // key → { body, etag }
  const past = []; //        every change so far, for lists that lag behind: [key, etag or null]
  const host = {
    rows,
    requests: [], // 'GET acct/x', 'PUT acct/x', 'LIST acct/'
    pageSize: 1000,
    // What goes wrong with a request: ({ method, key }) → nothing, or
    //   'refused'     it never arrives, and the connection breaks
    //   'unanswered'  it is carried out, and the connection breaks
    //   'late'        no answer in time, and it is carried out some time later
    //   500           it isn't carried out, and that is the answer
    //   '502 done'    it is, and that is the answer
    trouble: () => null,
    // How many changes behind the next list is.
    lag: () => 0,
    // `await host.settled`: every late request so far has been carried out.
    settled: null,
    // A storage client like the one a function gets.
    client: (options) => getStore({
      name: 'test', siteID: 'site', token: 'token', edgeURL: 'https://edge.example', uncachedEdgeURL: 'https://uncached.example', consistency: 'strong', fetch: host.fetch, ...options,
    }),
  };

  const answer = (status, body = null, headers = {}) => new Response(body, { status, headers });

  function change(key, row) {
    if (row) rows.set(key, row); else rows.delete(key);
    past.push([key, row?.etag ?? null]);
  }

  function list(params) {
    const known = new Map();
    for (const [key, etag] of past.slice(0, past.length - host.lag())) if (etag) known.set(key, etag); else known.delete(key);
    const from = params.get('cursor') ?? '';
    const keys = [...known.keys()].filter((k) => k.startsWith(params.get('prefix') ?? '') && k > from).sort();
    const page = keys.slice(0, host.pageSize);
    return Response.json({
      blobs: page.map((key) => ({ key, etag: known.get(key) })), directories: [], ...(keys.length > page.length && { next_cursor: page.at(-1) }),
    });
  }

  function carryOut(method, key, params, headers, body) {
    const row = rows.get(key);
    if (method === 'GET' && !key) return list(params);
    // Compressing an answer turns its etag into a weak one, which matches nothing.
    if (method === 'GET') return row ? answer(200, row.body, { etag: headers['accept-encoding'] === 'identity' ? row.etag : `W/${row.etag}` }) : answer(404);
    if (method === 'DELETE') { change(key, null); return answer(204); }
    if (headers['if-none-match'] === '*' && row) return answer(412);
    if (headers['if-match'] && !row) return answer(404);
    if (headers['if-match'] && headers['if-match'] !== row.etag) return answer(412);
    const etag = etagOf(body);
    change(key, { body, etag });
    return answer(200, null, { etag });
  }

  host.fetch = async (address, { method, headers = {}, body }) => {
    const url = new URL(address);
    const verb = method.toUpperCase();
    const key = decodeURIComponent(url.pathname.split('/').slice(3).join('/'));
    if (verb === 'GET' && key && url.hostname !== 'uncached.example') throw new Error('a read that may be out of date');
    host.requests.push(key ? `${verb} ${key}` : `LIST ${url.searchParams.get('prefix') ?? ''}`);
    const trouble = host.trouble({ method: verb, key, headers });
    await new Promise(setImmediate); // whoever else is waiting gets a turn
    const run = () => carryOut(verb, key, url.searchParams, headers, body);
    if (trouble === 'refused') throw lost();
    if (trouble === 'unanswered') { run(); throw lost(); }
    if (trouble === 'late') {
      const landing = new Promise((r) => { setTimeout(() => r(run()), 5); });
      host.settled = Promise.all([host.settled, landing]);
      throw lost('TimeoutError');
    }
    if (typeof trouble === 'number') return answer(trouble);
    if (trouble) { run(); return answer(Number.parseInt(trouble, 10)); }
    return run();
  };
  return host;
}
