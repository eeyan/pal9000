// A connection of its own between a device and the site, with everything that can go
// wrong on the way, and with new versions of the site. (A browser can be told to fail
// its requests, too, but not those that a service worker makes.) In a scenario:
//
//   const line = await t.line();
//   await open(page, `${line.url}/week-1/`);
//   line.trouble = (path) => (path.startsWith('/api/') ? 'drop' : null);
//
// `trouble` says what happens to a request:
//   'drop'     no connection
//   'lose'     the site does its work, and the answer gets lost
//   'cut'      half of the answer arrives
//   'stall'    nothing comes back, until the trouble is another
//   'portal'   the sign-in page of a Wi-Fi answers instead
//   500        an error page
//   { wait }   the answer takes that many ms longer
//
// `publish()` puts the next version of the site online: the same files, at the address
// of another build. Those of the last one are gone then, as on the host. `change` can
// alter a page or a script on its way.
//
// `movedTo = 'http://…'` makes this the site's old address. It sends everybody on to that
// one, and takes its service worker away, as netlify.toml says for the real one.
import { createServer, request } from 'node:http';
import { changeAll } from '../../src/lib/site-build.js';

const PORTAL = '<!doctype html><title>Free Wi-Fi</title><h1>Welcome to Free Wi-Fi</h1><form action="/login"><button>Connect</button></form>';
const HTML = { 'Content-Type': 'text/html' };

export async function line(site) {
  const { port } = new URL(site);
  const real = /"stamp":"(\w+)"/.exec(await (await fetch(`${site}/sw.js`)).text())[1];
  const stalled = new Set();
  let trouble = () => null;
  let version = 1;
  const stamp = () => (version === 1 ? real : `${real}v${version}`);

  const it = {
    asked: [], // paths, in order
    change: (path, text) => text,
    movedTo: null,
    publish() { version += 1; },
    get stamp() { return stamp(); },
    get trouble() { return trouble; },
    set trouble(fn) {
      trouble = fn;
      for (const socket of stalled) socket.destroy();
      stalled.clear();
    },
  };

  const forward = (req, wanted = req.url) => new Promise((resolve, reject) => {
    const path = wanted.replace(`/assets/${stamp()}/`, `/assets/${real}/`);
    const out = request({ host: '127.0.0.1', port, path, method: req.method, headers: req.headers }, async (answer) => {
      const parts = [];
      for await (const part of answer) parts.push(part);
      const { 'transfer-encoding': chunked, ...headers } = answer.headers;
      const body = Buffer.concat(parts);
      const isText = /html|javascript/.test(headers['content-type']);
      const text = () => (path.endsWith('/site.json') ? changeAll(body.toString(), it.change) : it.change(path, body.toString()));
      resolve({ status: answer.statusCode, headers, body: isText || path.endsWith('/site.json') ? Buffer.from(text().replaceAll(real, stamp())) : body });
    });
    out.on('error', reject);
    req.pipe(out);
  });

  async function answer(req, res) {
    const { pathname } = new URL(req.url, site);
    const what = trouble(pathname);
    it.asked.push(pathname);
    if (what === 'drop') throw new Error('no connection');
    if (what === 'stall') { stalled.add(req.socket); return; }
    if (what === 'portal') { res.writeHead(200, HTML).end(PORTAL); return; }
    if (typeof what === 'number') { res.writeHead(what, HTML).end('<h1>Something went wrong</h1>'); return; }
    if (it.movedTo && pathname !== '/sw.js') { res.writeHead(302, { Location: it.movedTo + req.url }).end(); return; }
    const build = /^\/assets\/(\w+)\/(js|css)\//.exec(pathname)?.[1];
    if (build && build !== stamp()) { res.writeHead(404, HTML).end('<h1>Not found</h1>'); return; }
    const { status, headers, body } = await forward(req, it.movedTo ? '/sw-gone.js' : req.url);
    if (what?.wait) await new Promise((done) => { setTimeout(done, what.wait); });
    if (what === 'lose') throw new Error('the answer got lost');
    res.writeHead(status, { ...headers, 'content-length': body.length });
    if (what !== 'cut') { res.end(body); return; }
    res.write(body.subarray(0, body.length / 2), () => req.socket.destroy());
  }

  const server = createServer((req, res) => { answer(req, res).catch(() => req.socket.destroy()); });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  return Object.assign(it, {
    url: `http://localhost:${server.address().port}`,
    close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }),
  });
}
