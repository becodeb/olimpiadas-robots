// Playing at home: home codes, progress sync, free mode, and loading class files from before these features.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, classWith, robotOf, Core, TORNADO, RULO, TITA, OLE } from './helpers.mjs';

const HOME_RE = /^[A-Z]{4}-[2346789]{3}$/;
const J = (s, p) => `/api/clases/${s.code}/jugadores${p ?? ''}`;
const fase = (s, phase) => s.api('POST', `/api/clases/${s.code}/fase`, { teacherKey: s.teacherKey, body: { phase } });
const at = (s, ts) => {
  s.clock.skew = ts - Date.now();
};

test('budget: 40 examples are accepted, 41 are not', async (t) => {
  const s = await start();
  t.after(s.close);
  const j = (await s.api('POST', J(s), { body: { robot: robotOf(TORNADO) } })).json;
  const many = Array.from({ length: 41 }, (_, i) => ({ id: i + 1, f: [0.1, 0.1, 0.1, 0.5, 0, 0.5, 0.5, 0.5], a: 'empujar' }));
  assert.equal(Core.BUDGET, 40);
  assert.equal((await s.api('PUT', J(s, '/' + j.id), { key: j.key, body: { robot: j.robot, examples: many.slice(0, 40) } })).status, 200);
  assert.equal((await s.api('PUT', J(s, '/' + j.id), { key: j.key, body: { robot: j.robot, examples: many } })).status, 400);
});

test('home codes: friendly, unique, in the private view, and the same after a restart', async (t) => {
  const s = await start();
  const joined = [];
  for (let i = 0; i < 30; i++) joined.push((await s.api('POST', J(s), { body: { robot: robotOf(TORNADO, 'R' + i) } })).json);
  const codes = joined.map((j) => j.homeCode);
  assert.ok(codes.every((c) => HOME_RE.test(c)), codes.join());
  assert.equal(new Set(codes).size, codes.length);
  const priv = (await s.api('GET', J(s, `/${joined[3].id}/privado`), { key: joined[3].key })).json;
  assert.equal(priv.homeCode, joined[3].homeCode);
  assert.equal((await s.api('GET', J(s, `/${joined[3].id}/privado`), { key: joined[4].key })).status, 403);
  const dataDir = s.dataDir;
  await s.close();
  const s2 = await start({ dataDir });
  t.after(s2.close);
  const again = (await s2.api('GET', `/api/clases/${s2.code}/jugadores/${joined[3].id}/privado`, { key: joined[3].key })).json;
  assert.equal(again.homeCode, joined[3].homeCode);
});

test('POST /api/codigo restores the same player from any browser, however the code is typed', async (t) => {
  const s = await start();
  t.after(s.close);
  const { players } = await classWith(s, [TORNADO, TITA]);
  const a = players[0];
  const progress = { stickers: ['x', 'y'], flags: { listo: true }, stats: { plays: 12 } };
  assert.equal((await s.api('PUT', J(s, '/' + a.id), { key: a.key, body: { robot: a.robot, examples: TORNADO.examples, progress } })).status, 200);
  const code = (await s.api('GET', J(s, `/${a.id}/privado`), { key: a.key })).json.homeCode;
  for (const typed of [code, code.toLowerCase(), code.replace('-', ' '), code.replace('-', ''), '  ' + code + ' ']) {
    const r = await s.api('POST', '/api/codigo', { body: { code: typed } });
    assert.equal(r.status, 200, typed);
    assert.equal(r.json.classCode, s.code);
    assert.equal(r.json.id, a.id);
    assert.equal(r.json.key, a.key);
    assert.equal(r.json.robot.name, a.robot.name);
    assert.equal(r.json.examples.length, TORNADO.examples.length);
    assert.deepEqual(r.json.progress, progress);
  }
  // the key that comes back really is the player's
  const r = (await s.api('POST', '/api/codigo', { body: { code } })).json;
  assert.equal((await s.api('GET', J(s, `/${r.id}/privado`), { key: r.key })).status, 200);
  const bad = await s.api('POST', '/api/codigo', { body: { code: 'NADA-222' } });
  assert.equal(bad.status, 404);
  assert.match(bad.json.error, /No encontramos ese código/);
  assert.equal((await s.api('POST', '/api/codigo', { body: { code: 42 } })).status, 404);
});

