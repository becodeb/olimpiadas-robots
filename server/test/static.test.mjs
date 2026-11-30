import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from './helpers.mjs';

function rawGet(base, rawPath, headers = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path: rawPath, method: 'GET', headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('static files: index, proyector, js, gzip, etag, 404', async (t) => {
  const s = await start();
  t.after(s.close);
  const idx = await rawGet(s.base, '/');
  assert.equal(idx.status, 200);
  assert.match(idx.headers['content-type'], /^text\/html; charset=utf-8/);
  assert.equal(idx.headers['cache-control'], 'no-cache');
  assert.match(idx.body.toString(), /Olimpíadas de Robots/);
  const pro = await rawGet(s.base, '/proyector');
  assert.equal(pro.status, 200);
  assert.match(pro.body.toString(), /Proyector/);
  const js = await rawGet(s.base, '/core.js');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /^text\/javascript/);
  assert.equal(js.headers['content-encoding'], undefined);
  const gz = await rawGet(s.base, '/core.js', { 'Accept-Encoding': 'gzip, deflate' });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.ok(gz.body.length < js.body.length / 2);
  const again = await rawGet(s.base, '/core.js', { 'If-None-Match': js.headers.etag });
  assert.equal(again.status, 304);
  assert.equal((await rawGet(s.base, '/no-existe.js')).status, 404);
  assert.equal((await rawGet(s.base, '/api/nada')).status, 404);
});

test('static files cannot escape public/', async (t) => {
  const s = await start();
  t.after(s.close);
  const attempts = [
    '/../server/app.mjs', '/%2e%2e/server/app.mjs', '/..%2fserver%2fapp.mjs', '/%2e%2e%2fserver%2fapp.mjs',
    '/foo/../../server/app.mjs', '/..%5cserver%5capp.mjs', '/%00', '/.git/config', '/%2e%2e/%2e%2e/etc/passwd',
    '//etc/passwd', '/index.html%00.png', '/%E0%A4%A',
  ];
  for (const p of attempts) {
    const r = await rawGet(s.base, p);
    assert.notEqual(r.status, 200, p);
    assert.ok(!r.body.toString().includes('createServer'), p);
    assert.ok(!r.body.toString().includes('root:'), p);
  }
  const r = await rawGet(s.base, '/', {});
  assert.equal(r.status, 200);
});

test('a custom public dir is served and only files from it', async (t) => {
  const pub = fs.mkdtempSync(path.join(os.tmpdir(), 'olim-pub-'));
  fs.writeFileSync(path.join(pub, 'index.html'), '<h1>hola</h1>');
  fs.writeFileSync(path.join(pub, 'a.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(path.dirname(pub), 'olim-secret.txt'), 'secreto');
  const s = await start({ publicDir: pub });
  t.after(s.close);
  assert.equal((await rawGet(s.base, '/')).body.toString(), '<h1>hola</h1>');
  assert.equal((await rawGet(s.base, '/a.svg')).headers['content-type'], 'image/svg+xml');
  assert.equal((await rawGet(s.base, '/proyector')).status, 404);
  assert.notEqual((await rawGet(s.base, '/../olim-secret.txt')).status, 200);
  assert.notEqual((await rawGet(s.base, `/..%2f${path.basename(pub)}-x/../olim-secret.txt`)).status, 200);
});
