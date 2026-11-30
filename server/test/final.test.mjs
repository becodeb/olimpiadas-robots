import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start, classWith, openSse, robotOf, Core, TORNADO, RULO, TITA, OLE } from './helpers.mjs';
import { settleBets } from '../game.mjs';

test('settleBets: pot share capped at 3x, losers lose, draw refunds', () => {
  const mk = () => ({ a: { points: 100 }, b: { points: 100 }, c: { points: 100 }, d: { points: 100 } });
  const bets = { a: { pick: 'a', amount: 50 }, b: { pick: 'b', amount: 25 }, c: { pick: 'a', amount: 10 } };
  let players = mk();
  let res = settleBets({ bets, winnerSide: 'a' }, players);
  // pot 85, winning side 60 => 50*85/60-50 = 20.83 -> 21 ; 10*85/60-10 = 4.17 -> 4 ; loser -25
  assert.deepEqual(res, { a: 21, b: -25, c: 4 });
  assert.equal(players.a.points, 121);
  assert.equal(players.b.points, 75);
  // nobody bet against: profit is zero
  players = mk();
  assert.deepEqual(settleBets({ bets: { a: { pick: 'a', amount: 10 }, b: { pick: 'a', amount: 25 } }, winnerSide: 'a' }, players), { a: 0, b: 0 });
  // lone winner against a huge pot hits the 3x cap
  players = mk();
  res = settleBets({ bets: { a: { pick: 'a', amount: 10 }, b: { pick: 'b', amount: 50 }, c: { pick: 'b', amount: 50 }, d: { pick: 'b', amount: 50 } }, winnerSide: 'a' }, players);
  assert.equal(res.a, 30);
  assert.equal(res.b, -50);
  // draw
  players = mk();
  assert.deepEqual(settleBets({ bets, winnerSide: null }, players), { a: 0, b: 0, c: 0 });
  assert.equal(players.a.points, 100);
  // a removed player is skipped
  assert.deepEqual(settleBets({ bets: { zz: { pick: 'a', amount: 10 } }, winnerSide: 'a' }, players), {});
});

test('final lifecycle: bets, playing, finished, settled', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, teacherKey, players } = await classWith(s, [TORNADO, OLE, RULO, TITA, RULO]);
  const [a, b, p1, p2, p3] = players;
  const local = Core.recordDuel(Core.brainEntry(a.robot, TORNADO.examples), Core.brainEntry(b.robot, OLE.examples));
  assert.notEqual(local.winner, -1, 'fixture duel must have a winner');
  const winSide = local.winner === 0 ? 'a' : 'b', loseSide = local.winner === 0 ? 'b' : 'a';
  const winnerId = local.winner === 0 ? a.id : b.id;

  const watcher = openSse(`${s.base}/api/clases/${code}/eventos`);
  await watcher.ready;
  const fin = (body, tk = teacherKey) => s.api('POST', `/api/clases/${code}/final`, { teacherKey: tk, body });
  assert.equal((await fin({ a: a.id, b: b.id }, null)).status, 403);
  assert.equal((await fin({ a: a.id, b: b.id }, 'f'.repeat(32))).status, 403);
  assert.equal((await fin({ a: a.id, b: a.id })).status, 400);
  assert.equal((await fin({ a: a.id, b: 'nadie' })).status, 404);

  const t0 = Date.now() + s.clock.skew;
  const created = await fin({ a: a.id, b: b.id });
  assert.equal(created.status, 201);
  const f = created.json.final;
  assert.equal(f.state, 'apuestas');
  assert.ok(f.startsAt >= t0 + 200 && f.startsAt < t0 + 1500);
  assert.equal(f.endsAt - f.startsAt, Math.round(Core.recordingDuration(local) * 1000));
  assert.equal(f.winner, undefined);
  assert.deepEqual(f.bets, { a: 0, b: 0, count: 0 });
  await watcher.waitFor((e) => e.event === 'final' && e.data.state === 'apuestas');

  // the recording stays hidden while bets are open
  const early = await s.api('GET', `/api/clases/${code}/final/grabacion`);
  assert.equal(early.json.recording, null);
  assert.equal(early.json.final.state, 'apuestas');
  assert.equal(typeof early.json.serverNow, 'number');

  const bet = (p, pick, amount, key = p.key) => s.api('POST', `/api/clases/${code}/apuestas`, { key, body: { player: p.id, pick, amount } });
  assert.equal((await bet(p1, winSide, 7)).status, 400);
  assert.equal((await bet(p1, 'c', 10)).status, 400);
  assert.equal((await bet(p1, winSide, 10, p2.key)).status, 403);
  assert.equal((await bet(p1, loseSide, 10)).status, 200);
  assert.equal((await bet(p1, winSide, 50)).status, 200); // changed her mind
  assert.equal((await bet(p2, loseSide, 25)).status, 200);
  assert.equal((await bet(p3, winSide, 10)).status, 200);
  const pubFinal = (await s.api('GET', `/api/clases/${code}`)).json.final;
  assert.deepEqual(pubFinal.bets, { a: winSide === 'a' ? 60 : 25, b: winSide === 'b' ? 60 : 25, count: 3 });
  const mine = (await s.api('GET', `/api/clases/${code}/jugadores/${p1.id}/privado`, { key: p1.key })).json;
  assert.equal(mine.myBet.pick, winSide);
  assert.equal(mine.myBet.amount, 50);
  assert.equal(mine.points, 100);

  // playing
  s.clock.skew += 400;
  assert.equal((await bet(p2, winSide, 10)).status, 409);
  const playing = await s.api('GET', `/api/clases/${code}/final/grabacion`);
  assert.equal(playing.json.final.state, 'jugando');
  assert.deepEqual(playing.json.recording, local);
  assert.equal(playing.json.final.winner, undefined);
  assert.equal((await fin({ a: a.id, b: b.id })).status, 409);
  await watcher.waitFor((e) => e.event === 'final' && e.data.state === 'jugando');

  // finished
  s.clock.skew += Math.round(Core.recordingDuration(local) * 1000) + 100;
  const done = (await s.api('GET', `/api/clases/${code}`)).json;
  assert.equal(done.final.state, 'terminada');
  assert.equal(done.final.winner, winnerId);
  assert.ok(done.feed.some((x) => x.text === `¡${winnerId === a.id ? a.robot.name : b.robot.name} es campeón de la clase!`));
  await watcher.waitFor((e) => e.event === 'final' && e.data.state === 'terminada' && e.data.winner === winnerId);
  const pts = async (p) => (await s.api('GET', `/api/clases/${code}/jugadores/${p.id}/privado`, { key: p.key })).json;
  assert.equal((await pts(p1)).points, 121);
  assert.equal((await pts(p2)).points, 75);
  assert.equal((await pts(p3)).points, 104);
  assert.match((await pts(p1)).notifications[0].text, /Ganaste 21 puntos/);
  assert.equal((await pts(p1)).myBet.delta, 21);
  // settlement happens once
  await s.api('GET', `/api/clases/${code}`);
  assert.equal((await pts(p1)).points, 121);
  assert.equal((await s.api('GET', `/api/clases/${code}/final/grabacion`)).json.final.state, 'terminada');

  // a new final can replace a finished one, and bets are limited by the points left
  const second = await fin({ a: b.id, b: a.id });
  assert.equal(second.status, 201);
  assert.equal(second.json.final.state, 'apuestas');
  assert.equal(second.json.final.bets.count, 0);
  const lowPlayer = (await pts(p2)).points;
  assert.equal(lowPlayer, 75);
  assert.equal((await bet(p2, 'a', 50)).status, 200);
  watcher.close();
});

