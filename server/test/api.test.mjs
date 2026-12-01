import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start, classWith, openSse, robotOf, Core, TORNADO, RULO, TITA, OLE } from './helpers.mjs';
import { WORDS, pickCode } from '../words.mjs';

test('class codes: friendly words, then safe random fallback', () => {
  assert.ok(WORDS.length >= 60);
  assert.equal(new Set(WORDS).size, WORDS.length);
  assert.ok(WORDS.every((w) => /^[A-Z]{4}$/.test(w)));
  const code = pickCode(new Set(WORDS));
  assert.match(code, /^[BCDFGJKLMNPRSTVZ][AEIOU][BCDFGJKLMNPRSTVZ][AEIOU]$/);
  assert.ok(!WORDS.includes(code));
});

test('one class is created at startup; public state hides keys; unknown class is 404', async (t) => {
  const s = await start();
  t.after(s.close);
  const c = await s.api('GET', '/api/clase');
  assert.equal(c.status, 200);
  assert.match(c.json.code, /^[A-Z]{4}$/);
  assert.equal(c.json.code, s.code);
  assert.deepEqual(Object.keys(c.json), ['code']);
  const r = { json: { code: c.json.code } };
  const j = await s.api('POST', `/api/clases/${r.json.code}/jugadores`, { body: { robot: robotOf(TORNADO) } });
  const pub = await s.api('GET', `/api/clases/${r.json.code.toLowerCase()}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.code, r.json.code);
  assert.equal(pub.json.players.length, 1);
  assert.equal(pub.json.phase, 'llegada');
  assert.equal(pub.json.classExamples, 0);
  assert.ok(!pub.text.includes(s.teacherKey));
  assert.ok(!pub.text.includes(j.json.key));
  assert.deepEqual(Object.keys(pub.json.players[0]).sort(), ['draws', 'id', 'losses', 'nEx', 'online', 'rating', 'robot', 'style', 'updatedAt', 'votes', 'wins']);
  assert.equal((await s.api('GET', '/api/clases/ZZZZ')).status, 404);
  assert.equal((await s.api('GET', '/api/hora')).json.now > 0, true);
  assert.equal((await s.api('GET', '/healthz')).text, 'ok');
});

test('join: validation, unique names, class capacity', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code } = s;
  const join = (robot) => s.api('POST', `/api/clases/${code}/jugadores`, { body: { robot } });
  const a = await join(robotOf(TORNADO));
  const b = await join(robotOf(TORNADO));
  const c = await join(robotOf(TORNADO));
  assert.equal(a.status, 201);
  assert.equal(a.json.robot.name, 'Tornado');
  assert.equal(b.json.robot.name, 'Tornado 2');
  assert.equal(c.json.robot.name, 'Tornado 3');
  assert.match(a.json.key, /^[0-9a-f]{32}$/);
  const longName = await join(robotOf(TORNADO, 'abcdefghijklmnop'));
  const longName2 = await join(robotOf(TORNADO, 'abcdefghijklmnop'));
  assert.equal(longName2.json.robot.name.length <= 16, true);
  assert.notEqual(longName.json.robot.name, longName2.json.robot.name);
  for (const bad of [
    { ...robotOf(TORNADO), name: '   ' },
    { ...robotOf(TORNADO), name: 'x'.repeat(17) },
    { ...robotOf(TORNADO), name: 'a\u0007b' },
    { ...robotOf(TORNADO), traccion: 'cohete' },
    { ...robotOf(TORNADO), body: 'red' },
    { ...robotOf(TORNADO), face: 'enojado' },
    { ...robotOf(TORNADO), sensores: ['ultra', 'ultra'] },
    { ...robotOf(TORNADO), traccion: 'orugas', herramienta: 'paragolpes', bateria: 'grande' },
  ]) {
    const r = await join(bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(typeof r.json.error, 'string');
  }
  assert.equal((await s.api('POST', `/api/clases/${code}/jugadores`, { body: {} })).status, 400);
  for (let i = 0; i < 40 - 5; i++) assert.equal((await join(robotOf(RULO, 'R' + i))).status, 201);
  const full = await join(robotOf(RULO, 'Sobra'));
  assert.equal(full.status, 409);
});

test('PUT brain: auth, validation and name uniqueness', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, players } = await classWith(s, [TORNADO, TITA]);
  const [a, b] = players;
  const url = `/api/clases/${code}/jugadores/${a.id}`;
  const body = { robot: a.robot, examples: TORNADO.examples };
  assert.equal((await s.api('PUT', url, { body })).status, 403);
  assert.equal((await s.api('PUT', url, { key: b.key, body })).status, 403);
  assert.equal((await s.api('PUT', `/api/clases/${code}/jugadores/nadie`, { key: a.key, body })).status, 404);
  const ok = await s.api('PUT', url, { key: a.key, body });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.nEx, TORNADO.examples.length);

  const many = Array.from({ length: 41 }, (_, i) => ({ id: i, f: [0, 0, 0, 0, 0, 0.5, 0.5, 0.5], a: 'empujar' }));
  assert.equal((await s.api('PUT', url, { key: a.key, body: { robot: a.robot, examples: many } })).status, 400);
  assert.equal((await s.api('PUT', url, { key: a.key, body: { robot: a.robot, examples: many.slice(0, 40) } })).status, 200);
  const heavy = { ...a.robot, traccion: 'orugas', herramienta: 'paragolpes', bateria: 'grande' };
  const w = await s.api('PUT', url, { key: a.key, body: { robot: heavy, examples: [] } });
  assert.equal(w.status, 400);
  assert.match(w.json.error, /pesa/);
  const badEx = [
    [{ id: 1.5, f: many[0].f, a: 'empujar' }],
    [{ id: 1, f: [0, 0, 0], a: 'empujar' }],
    [{ id: 1, f: [0, 0, 0, 0, 0, 0.5, 0.5, 2], a: 'empujar' }],
    [{ id: 1, f: many[0].f, a: 'volar' }],
    [{ id: 1, f: many[0].f, a: 'empujar', g: { me: { x: 0, y: 0 }, rv: {} } }],
    'nope',
  ];
  for (const examples of badEx) assert.equal((await s.api('PUT', url, { key: a.key, body: { robot: a.robot, examples } })).status, 400);
  const withG = [{ id: 1, f: many[0].f, a: 'empujar', g: { me: { x: 1, y: 2, h: 0 }, rv: { x: 5, y: 6, h: 1, vx: 0, vy: 0 } }, extra: 'dropped' }];
  assert.equal((await s.api('PUT', url, { key: a.key, body: { robot: a.robot, examples: withG } })).status, 200);
  const brain = await s.api('GET', `${url}/cerebro`);
  assert.equal(brain.json.examples[0].g.rv.x, 5);
  assert.equal(brain.json.examples[0].extra, undefined);
  assert.ok(!brain.text.includes(a.key));

  // renaming to a taken name keeps names unique
  const clash = await s.api('PUT', url, { key: a.key, body: { robot: { ...a.robot, name: b.robot.name }, examples: [] } });
  assert.equal(clash.json.robot.name, b.robot.name + ' 2');
  const same = await s.api('PUT', url, { key: a.key, body: { robot: clash.json.robot, examples: [] } });
  assert.equal(same.json.robot.name, b.robot.name + ' 2');
});

test('challenge: same result as a local duel, ratings, notification, rate limit', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, players } = await classWith(s, [TORNADO, OLE, TITA], 'desafios');
  const [a, b, c] = players;
  const local = Core.recordDuel(Core.brainEntry(a.robot, TORNADO.examples), Core.brainEntry(b.robot, OLE.examples));
  const r = await s.api('POST', `/api/clases/${code}/desafios`, { key: a.key, body: { from: a.id, to: b.id } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.recording, local);
  assert.ok(JSON.stringify(r.json.recording).length < 150 * 1024 * 1.5);
  const expectedWinner = local.winner === 0 ? a.id : local.winner === 1 ? b.id : null;
  assert.equal(r.json.summary.winner, expectedWinner);
  assert.deepEqual(r.json.summary.wins, local.wins);
  assert.deepEqual(Object.keys(r.json.summary).sort(), ['a', 'at', 'b', 'cause', 'funny', 'id', 'names', 'winner', 'wins']);

  const pub = (await s.api('GET', `/api/clases/${code}`)).json;
  const pa = pub.players.find((p) => p.id === a.id), pb = pub.players.find((p) => p.id === b.id);
  assert.equal(pa.rating + pb.rating, 2000);
  assert.equal(local.winner === 0 ? pa.rating : pb.rating, 1016);
  assert.equal(pa.wins + pb.wins, 1);
  assert.equal(pub.duels.length, 1);
  assert.equal(pub.duels[0].id, r.json.summary.id);
  assert.match(pub.feed[0].text, /le ganó a|empataron/);

  const priv = await s.api('GET', `/api/clases/${code}/jugadores/${b.id}/privado`, { key: b.key });
  assert.equal(priv.json.points, 100);
  assert.equal(priv.json.notifications.length, 1);
  assert.equal(priv.json.notifications[0].duelId, r.json.summary.id);
  assert.match(priv.json.notifications[0].text, new RegExp(`^${a.robot.name} desafió a tu robot: (¡ganaste!|perdiste)$`));
  assert.equal((await s.api('GET', `/api/clases/${code}/jugadores/${b.id}/privado`, { key: a.key })).status, 403);
  assert.equal((await s.api('GET', `/api/clases/${code}/jugadores/${a.id}/privado`, { key: a.key })).json.notifications.length, 0);

  // rate limit: one per 8 s per challenger
  const again = await s.api('POST', `/api/clases/${code}/desafios`, { key: a.key, body: { from: a.id, to: c.id } });
  assert.equal(again.status, 429);
  assert.equal(typeof again.json.error, 'string');
  // another challenger is not blocked; skipping time unblocks the first
  assert.equal((await s.api('POST', `/api/clases/${code}/desafios`, { key: c.key, body: { from: c.id, to: a.id } })).status, 200);
  s.clock.skew += 8100;
  assert.equal((await s.api('POST', `/api/clases/${code}/desafios`, { key: a.key, body: { from: a.id, to: c.id } })).status, 200);

  // validation
  s.clock.skew += 8100;
  const d = (body, key = a.key) => s.api('POST', `/api/clases/${code}/desafios`, { key, body });
  assert.equal((await d({ from: a.id, to: b.id }, b.key)).status, 403);
  assert.equal((await d({ from: a.id, to: a.id })).status, 400);
  assert.equal((await d({ from: a.id, to: 'nadie' })).status, 404);
  const empty = (await s.api('POST', `/api/clases/${code}/jugadores`, { body: { robot: robotOf(RULO, 'Vacio') } })).json;
  assert.equal((await d({ from: a.id, to: empty.id })).status, 400);
  assert.equal((await d({ from: empty.id, to: a.id }, empty.key)).status, 400);
});

test('duel fetch returns the identical recording, also after a restart', async (t) => {
  const s = await start();
  const { code, players } = await classWith(s, [RULO, TITA], 'desafios');
  const [a, b] = players;
  const r = await s.api('POST', `/api/clases/${code}/desafios`, { key: a.key, body: { from: a.id, to: b.id } });
  const id = r.json.summary.id;
  const g1 = await s.api('GET', `/api/clases/${code}/duelos/${id}`);
  assert.deepEqual(g1.json.recording, r.json.recording);
  assert.deepEqual(g1.json.summary, r.json.summary);
  assert.equal((await s.api('GET', `/api/clases/${code}/duelos/nope`)).status, 404);
  // changing a brain afterwards must not change the stored duel
  await s.api('PUT', `/api/clases/${code}/jugadores/${a.id}`, { key: a.key, body: { robot: a.robot, examples: [TORNADO.examples[0]] } });
  assert.deepEqual((await s.api('GET', `/api/clases/${code}/duelos/${id}`)).json.recording, r.json.recording);
  const dataDir = s.dataDir;
  await s.close();

  const s2 = await start({ dataDir });
  t.after(s2.close);
  const g2 = await s2.api('GET', `/api/clases/${code}/duelos/${id}`);
  assert.deepEqual(g2.json.recording, r.json.recording);
  const pub = await s2.api('GET', `/api/clases/${code}`);
  assert.equal(pub.json.players.length, 2);
  assert.equal(pub.json.duels.length, 1);
  const priv = await s2.api('GET', `/api/clases/${code}/jugadores/${b.id}/privado`, { key: b.key });
  assert.equal(priv.json.notifications.length, 1);
  // the restarted server keeps the same single class
  assert.equal((await s2.api('GET', '/api/clase')).json.code, code);
});

test('votes: one per player, changeable, never for yourself', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, players } = await classWith(s, [TORNADO, RULO, TITA]);
  const [a, b, c] = players;
  const vote = (p, to, key = p.key) => s.api('POST', `/api/clases/${code}/votos`, { key, body: { player: p.id, to } });
  assert.equal((await vote(a, a.id)).status, 400);
  assert.equal((await vote(a, 'nadie')).status, 404);
  assert.equal((await vote(a, b.id, c.key)).status, 403);
  assert.deepEqual((await vote(a, b.id)).json.votes, { [b.id]: 1 });
  assert.deepEqual((await vote(c, b.id)).json.votes, { [b.id]: 2 });
  assert.deepEqual((await vote(a, c.id)).json.votes, { [b.id]: 1, [c.id]: 1 });
  const pub = (await s.api('GET', `/api/clases/${code}`)).json;
  assert.equal(pub.players.find((p) => p.id === b.id).votes, 1);
  assert.equal(pub.players.find((p) => p.id === c.id).votes, 1);
});

test('teacher endpoints need the teacher key; rename and remove', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, teacherKey, players } = await classWith(s, [TORNADO, TITA]);
  const [a, b] = players;
  assert.equal(teacherKey, 'clave-docente-de-prueba');
  assert.equal((await s.api('GET', `/api/clases/${code}/docente`)).status, 403);
  assert.equal((await s.api('GET', `/api/clases/${code}/docente`, { teacherKey: 'x'.repeat(32) })).status, 403);
  assert.equal((await s.api('GET', `/api/clases/${code}/docente`, { key: a.key })).status, 403);
  assert.deepEqual((await s.api('GET', `/api/clases/${code}/docente`, { teacherKey })).json, { ok: true });
  const url = `/api/clases/${code}/jugadores/${a.id}`;
  assert.equal((await s.api('PATCH', url, { body: { name: 'Nuevo' } })).status, 403);
  assert.equal((await s.api('PATCH', url, { key: a.key, body: { name: 'Nuevo' } })).status, 403);
  assert.equal((await s.api('PATCH', url, { teacherKey, body: { name: '' } })).status, 400);
  const rn = await s.api('PATCH', url, { teacherKey, body: { name: b.robot.name } });
  assert.equal(rn.json.robot.name, b.robot.name + ' 2');
  assert.equal((await s.api('PATCH', url, { teacherKey, body: { name: 'Chispita' } })).json.robot.name, 'Chispita');
  await s.api('POST', `/api/clases/${code}/votos`, { key: b.key, body: { player: b.id, to: a.id } });
  assert.equal((await s.api('DELETE', url)).status, 403);
  assert.equal((await s.api('DELETE', url, { teacherKey })).status, 200);
  assert.equal((await s.api('DELETE', url, { teacherKey })).status, 404);
  const pub = (await s.api('GET', `/api/clases/${code}`)).json;
  assert.deepEqual(pub.players.map((p) => p.id), [b.id]);
  assert.equal((await s.api('GET', `/api/clases/${code}/jugadores/${a.id}/cerebro`)).status, 404);
});

test('SSE: events, online flag, porras and their rate limit', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, players } = await classWith(s, [TORNADO, TITA], 'desafios');
  const [a, b] = players;
  const watcher = openSse(`${s.base}/api/clases/${code}/eventos`);
  const res = await watcher.ready;
  assert.match(res.headers['content-type'], /text\/event-stream/);
  const me = openSse(`${s.base}/api/clases/${code}/eventos?player=${a.id}`);
  await me.ready;
  const online = await watcher.waitFor((e) => e.event === 'jugador' && e.data.player.id === a.id && e.data.player.online === true);
  assert.equal(online.data.kind, 'updated');
  assert.equal((await s.api('GET', `/api/clases/${code}`)).json.players.find((p) => p.id === a.id).online, true);

  const porra = (p, kind) => s.api('POST', `/api/clases/${code}/porras`, { key: p.key, body: { player: p.id, kind } });
  assert.equal((await porra(a, 'bu')).status, 400);
  assert.equal((await porra(a, 'ole')).status, 200);
  const ev = await watcher.waitFor((e) => e.event === 'porra');
  assert.equal(ev.data.kind, 'ole');
  assert.equal(ev.data.robot, a.robot.name);
  assert.equal((await porra(a, 'vamos')).status, 429);
  assert.equal((await porra(b, 'vamos')).status, 200);
  s.clock.skew += 1600;
  assert.equal((await porra(a, 'uh')).status, 200);
  assert.equal((await s.api('POST', `/api/clases/${code}/porras`, { body: { player: a.id, kind: 'uh' } })).status, 403);

  await s.api('POST', `/api/clases/${code}/votos`, { key: b.key, body: { player: b.id, to: a.id } });
  await watcher.waitFor((e) => e.event === 'voto');
  s.clock.skew += 9000;
  await s.api('POST', `/api/clases/${code}/desafios`, { key: b.key, body: { from: b.id, to: a.id } });
  await watcher.waitFor((e) => e.event === 'duelo');
  await watcher.waitFor((e) => e.event === 'feed' && /le ganó a|empataron/.test(e.data.text));

  me.close();
  await watcher.waitFor((e) => e.event === 'jugador' && e.data.player.id === a.id && e.data.player.online === false);
  watcher.close();
});

test('request bodies over 64 KB get 413; bad JSON gets 400', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code } = s;
  const big = await s.api('POST', `/api/clases/${code}/jugadores`, { body: JSON.stringify({ robot: robotOf(TORNADO), pad: 'x'.repeat(70 * 1024) }), raw: true });
  assert.equal(big.status, 413);
  assert.equal(typeof big.json.error, 'string');
  const ok = await s.api('POST', `/api/clases/${code}/jugadores`, { body: JSON.stringify({ robot: robotOf(TORNADO), pad: 'x'.repeat(60 * 1024) }), raw: true });
  assert.equal(ok.status, 201);
  const bad = await s.api('POST', `/api/clases/${code}/jugadores`, { body: '{nope', raw: true });
  assert.equal(bad.status, 400);
  assert.equal((await s.api('GET', '/api/nada')).status, 404);
  assert.equal((await s.api('DELETE', '/api/clases')).status, 405);
});

test('demo mode: a registration that carries the demo flag is refused and the class stays empty', async (t) => {
  const s = await start();
  t.after(s.close);
  const robot = robotOf(TORNADO, 'Muestra');
  for (const body of [{ robot, demo: true }, { robot, muestra: true }, { robot: { ...robot, demo: true } }]) {
    const r = await s.api('POST', `/api/clases/${s.code}/jugadores`, { body });
    assert.equal(r.status, 403, JSON.stringify(body).slice(0, 40));
  }
  assert.equal((await s.api('GET', `/api/clases/${s.code}`)).json.players.length, 0);
  const ok = await s.api('POST', `/api/clases/${s.code}/jugadores`, { body: { robot } });
  assert.equal(ok.status, 201);
  const put = await s.api('PUT', `/api/clases/${s.code}/jugadores/${ok.json.id}`, { key: ok.json.key, body: { robot: ok.json.robot, examples: TORNADO.examples, demo: true } });
  assert.equal(put.status, 403);
});
