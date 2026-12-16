// Serves apps/web/dist the way GitHub Pages does, for E2E tests and Lighthouse:
// under /below-the-surface/, directories redirect to a trailing slash and serve index.html,
// unknown paths get 404.html with status 404. Usage: node scripts/serve-pages.mjs [port]
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = resolve('apps/web/dist');
const BASE = '/below-the-surface';
const PORT = Number(process.argv[2] ?? process.env.PORT ?? 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain', '.map': 'application/json', '.webmanifest': 'application/manifest+json',
};

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

function send(res, status, file) {
  res.writeHead(status, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' ) { res.writeHead(302, { location: `${BASE}/` }).end(); return; }
  if (!url.pathname.startsWith(BASE)) return send(res, 404, join(ROOT, '404.html'));
  const rel = decodeURIComponent(url.pathname.slice(BASE.length)) || '/';
  const path = normalize(join(ROOT, rel));
  if (!path.startsWith(ROOT)) { res.writeHead(400).end(); return; }
  if (isFile(path)) return send(res, 200, path);
  if (isDir(path)) {
    if (!url.pathname.endsWith('/')) { res.writeHead(301, { location: `${url.pathname}/${url.search}` }).end(); return; }
    if (isFile(join(path, 'index.html'))) return send(res, 200, join(path, 'index.html'));
  }
  send(res, 404, join(ROOT, '404.html'));
}).listen(PORT, '127.0.0.1', () => console.log(`pages build on http://127.0.0.1:${PORT}${BASE}/`));