test('final: draw refunds, and the state survives a restart', async (t) => {
  const s = await start();
  const { code, teacherKey, players } = await classWith(s, [TORNADO, OLE, RULO]);
  const [a, b, p1] = players;
  const created = await s.api('POST', `/api/clases/${code}/final`, { teacherKey, body: { a: a.id, b: b.id } });
  await s.api('POST', `/api/clases/${code}/apuestas`, { key: p1.key, body: { player: p1.id, pick: 'a', amount: 25 } });
  const dataDir = s.dataDir;
  await s.close();

  const s2 = await start({ dataDir });
  t.after(s2.close);
  s2.clock.skew += 1000;
  const g = await s2.api('GET', `/api/clases/${code}/final/grabacion`);
  assert.equal(g.json.final.id, created.json.final.id);
  assert.equal(g.json.final.state, 'jugando');
  assert.equal(g.json.final.bets.count, 1);
  const local = Core.recordDuel(Core.brainEntry(a.robot, TORNADO.examples), Core.brainEntry(b.robot, OLE.examples));
  assert.deepEqual(g.json.recording, local);

  // Force a draw by editing the stored final: settlement must refund every bet.
  const cls = s2.app.store.get(code);
  cls.final.winnerSide = null;
  cls.final.winner = null;
  s2.clock.skew += 10 * 60 * 1000;
  const done = await s2.api('GET', `/api/clases/${code}`);
  assert.equal(done.json.final.state, 'terminada');
  assert.equal(done.json.final.winner, null);
  assert.equal((await s2.api('GET', `/api/clases/${code}/jugadores/${p1.id}/privado`, { key: p1.key })).json.points, 100);
  assert.ok(done.json.feed.some((x) => /empatada/.test(x.text)));
});

test('final needs two trained robots and bets need a final', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, teacherKey, players } = await classWith(s, [TORNADO, OLE]);
  const [a, b] = players;
  const empty = (await s.api('POST', `/api/clases/${code}/jugadores`, { body: { robot: robotOf(RULO, 'Vacio') } })).json;
  const r = await s.api('POST', `/api/clases/${code}/final`, { teacherKey, body: { a: a.id, b: empty.id } });
  assert.equal(r.status, 400);
  assert.equal((await s.api('GET', `/api/clases/${code}/final/grabacion`)).status, 404);
  const bet = await s.api('POST', `/api/clases/${code}/apuestas`, { key: a.key, body: { player: a.id, pick: 'a', amount: 10 } });
  assert.equal(bet.status, 409);
  assert.equal((await s.api('GET', `/api/clases/${code}`)).json.final, null);
  void b;
});