test('POST /api/codigo is rate limited per IP, and wrong guesses are limited overall', async (t) => {
  const s = await start({ codeRateMax: 10, codeFailMax: 15 });
  t.after(s.close);
  let last;
  for (let i = 0; i < 10; i++) last = await s.api('POST', '/api/codigo', { body: { code: 'LUNA-222' } });
  assert.equal(last.status, 404);
  const blocked = await s.api('POST', '/api/codigo', { body: { code: 'LUNA-222' } });
  assert.equal(blocked.status, 429);
  assert.match(blocked.json.error, /Esperá/);
  // a different address has its own allowance, but the global count of wrong codes still closes the door
  const post = (ip) => fetch(s.base + '/api/codigo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify({ code: 'LUNA-222' }) }).then((r) => r.status);
  const got = [];
  for (let i = 0; i < 8; i++) got.push(await post('10.0.0.' + i));
  assert.ok(got.includes(429), got.join());
});

test('teacher: GET /codigos lists robot and code, only with the teacher key', async (t) => {
  const s = await start();
  t.after(s.close);
  const { players } = await classWith(s, [TORNADO, RULO, TITA]);
  assert.equal((await s.api('GET', `/api/clases/${s.code}/codigos`)).status, 403);
  const r = await s.api('GET', `/api/clases/${s.code}/codigos`, { teacherKey: s.teacherKey });
  assert.equal(r.status, 200);
  assert.equal(r.json.length, 3);
  for (const p of players) {
    const row = r.json.find((x) => x.id === p.id);
    assert.equal(row.name, p.robot.name);
    assert.match(row.homeCode, HOME_RE);
  }
});

test('progress: any plain JSON object up to 32 KB, replaced as a whole, also during the Copa', async (t) => {
  const s = await start();
  t.after(s.close);
  const { players } = await classWith(s, [TORNADO, TITA], 'desafios');
  const [a] = players;
  const put = (progress) => s.api('PUT', J(s, '/' + a.id), { key: a.key, body: { robot: a.robot, examples: TORNADO.examples, progress } });
  const restore = async () => (await s.api('POST', '/api/codigo', { body: { code: (await s.api('GET', J(s, `/${a.id}/privado`), { key: a.key })).json.homeCode } })).json.progress;
  assert.equal((await put({ n: 1 })).status, 200);
  assert.deepEqual(await restore(), { n: 1 });
  assert.equal((await put({ pad: 'x'.repeat(31 * 1024) })).status, 200);
  assert.equal((await put({ pad: 'x'.repeat(33 * 1024) })).status, 413);
  assert.equal((await put([1, 2])).status, 400);
  assert.equal((await put('hola')).status, 400);
  assert.equal((await restore()).pad.length, 31 * 1024, 'a refused progress changes nothing');
  // a PUT without progress leaves it alone
  assert.equal((await s.api('PUT', J(s, '/' + a.id), { key: a.key, body: { robot: a.robot, examples: TORNADO.examples } })).status, 200);
  assert.equal((await restore()).pad.length, 31 * 1024);
  // the progress-only endpoint needs the key and works while the robot is frozen for the Copa
  await fase(s, 'torneo');
  const ro = (key, progress) => s.api('PUT', J(s, `/${a.id}/progreso`), { key, body: { progress } });
  assert.equal((await ro('mal', { n: 2 })).status, 403);
  assert.equal((await ro(a.key, { n: 2 })).status, 200);
  assert.deepEqual(await restore(), { n: 2 });
  assert.equal((await s.api('PUT', J(s, '/' + a.id), { key: a.key, body: { robot: a.robot, examples: [] } })).status, 409);
});

test('challenges leave a structured note for "Mientras no estabas"', async (t) => {
  const s = await start();
  t.after(s.close);
  const { players } = await classWith(s, [TORNADO, TITA], 'desafios');
  const [a, b] = players;
  await s.api('POST', `/api/clases/${s.code}/desafios`, { key: b.key, body: { from: b.id, to: a.id } });
  const n = (await s.api('GET', J(s, `/${a.id}/privado`), { key: a.key })).json.notifications[0];
  assert.equal(n.kind, 'desafio');
  assert.equal(n.from, b.id);
  assert.equal(n.fromName, b.robot.name);
  assert.ok(['ganaste', 'perdiste', 'empate'].includes(n.result));
  assert.ok(n.duelId && n.at);
});

/* ---------- loading a class file written before home codes and free mode ---------- */
async function oldClassFile(t, { phase = 'premios', premiosAgoMs = 40 * 60e3 } = {}) {
  const s = await start();
  const { players } = await classWith(s, [TORNADO, RULO, TITA, OLE]);
  await fase(s, 'desafios');
  const [a, b, c] = players;
  await s.api('POST', `/api/clases/${s.code}/votos`, { key: a.key, body: { player: a.id, to: b.id } });
  await s.api('POST', `/api/clases/${s.code}/votos`, { key: c.key, body: { player: c.id, to: b.id } });
  await s.api('POST', `/api/clases/${s.code}/desafios`, { key: a.key, body: { from: a.id, to: b.id } });
  s.clock.skew += 9000;
  await s.api('POST', `/api/clases/${s.code}/desafios`, { key: c.key, body: { from: c.id, to: a.id } });
  const res = await fase(s, 'torneo');
  assert.equal(res.status, 200);
  const view = (await s.api('GET', `/api/clases/${s.code}/torneo`)).json;
  const end = Math.max(...view.matches.filter((m) => m.live).map((m) => m.endsAt));
  at(s, end + 50);
  const pub = (await s.api('GET', `/api/clases/${s.code}`)).json;
  assert.equal(pub.phase, 'premios');
  await s.app.store.flush();
  const before = (await s.api('GET', `/api/clases/${s.code}`)).json;
  const file = path.join(s.dataDir, 'clases', s.code + '.json');
  const code = s.code, dataDir = s.dataDir;
  await s.close();
  // rewrite the file the way the previous version wrote it: no home codes, no progress, no libre flag
  const cls = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const p of Object.values(cls.players)) {
    delete p.homeCode;
    delete p.progress;
  }
  delete cls.libre;
  delete cls.phaseAt;
  delete cls.cups;
  cls.phase = phase;
  const premiosAt = Date.now() - premiosAgoMs;
  cls.feed.push({ at: premiosAt, text: '¡Hora de los premios!' });
  cls.touchedAt = Date.now();
  fs.writeFileSync(file, JSON.stringify(cls));
  return { before, cls, code, dataDir, players };
}

