// Serves the exported ./out folder the way GitHub Pages does for a project site:
// everything lives under the base path, /route resolves to route.html, and
// unknown paths return 404.html with a 404 status.
//
//   NEXT_PUBLIC_BASE_PATH=/infinite-dimensions npm run build
//   npm run preview            ->  http://localhost:4173/infinite-dimensions/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../out');
const BASE = (process.env.NEXT_PUBLIC_BASE_PATH ?? '/infinite-dimensions').replace(/\/+$/, '');
const PORT = Number(process.env.PORT ?? 4173);

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('No export found in ./out — run `npm run build` first.');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
};

function resolveFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const candidates =
    decoded === '/' ? ['/index.html'] : [decoded, `${decoded}.html`, `${decoded}/index.html`];
  for (const candidate of candidates) {
    const file = path.normalize(path.join(ROOT, candidate));
    if (!file.startsWith(ROOT)) continue;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

function send404(res, method) {
  res.writeHead(404, { 'content-type': TYPES['.html'] });
  res.end(method === 'HEAD' ? undefined : fs.readFileSync(path.join(ROOT, '404.html')));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const pathname = url.pathname;

  if (BASE && pathname === BASE) {
    res.writeHead(301, { location: `${BASE}/${url.search}` });
    res.end();
    return;
  }
  if (BASE && !pathname.startsWith(`${BASE}/`)) {
    send404(res, req.method ?? 'GET');
    return;
  }

  const file = resolveFile(BASE ? pathname.slice(BASE.length) || '/' : pathname);
  if (!file) {
    send404(res, req.method ?? 'GET');
    return;
  }

  res.writeHead(200, {
    'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'cache-control': 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Previewing ./out as GitHub Pages:  http://localhost:${PORT}${BASE}/`);
});
