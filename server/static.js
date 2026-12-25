// Serves the built client from dist/. Files are read once, then kept in memory with a gzip copy.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const compress = promisify(gzip);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};
const COMPRESSIBLE = /^(text\/|application\/(json|manifest)|image\/svg)|wasm|gltf/;
const HASHED = /^\/assets\/.+-[\w-]{8,}\.\w+$/; // the names Vite gives built assets

const NOT_BUILT = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Tumbledeck: not built yet</title>
<body style="font:18px/1.5 system-ui;max-width:34em;margin:15vh auto;padding:0 1.5em">
<h1>The game client hasn't been built yet</h1>
<p>The game server is running, but there is no <code>dist/</code> folder to serve.</p>
<p>Run <code>npm run build</code> and reload this page. While developing, use <code>npm run dev</code> and open the address Vite prints.</p>`;

export function createStaticHandler(distDir) {
  const root = resolve(distDir);
  const cache = new Map(); // only ever holds files that exist, so its size is bounded by dist/

  async function load(pathname) {
    const path = resolve(join(root, pathname));
    if (!path.startsWith(root + sep)) return null;
    const cached = cache.get(path);
    if (cached) return cached;
    let body;
    try {
      body = await readFile(path);
    } catch (err) {
      if (['ENOENT', 'EISDIR', 'ENOTDIR', 'ENAMETOOLONG'].includes(err.code)) return null;
      throw err;
    }
    const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
    const file = {
      body,
      type,
      zipped: COMPRESSIBLE.test(type) && body.length > 1024 ? await compress(body) : null,
      etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 20)}"`,
    };
    // index.html is re-read every time, so a rebuild shows up without a restart.
    if (path !== join(root, 'index.html')) cache.set(path, file);
    return file;
  }

  return async function serve(req, res, pathname) {
    let file = pathname === '/' ? null : await load(pathname);
    let cacheControl = HASHED.test(pathname) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
    if (!file || pathname === '/index.html') {
      // A missing file is an error; any other path is a page of the app.
      if (!file && extname(pathname)) return sendText(res, 404, 'Not found');
      file = await load('/index.html');
      cacheControl = 'no-cache';
      if (!file) return sendText(res, 503, NOT_BUILT, TYPES['.html']);
    }

    const headers = { 'Cache-Control': cacheControl, ETag: file.etag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === file.etag) return res.writeHead(304, headers).end();
    const zipped = file.zipped && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const body = zipped ? file.zipped : file.body;
    if (zipped) headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, { ...headers, 'Content-Type': file.type, 'Content-Length': body.length }).end(body);
  };
}

export function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store' }).end(text);
}
