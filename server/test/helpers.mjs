// Shared test helpers: ephemeral server, tiny JSON client, SSE reader, fixtures.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import Core from '../core-bridge.mjs';
import { createServer } from '../app.mjs';

export { Core };

export function robotOf(rival, name) {
  return { name: name ?? rival.name, ...rival.spec, ...rival.look };
}
export const [TORNADO, RULO, TITA, OLE] = Core.RIVALS;

export async function start(opts = {}) {
  const dataDir = opts.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'olim-'));
  const clock = { skew: 0 };
  const app = createServer({
    dataDir,
    quiet: true,
    now: () => Date.now() + clock.skew,
    finalBetMs: 200,
    challengeCooldownMs: 8000,
    porraCooldownMs: 1500,
    writeDebounceMs: 20,
    ...opts,
  });
  const port = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  async function api(method, url, { body, key, teacherKey, raw } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers['X-Key'] = key;
    if (teacherKey) headers['X-Teacher-Key'] = teacherKey;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  return { app, base, api, clock, dataDir, close: () => app.close() };
}

/** Creates a class and joins one player per rival; each gets that rival's examples as its brain. */
export async function classWith(t, rivals = [TORNADO, TITA]) {
  const created = (await t.api('POST', '/api/clases')).json;
  const players = [];
  for (const r of rivals) {
    const j = (await t.api('POST', `/api/clases/${created.code}/jugadores`, { body: { robot: robotOf(r) } })).json;
    const put = await t.api('PUT', `/api/clases/${created.code}/jugadores/${j.id}`, { key: j.key, body: { robot: j.robot, examples: r.examples } });
    if (put.status !== 200) throw new Error('PUT failed: ' + put.text);
    players.push({ ...j, rival: r });
  }
  return { code: created.code, teacherKey: created.teacherKey, players };
}

export function openSse(url) {
  const events = [];
  let buf = '';
  let req;
  const waiters = [];
  const ready = new Promise((resolve, reject) => {
    req = http.get(url, (res) => {
      res.setEncoding('utf8');
      resolve(res);
      res.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = /^event: (.*)$/m.exec(block);
          const data = /^data: (.*)$/m.exec(block);
          if (ev && data) events.push({ event: ev[1], data: JSON.parse(data[1]) });
          waiters.slice().forEach((w) => w());
        }
      });
    });
    req.on('error', reject);
  });
  return {
    ready,
    events,
    waitFor(pred, ms = 3000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const hit = events.find(pred);
          if (hit) {
            waiters.splice(waiters.indexOf(check), 1);
            clearTimeout(timer);
            resolve(hit);
          }
        };
        const timer = setTimeout(() => {
          waiters.splice(waiters.indexOf(check), 1);
          reject(new Error('timeout waiting for SSE event'));
        }, ms);
        waiters.push(check);
        check();
      });
    },
    close: () => req.destroy(),
  };
}