test('migration: a class file in "premios" from long ago loads as free play with nothing lost', async (t) => {
  const old = await oldClassFile(t);
  const s = await start({ dataDir: old.dataDir });
  t.after(s.close);
  assert.equal(s.code, old.code);
  const pub = (await s.api('GET', `/api/clases/${s.code}`)).json;
  assert.equal(pub.phase, 'libre');
  assert.equal(pub.libre, true);
  assert.equal(pub.players.length, old.before.players.length);
  assert.equal(pub.classExamples, old.before.classExamples);
  assert.deepEqual(pub.players.map((p) => [p.id, p.rating, p.wins, p.losses, p.draws, p.votes, p.nEx]), old.before.players.map((p) => [p.id, p.rating, p.wins, p.losses, p.draws, p.votes, p.nEx]));
  assert.deepEqual(pub.duels, old.before.duels);
  assert.deepEqual(pub.awards, old.before.awards, 'the awards stay visible');
  assert.ok(pub.awards.campeon);
  assert.equal(pub.torneo.id, old.before.torneo.id);
  // examples, votes and duels recordings are intact in the stored class
  const cls = s.app.store.get(s.code);
  for (const p of old.players) {
    const was = old.cls.players[p.id], now = cls.players[p.id];
    assert.deepEqual(now.examples, was.examples);
    assert.equal(now.voteTo, was.voteTo);
    assert.equal(now.key, was.key);
    assert.match(now.homeCode, HOME_RE);
  }
  assert.equal(cls.duels.length, old.cls.duels.length);
  for (const d of pub.duels.slice(0, 2)) assert.equal((await s.api('GET', `/api/clases/${s.code}/duelos/${d.id}`)).status, 200);
  // the old keys still work and the home codes restore each player
  const p0 = old.players[0];
  const code = (await s.api('GET', J(s, `/${p0.id}/privado`), { key: p0.key })).json.homeCode;
  const r = (await s.api('POST', '/api/codigo', { body: { code } })).json;
  assert.equal(r.id, p0.id);
  // challenges and votes are open in free play
  const [a, b] = old.players;
  s.clock.skew += 20000;
  assert.equal((await s.api('POST', `/api/clases/${s.code}/desafios`, { key: a.key, body: { from: a.id, to: b.id } })).status, 200);
  assert.equal((await s.api('POST', `/api/clases/${s.code}/votos`, { key: a.key, body: { player: a.id, to: b.id } })).status, 200);
  // the home codes were written to disk: a second start keeps them
  await s.app.store.flush();
  const codes = Object.values(cls.players).map((p) => p.homeCode);
  await s.close();
  const s2 = await start({ dataDir: old.dataDir });
  t.after(s2.close);
  assert.deepEqual(Object.values(s2.app.store.get(s2.code).players).map((p) => p.homeCode), codes);
});

