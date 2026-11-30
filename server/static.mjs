// Static file serving for public/: content types, ETag, gzip, no path traversal.
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};
const COMPRESSIBLE = /^(text\/|application\/json|image\/svg|application\/manifest)/;

const ALIASES = { '/': 'index.html', '/proyector': 'proyector.html' };

export function createStatic(root) {
  const base = path.resolve(root);
  const gzCache = new Map();

  function resolveFile(pathname) {
    let rel = ALIASES[pathname];
    if (!rel) {
      let decoded;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        return null;
      }
      if (decoded.includes('\0') || decoded.includes('\\')) return null;
      const parts = decoded.split('/').filter(Boolean);
      if (!parts.length || parts.some((p) => p === '..' || p === '.' || p.startsWith('.'))) return null;
      rel = parts.join('/');
    }
    const full = path.resolve(base, rel);
    if (!full.startsWith(base + path.sep)) return null;
    return full;
  }

  /** Serves a GET/HEAD request. Resolves to true when it answered (including 404). */
  return async function serve(req, res, pathname) {
    const notFound = () => {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : 'No encontramos esa página.');
      return true;
    };
    const file = resolveFile(pathname);
    if (!file) return notFound();
    let st;
    try {
      st = await fsp.stat(file);
    } catch {
      return notFound();
    }
    if (!st.isFile()) return notFound();
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const etag = `"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': type,
      'Cache-Control': 'no-cache',
      ETag: etag,
      'Last-Modified': st.mtime.toUTCString(),
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Accept-Encoding',
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return true;
    }
    let body = await fsp.readFile(file);
    const wantsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    if (wantsGzip && COMPRESSIBLE.test(type) && body.length > 256) {
      let hit = gzCache.get(file);
      if (!hit || hit.etag !== etag) {
        hit = { etag, gz: zlib.gzipSync(body) };
        gzCache.set(file, hit);
      }
      body = hit.gz;
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  };
}
