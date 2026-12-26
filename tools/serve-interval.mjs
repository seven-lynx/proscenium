#!/usr/bin/env node
// Serve Interval the way its README says a host must: any /interval/* path that has no file of
// its own is answered with showcase/interval/index.html, so a deep link opens the station cold.
// `node tools/serve-interval.mjs [port]`; prints the log URL and both station URLs.

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'interval');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

function resolvePath(pathname) {
  let clean = decodeURIComponent(pathname.split('?')[0]);
  if (clean.startsWith('/interval')) {
    clean = `/showcase/interval${clean.slice('/interval'.length)}`;
  }
  if (clean.endsWith('/')) clean += 'index.html';
  const file = path.join(ROOT, clean.replace(/^\/+/, ''));
  if (!file.startsWith(ROOT)) return null;
  if (existsSync(file) && statSync(file).isFile()) return file;
  // A route with no extension is a station deep link: serve the document, not a 404.
  if (!path.extname(clean)) return path.join(SITE, 'index.html');
  return null;
}

export function startServer(port = 0) {
  const server = createServer((request, response) => {
    const file = resolvePath(request.url ?? '/');
    if (!file) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('not found\n');
      return;
    }
    const body = readFileSync(file);
    response.writeHead(200, {
      'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'content-length': body.length,
    });
    response.end(body);
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) {
  const port = Number(process.argv[2] ?? 8090);
  const { port: bound } = await startServer(port);
  console.log(`serve-interval  http://127.0.0.1:${bound}/interval/`);
  console.log(`  station one    http://127.0.0.1:${bound}/interval/one`);
  console.log(`  station two    http://127.0.0.1:${bound}/interval/two`);
  console.log(`  station three  http://127.0.0.1:${bound}/interval/three`);
  console.log(`  station four   http://127.0.0.1:${bound}/interval/four`);
  console.log('Ctrl-C to stop.');
}