test('migration: awards that went up a minute ago stay "premios" (the 10 minutes are for the screen), then go free', async (t) => {
  const old = await oldClassFile(t, { premiosAgoMs: 60e3 });
  const s = await start({ dataDir: old.dataDir });
  t.after(s.close);
  assert.equal((await s.api('GET', `/api/clases/${s.code}`)).json.phase, 'premios');
  // other phases are never touched
  const old2 = await oldClassFile(t, { phase: 'desafios' });
  const s2 = await start({ dataDir: old2.dataDir });
  t.after(s2.close);
  assert.equal((await s2.api('GET', `/api/clases/${s2.code}`)).json.phase, 'desafios');
});

test('free mode: no timetable, a hand-made Copa returns to free play, and the timetable can come back', async (t) => {
  const s = await start({ autoSchedule: true });
  t.after(s.close);
  const { players } = await classWith(s, [TORNADO, TITA], 'desafios');
  const [a, b] = players;
  assert.equal((await fase(s, 'libre')).json.phase, 'libre');
  assert.equal((await s.api('GET', `/api/clases/${s.code}/horario`, { teacherKey: s.teacherKey })).json.libre, true);
  // the clock passing every step of the timetable changes nothing
  at(s, Date.now() + 3 * 24 * 3600e3);
  s.app.tickSchedule();
  assert.equal((await s.api('GET', `/api/clases/${s.code}`)).json.phase, 'libre');
  const ch = await s.api('POST', `/api/clases/${s.code}/desafios`, { key: a.key, body: { from: a.id, to: b.id } });
  assert.equal(ch.status, 200);
  assert.equal((await s.api('POST', `/api/clases/${s.code}/votos`, { key: a.key, body: { player: a.id, to: b.id } })).status, 200);
  // a Copa by hand
  assert.equal((await fase(s, 'torneo')).status, 200);
  const v = (await s.api('GET', `/api/clases/${s.code}/torneo`)).json;
  at(s, Math.max(...v.matches.filter((m) => m.live).map((m) => m.endsAt)) + 50);
  let pub = (await s.api('GET', `/api/clases/${s.code}`)).json;
  assert.equal(pub.phase, 'premios');
  assert.ok(pub.awards.campeon);
  at(s, s.clock.skew + Date.now() + 11 * 60e3);
  s.app.tickSchedule();
  pub = (await s.api('GET', `/api/clases/${s.code}`)).json;
  assert.equal(pub.phase, 'libre', 'back to free play when the awards screen is over');
  assert.ok(pub.awards && pub.awards.campeon, 'the awards are still in the class view');
  // a second Copa is allowed in free play; the first one goes on the shelf
  const firstId = pub.torneo.id;
  assert.equal((await fase(s, 'torneo')).status, 200);
  const cls = s.app.store.get(s.code);
  assert.notEqual(cls.torneo.id, firstId);
  assert.equal(cls.cups.length, 1);
  assert.equal(cls.cups[0].torneo.id, firstId);
  for (const m of cls.cups[0].torneo.matches) for (const r of m.refs || []) assert.ok(cls.snaps[r], 'the old Copa keeps its brains');
  const v2 = (await s.api('GET', `/api/clases/${s.code}/torneo`)).json;
  at(s, Math.max(...v2.matches.filter((m) => m.live).map((m) => m.endsAt)) + 50);
  assert.equal((await s.api('GET', `/api/clases/${s.code}`)).json.phase, 'premios');
  // back to the timetable for a new class: free flag off, nothing deleted
  assert.equal((await fase(s, 'llegada')).json.phase, 'llegada');
  pub = (await s.api('GET', `/api/clases/${s.code}`)).json;
  assert.equal(pub.libre, false);
  assert.equal(pub.players.length, 2);
  assert.equal(pub.torneo, null);
  assert.equal(cls.cups.length, 2);
  assert.ok(pub.duels.length >= 1);
});

test('free mode: the Copa cannot be replayed outside free play', async (t) => {
  const s = await start();
  t.after(s.close);
  await classWith(s, [TORNADO, TITA], 'desafios');
  assert.equal((await fase(s, 'torneo')).status, 200);
  const v = (await s.api('GET', `/api/clases/${s.code}/torneo`)).json;
  at(s, Math.max(...v.matches.filter((m) => m.live).map((m) => m.endsAt)) + 50);
  assert.equal((await s.api('GET', `/api/clases/${s.code}`)).json.phase, 'premios');
  const again = await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey });
  assert.equal(again.status, 409);
});
