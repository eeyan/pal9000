// The built site and its API together, on this machine only: for the dev server
// and for the browser tests. The API is the real one, with a store in memory or
// in a file.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createApi } from '../../server/api.js';
import { routes } from '../../server/host.js';
import { memoryStore } from '../../server/store-memory.js';
import { changeAll } from '../../src/lib/site-build.js';
import { SERVER_COPY, TERM } from '../../src/assets/js/term.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ics': 'text/calendar; charset=utf-8',
};

// The headers the host adds to every page, read from its own settings, so that a
// page that breaks the security policy breaks here too.
const HOST = readFileSync(join(import.meta.dirname, '../../netlify.toml'), 'utf8').split('[headers.values]')[1].split('[[')[0];
const HEADERS = Object.fromEntries([...HOST.matchAll(/^\s*([\w-]+) = "(.*)"$/gm)].map(([, name, value]) => [name, value]));

// → { url, store, api, close(), down }
// Set `down` to true and nothing answers any more, as if the host were gone.
// `rewrite(path, body)` can change a file on its way out, also in the one piece that
// the service worker gets.
export async function serve(dir, { port = 0, store = memoryStore(), clock = Date.now, adminToken = null, rewrite = (path, body) => body, log = console.error } = {}) {
  const api = createApi({
    store, term: TERM.id, withRecords: SERVER_COPY, forgetAfter: null, adminToken, clock, routes, insecureCookie: true, log,
  });
  const site = { store, api, down: false };

  function file(path) {
    const at = join(dir, normalize(decodeURIComponent(path)));
    if (!at.startsWith(dir)) return null;
    if (existsSync(at) && statSync(at).isDirectory()) return existsSync(join(at, 'index.html')) ? join(at, 'index.html') : null;
    return existsSync(at) ? at : null;
  }

  async function answer(req, res) {
    if (site.down) { req.socket.destroy(); return; }
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const reply = await api.handle(new Request(url, {
        method: req.method, headers: req.headers, ...(chunks.length && { body: Buffer.concat(chunks) }),
      }), { ip: req.socket.remoteAddress });
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      res.end(Buffer.from(await reply.arrayBuffer()));
      return;
    }
    const found = file(url.pathname);
    const at = found ?? file('/404.html');
    const change = found?.endsWith('/site.json') ? (path, body) => changeAll(body, rewrite) : rewrite;
    res.writeHead(found ? 200 : 404, { ...HEADERS, 'Content-Type': TYPES[at ? extname(at) : ''] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(at ? change(url.pathname, readFileSync(at)) : 'Not found');
  }

  const server = createServer((req, res) => {
    answer(req, res).catch((err) => { log(err); if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  await new Promise((resolve, reject) => { server.once('error', reject).listen(port, '127.0.0.1', resolve); });
  return Object.assign(site, {
    url: `http://localhost:${server.address().port}`,
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  });
}
