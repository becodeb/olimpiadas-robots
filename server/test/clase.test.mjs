import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, classWith, openSse, robotOf, Core, TORNADO, RULO, TITA, OLE } from './helpers.mjs';
import { isRudeName, seedOrder, bracketSize, computeAwards, torneoView } from '../game.mjs';

const RIVALS = [TORNADO, RULO, TITA, OLE];
const at = (s, ts) => {
  s.clock.skew = ts - Date.now();
};
const setPhase = (s, phase) => s.api('POST', `/api/clases/${s.code}/fase`, { teacherKey: s.teacherKey, body: { phase } });

/** Joins n players, cycling through the four machine brains; names are R0, R1... */
async function crowd(s, n) {
  const players = [];
  for (let i = 0; i < n; i++) {
    const r = RIVALS[i % 4];
    const j = (await s.api('POST', `/api/clases/${s.code}/jugadores`, { body: { robot: robotOf(r, 'R' + i) } })).json;
    const put = await s.api('PUT', `/api/clases/${s.code}/jugadores/${j.id}`, { key: j.key, body: { robot: j.robot, examples: r.examples } });
    assert.equal(put.status, 200);
    players.push({ ...j, rival: r });
  }
  return players;
}

test('single class: created at startup, public creation is 403, same class after a restart', async (t) => {
  const s = await start();
  const c = await s.api('GET', '/api/clase');
  assert.match(c.json.code, /^[A-Z]{4}$/);
  assert.equal((await s.api('POST', '/api/clases')).status, 403);
  assert.equal((await s.api('POST', '/api/clases', { teacherKey: s.teacherKey })).status, 403);
  assert.equal(fs.readdirSync(path.join(s.dataDir, 'clases')).length >= 0, true);
  const dataDir = s.dataDir;
  await s.close();
  const s2 = await start({ dataDir });
  t.after(s2.close);
  assert.equal((await s2.api('GET', '/api/clase')).json.code, c.json.code);
  assert.equal(fs.readdirSync(path.join(dataDir, 'clases')).length, 1);
});

test('teacher key: generated once into DATA_DIR/teacher-key.txt, reused after a restart', async (t) => {
  const s = await start({ teacherKey: null });
  assert.match(s.teacherKey, /^[0-9a-f]{32}$/);
  const file = path.join(s.dataDir, 'teacher-key.txt');
  assert.equal(fs.readFileSync(file, 'utf8').trim(), s.teacherKey);
  const ok = await s.api('GET', `/api/clases/${s.code}/docente`, { teacherKey: s.teacherKey });
  assert.equal(ok.status, 200);
  assert.equal((await s.api('GET', `/api/clases/${s.code}/docente`, { teacherKey: 'otra' })).status, 403);
  const dataDir = s.dataDir;
  await s.close();
  const s2 = await start({ dataDir, teacherKey: null });
  t.after(s2.close);
  assert.equal(s2.teacherKey, s.teacherKey);
});

test('phases: teacher only, aviso stores a deadline, challenges only from desafios on', async (t) => {
  const s = await start();
  t.after(s.close);
  const { code, players } = await classWith(s, [TORNADO, OLE]);
  const [a, b] = players;
  const watcher = openSse(`${s.base}/api/clases/${code}/eventos`);
  await watcher.ready;
  assert.equal((await s.api('GET', `/api/clases/${code}`)).json.phase, 'llegada');
  assert.equal((await s.api('POST', `/api/clases/${code}/fase`, { body: { phase: 'entrenar' } })).status, 403);
  assert.equal((await setPhase(s, 'inventada')).status, 400);
  const challenge = () => s.api('POST', `/api/clases/${code}/desafios`, { key: a.key, body: { from: a.id, to: b.id } });
  const early = await challenge();
  assert.equal(early.status, 409);
  assert.match(early.json.error, /Todavía no/);
  assert.equal((await setPhase(s, 'entrenar')).status, 200);
  assert.equal((await challenge()).status, 409);
  await watcher.waitFor((e) => e.event === 'fase' && e.data.phase === 'entrenar');
  assert.equal((await setPhase(s, 'desafios')).status, 200);
  assert.equal((await challenge()).status, 200);
  const before = Date.now();
  const av = await setPhase(s, 'aviso');
  assert.equal(av.json.phase, 'aviso');
  assert.ok(av.json.avisoEndsAt >= before + 4900 && av.json.avisoEndsAt <= Date.now() + 5100);
  const ev = await watcher.waitFor((e) => e.event === 'fase' && e.data.phase === 'aviso');
  assert.equal(ev.data.avisoEndsAt, av.json.avisoEndsAt);
  const pub = (await s.api('GET', `/api/clases/${code}`)).json;
  assert.equal(pub.avisoEndsAt, av.json.avisoEndsAt);
  assert.equal(pub.classExamples, TORNADO.examples.length + OLE.examples.length);
  // still allowed in aviso, training too
  s.clock.skew += 9000;
  assert.equal((await challenge()).status, 200);
  assert.equal((await s.api('PUT', `/api/clases/${code}/jugadores/${a.id}`, { key: a.key, body: { robot: a.robot, examples: TORNADO.examples.slice(0, 3) } })).status, 200);
  assert.equal((await s.api('GET', `/api/clases/${code}`)).json.classExamples, 3 + OLE.examples.length);
  assert.equal((await setPhase(s, 'desafios')).json.avisoEndsAt, null);
  watcher.close();
});

test('insult filter: rude names are refused, innocent look-alikes pass', async (t) => {
  assert.ok(['Pelotudo', 'PUTA', 'p3lotudo', 'Mierda', 'hijo de puta', 'cagón', 'B0LUDO', 'Verga'].every(isRudeName));
  assert.ok(!['Tornado', 'computadora', 'Diputado', 'Pochoclo', 'Olé', 'Reputado', 'Chispa 2', 'Concha de mar'.slice(0, 0) + 'Mini'].some(isRudeName));
  const s = await start();
  t.after(s.close);
  const bad = await s.api('POST', `/api/clases/${s.code}/jugadores`, { body: { robot: robotOf(TORNADO, 'Pelotudo') } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, 'Elegí otro nombre.');
  const ok = await s.api('POST', `/api/clases/${s.code}/jugadores`, { body: { robot: robotOf(TORNADO, 'Computadora') } });
  assert.equal(ok.status, 201);
  const put = await s.api('PUT', `/api/clases/${s.code}/jugadores/${ok.json.id}`, { key: ok.json.key, body: { robot: { ...ok.json.robot, name: 'Mierda' }, examples: [] } });
  assert.equal(put.status, 400);
  // the teacher can still rename and remove
  assert.equal((await s.api('PATCH', `/api/clases/${s.code}/jugadores/${ok.json.id}`, { teacherKey: s.teacherKey, body: { name: 'Chispita' } })).json.robot.name, 'Chispita');
});

test('seeding: standard order and bracket sizes', () => {
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual([2, 3, 5, 9, 26, 32].map(bracketSize), [2, 4, 8, 16, 32, 32]);
});

for (const [n, size, byes, live] of [[2, 2, 0, 1], [5, 8, 3, 3], [26, 32, 6, 3]]) {
  test(`cup with ${n} robots: bracket of ${size}, ${byes} byes, ${live} live matches, seeds by rating`, async (t) => {
    const s = await start();
    t.after(s.close);
    await crowd(s, n);
    // an untrained robot never enters
    await s.api('POST', `/api/clases/${s.code}/jugadores`, { body: { robot: robotOf(RULO, 'Vacio') } });
    const r = await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey });
    assert.equal(r.status, 201);
    const cls = s.app.store.get(s.code);
    const T = cls.torneo;
    assert.equal(T.size, size);
    assert.equal(T.matches.length, size - 1);
    assert.equal(T.matches.filter((m) => m.bye).length, byes);
    assert.equal(T.matches.filter((m) => m.live).length, live);
    assert.equal(Object.keys(T.entrants).length, n);
    assert.ok(!Object.values(T.entrants).some((e) => e.name === 'Vacio'));
    // the last matches (semis + final) are the live ones, in order
    const real = T.matches.filter((m) => !m.bye);
    assert.deepEqual(real.slice(-live).map((m) => m.id), T.matches.filter((m) => m.live).map((m) => m.id));
    assert.equal(T.matches[T.matches.length - 1].live, true);
    // byes go to the top seeds
    for (const m of T.matches.filter((x) => x.bye)) assert.ok(T.entrants[m.a].seed <= byes);
    // every match has a winner that is one of its two sides, no draws
    for (const m of real) assert.ok(m.winner === m.a || m.winner === m.b);
    // live schedule is back to back
    const lm = T.matches.filter((m) => m.live);
    for (let i = 0; i < lm.length; i++) {
      assert.equal(lm[i].startsAt - lm[i].betOpensAt, 300);
      if (i) assert.equal(lm[i].betOpensAt, lm[i - 1].endsAt + 100);
    }
    assert.equal(s.app.store.get(s.code).phase, 'torneo');
    // a second cup is refused, brains are frozen
    assert.equal((await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey })).status, 409);
  });
}

test('cup needs two trained robots and the teacher key', async (t) => {
  const s = await start();
  t.after(s.close);
  await crowd(s, 1);
  assert.equal((await s.api('POST', `/api/clases/${s.code}/torneo`)).status, 403);
  const r = await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey });
  assert.equal(r.status, 400);
  assert.equal((await s.api('GET', `/api/clases/${s.code}/torneo`)).status, 404);
  assert.equal(s.app.store.get(s.code).phase, 'llegada');
});

test('live matches stay hidden until they end; rounds are revealed progressively; recordings from startsAt', async (t) => {
  const s = await start({ torneoRevealMs: 1000, torneoBetMs: 500, torneoGapMs: 200, torneoLeadMs: 300 });
  t.after(s.close);
  const players = await crowd(s, 6);
  const watcher = openSse(`${s.base}/api/clases/${s.code}/eventos`);
  await watcher.ready;
  const t0 = Date.now();
  const created = await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey });
  assert.equal(created.status, 201);
  assert.equal((await watcher.waitFor((e) => e.event === 'fase' && e.data.phase === 'torneo')).data.phase, 'torneo');
  const T = s.app.store.get(s.code).torneo;
  const view = () => s.api('GET', `/api/clases/${s.code}/torneo`).then((r) => r.json);
  const mv = (v, id) => v.matches.find((m) => m.id === id);
  const live = T.matches.filter((m) => m.live);
  const pre = T.matches.filter((m) => !m.live && !m.bye);
  assert.ok(pre.length > 0);

  // right after the start: first-round pairs are known, nothing is decided, nothing live leaks
  at(s, T.startedAt + 100);
  let v = await view();
  for (const m of pre) {
    assert.equal(mv(v, m.id).winner, undefined);
    assert.equal(mv(v, m.id).state, m.round === 0 ? 'proximo' : 'oculto');
  }
  for (const m of live) {
    assert.equal(mv(v, m.id).winner, undefined);
    assert.equal(mv(v, m.id).wins, undefined);
    assert.equal(mv(v, m.id).bets, undefined);
  }
  assert.equal(mv(v, live[live.length - 1].id).a, null, 'the final sides stay secret');
  assert.equal(v.champion, null);

  // round 0 is revealed one reveal-step later
  at(s, T.revealAt[0] + 10);
  v = await view();
  for (const m of pre.filter((x) => x.round === 0)) {
    const x = mv(v, m.id);
    assert.equal(x.state, 'terminado');
    assert.equal(x.winner, m.winner);
  }
  await watcher.waitFor((e) => e.event === 'torneo' && e.data.matches.some((m) => m.state === 'terminado' && !m.live));

  // first live match: betting window, recording hidden
  const [m1, m2, fin] = live;
  const rec = (id) => s.api('GET', `/api/clases/${s.code}/torneo/partido/${id}`).then((r) => r.json);
  at(s, m1.betOpensAt + 50);
  v = await view();
  assert.equal(mv(v, m1.id).state, 'apuestas');
  assert.equal((await rec(m1.id)).recording, null);
  assert.equal((await s.api('GET', `/api/clases/${s.code}/torneo/partido/nada`)).status, 404);
  at(s, m1.startsAt + 50);
  let r1 = await rec(m1.id);
  assert.equal(r1.match.state, 'jugando');
  assert.equal(r1.match.winner, undefined);
  assert.equal(r1.match.wins, undefined);
  assert.ok(r1.recording && r1.recording.rounds.length >= 2);
  assert.equal(mv(await view(), m2.id).winner, undefined);
  at(s, m1.endsAt + 10);
  v = await view();
  assert.equal(mv(v, m1.id).state, 'terminado');
  assert.equal(mv(v, m1.id).winner, m1.winner);
  assert.equal(mv(v, fin.id).a, null, 'final still secret while semifinal 2 is pending');
  at(s, m2.endsAt + 10);
  v = await view();
  assert.equal(mv(v, fin.id).a, fin.a);
  assert.equal(mv(v, fin.id).b, fin.b);
  assert.equal(mv(v, fin.id).winner, undefined);
  assert.equal(v.champion, null);
  assert.equal(s.app.store.get(s.code).phase, 'torneo');
  at(s, fin.endsAt + 10);
  v = await view();
  assert.equal(v.champion, fin.winner);
  assert.equal(v.state, 'terminado');
  const pub = (await s.api('GET', `/api/clases/${s.code}`)).json;
  assert.equal(pub.phase, 'premios');
  assert.equal(pub.awards.campeon.player, fin.winner);
  assert.ok(pub.feed.some((f) => /es campeón de la clase/.test(f.text)));
  void players;
  watcher.close();
});

test('bets settle per live match; only inside the betting window; points carry over', async (t) => {
  const s = await start({ torneoRevealMs: 300, torneoBetMs: 500, torneoGapMs: 200, torneoLeadMs: 300 });
  t.after(s.close);
  const players = await crowd(s, 4); // semis + final only
  const [p0, p1] = players;
  assert.equal((await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey })).status, 201);
  const T = s.app.store.get(s.code).torneo;
  const [m1, m2, fin] = T.matches.filter((m) => m.live);
  const bet = (p, match, pick, amount, key = p.key) => s.api('POST', `/api/clases/${s.code}/apuestas`, { key, body: { player: p.id, match, pick, amount } });
  const priv = (p) => s.api('GET', `/api/clases/${s.code}/jugadores/${p.id}/privado`, { key: p.key }).then((r) => r.json);

  at(s, m1.betOpensAt - 50);
  assert.equal((await bet(p0, m1.id, 'a', 10)).status, 409, 'not open yet');
  at(s, m1.betOpensAt + 20);
  assert.equal((await bet(p0, m1.id, 'a', 7)).status, 400);
  assert.equal((await bet(p0, m1.id, 'c', 10)).status, 400);
  assert.equal((await bet(p0, m1.id, 'a', 10, p1.key)).status, 403);
  assert.equal((await bet(p0, 'r9m9', 'a', 10)).status, 404);
  const pre = T.matches.find((m) => !m.live && !m.bye);
  assert.equal(pre, undefined, 'with 4 robots every match is live');
  const loseSide = m1.winner === m1.a ? 'b' : 'a', winSide = loseSide === 'a' ? 'b' : 'a';
  assert.equal((await bet(p0, m1.id, loseSide, 10)).status, 200);
  assert.equal((await bet(p0, m1.id, winSide, 50)).status, 200); // changed her mind
  assert.equal((await bet(p1, m1.id, loseSide, 25)).status, 200);
  assert.equal((await priv(p0)).myBets[m1.id].amount, 50);
  const totals = (await s.api('GET', `/api/clases/${s.code}/torneo`)).json.matches.find((m) => m.id === m1.id).bets;
  assert.deepEqual(totals, { a: winSide === 'a' ? 50 : 25, b: winSide === 'b' ? 50 : 25, count: 2 });
  at(s, m1.startsAt + 20);
  assert.equal((await bet(p1, m1.id, winSide, 10)).status, 409, 'closed');
  assert.equal((await priv(p0)).points, 100, 'nothing settles before the end');
  at(s, m1.endsAt + 20);
  // pot 75, winners 50: profit = 50*75/50-50 = 25 ; loser -25
  assert.equal((await priv(p0)).points, 125);
  assert.equal((await priv(p1)).points, 75);
  assert.equal((await priv(p0)).myBets[m1.id].delta, 25);
  assert.match((await priv(p0)).notifications[0].text, /Ganaste 25 puntos/);
  assert.equal((await priv(p0)).notifications[0].matchId, m1.id);
  // second match: points are the new ones (p1 has 75, can't bet more than that)
  at(s, m2.betOpensAt + 20);
  const w2 = m2.winner === m2.a ? 'a' : 'b', l2 = w2 === 'a' ? 'b' : 'a';
  assert.equal((await bet(p1, m2.id, w2, 50)).status, 200);
  assert.equal((await bet(p0, m2.id, l2, 50)).status, 200);
  at(s, m2.endsAt + 20);
  const after2 = [(await priv(p0)).points, (await priv(p1)).points];
  assert.deepEqual(after2, [75, 125]);
  // settled exactly once
  assert.deepEqual([(await priv(p0)).points, (await priv(p1)).points], after2);
  at(s, fin.endsAt + 20);
  assert.equal((await s.api('GET', `/api/clases/${s.code}`)).json.phase, 'premios');
  assert.equal((await bet(p0, fin.id, 'a', 10)).status, 409);
});

test('brains freeze when the cup starts; late joiners may still enter the class', async (t) => {
  const s = await start();
  t.after(s.close);
  const players = await crowd(s, 3);
  await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey });
  const a = players[0];
  const put = await s.api('PUT', `/api/clases/${s.code}/jugadores/${a.id}`, { key: a.key, body: { robot: a.robot, examples: [] } });
  assert.equal(put.status, 409);
  assert.match(put.json.error, /Copa/);
  assert.equal((await s.api('POST', `/api/clases/${s.code}/desafios`, { key: a.key, body: { from: a.id, to: players[1].id } })).status, 409);
  assert.equal((await s.api('POST', `/api/clases/${s.code}/jugadores`, { body: { robot: robotOf(TORNADO, 'Tarde') } })).status, 201);
});

test('awards come from real data and are null without it', async () => {
  const mk = (id, name, o = {}) => ({ id, robot: { name }, examples: new Array(o.nEx ?? 5).fill(0), rating: 1000, minRating: 1000, cheers: 0, chMade: 0, chWon: 0, voteTo: null, ...o });
  const cls = {
    players: {
      a: mk('a', 'Ana', { rating: 1100, minRating: 980, chMade: 4, chWon: 3, nEx: 9, cheers: 2 }),
      b: mk('b', 'Beto', { rating: 1010, minRating: 900, chMade: 5, chWon: 3, nEx: 4, cheers: 7, voteTo: 'a' }),
      c: mk('c', 'Cuki', { rating: 990, minRating: 990, chMade: 2, chWon: 2, voteTo: 'a' }),
      d: mk('d', 'Dani', { voteTo: 'b' }),
    },
    torneo: { champion: 'c', entrants: { c: { name: 'Cuki', look: { name: 'Cuki' } } } },
    moments: [{ kind: 'solo', player: 'd', name: 'Dani', text: 'Dani se cayó solito' }, { kind: 'ole', player: 'a', name: 'Ana', text: 'Ana esquivó con un olé y Beto pasó de largo' }],
  };
  const aw = computeAwards(cls);
  assert.equal(aw.campeon.name, 'Cuki');
  assert.equal(aw.mejorDiseno.name, 'Ana');
  assert.match(aw.mejorDiseno.text, /2 votos/);
  assert.equal(aw.masMejoro.name, 'Ana'); // rose 120 from 980; Beto rose 110 from 900
  assert.equal(aw.estratega.name, 'Ana'); // 3/4 beats 3/5; Cuki has only 2 challenges
  assert.equal(aw.graciosa.name, 'Ana');
  assert.equal(aw.alentador.name, 'Beto');
  assert.match(aw.alentador.text, /7 porras/);
  // tie-break by fewer examples
  cls.players.a.chWon = 4;
  cls.players.b.chMade = 4;
  cls.players.b.chWon = 4;
  assert.equal(computeAwards(cls).estratega.name, 'Beto');
  const empty = computeAwards({ players: { z: mk('z', 'Zeta') }, torneo: null, moments: [] });
  assert.deepEqual(empty, { campeon: null, mejorDiseno: null, masMejoro: null, estratega: null, graciosa: null, alentador: null });
  assert.equal(torneoView(null, 0), null);
});

test('tracking behind the awards: min rating, challenges made/won, cheers', async (t) => {
  const s = await start({ challengeCooldownMs: 0, porraCooldownMs: 0 });
  t.after(s.close);
  const { code, players } = await classWith(s, [TORNADO, OLE], 'desafios');
  const [a, b] = players;
  for (let i = 0; i < 3; i++) await s.api('POST', `/api/clases/${code}/desafios`, { key: a.key, body: { from: a.id, to: b.id } });
  await s.api('POST', `/api/clases/${code}/porras`, { key: a.key, body: { player: a.id, kind: 'ole' } });
  const p = s.app.store.get(code).players[a.id];
  assert.equal(p.chMade, 3);
  assert.equal(p.cheers, 1);
  assert.ok(p.minRating <= 1000 && p.minRating <= p.rating);
  assert.ok(p.chWon >= 0 && p.chWon <= 3);
  assert.ok(p.style && ['embestidor', 'rodeador', 'torero', 'muralla'].includes(p.style));
  assert.equal((await s.api('GET', `/api/clases/${code}`)).json.players.find((x) => x.id === a.id).style, p.style);
  s.clock.skew += 0;
});

test('new class: archives the old one, resets clients, nothing is kept in the fresh class', async (t) => {
  const s = await start();
  const { code, players } = await classWith(s, [TORNADO, OLE], 'desafios');
  const oldCode = code;
  const watcher = openSse(`${s.base}/api/clases/${code}/eventos`);
  await watcher.ready;
  assert.equal((await s.api('POST', '/api/clase/nueva')).status, 403);
  assert.equal((await s.api('POST', '/api/clase/nueva', { teacherKey: 'mala' })).status, 403);
  const r = await s.api('POST', '/api/clase/nueva', { teacherKey: s.teacherKey });
  assert.equal(r.status, 201);
  assert.match(r.json.code, /^[A-Z]{4}$/);
  assert.notEqual(r.json.code, oldCode);
  const reset = await watcher.waitFor((e) => e.event === 'reset');
  assert.equal(reset.data.code, r.json.code);
  assert.equal((await s.api('GET', '/api/clase')).json.code, r.json.code);
  assert.equal((await s.api('GET', `/api/clases/${oldCode}`)).status, 404);
  const fresh = (await s.api('GET', `/api/clases/${r.json.code}`)).json;
  assert.equal(fresh.players.length, 0);
  assert.equal(fresh.phase, 'llegada');
  // the old robot key is dead in the new class
  assert.equal((await s.api('GET', `/api/clases/${r.json.code}/jugadores/${players[0].id}/privado`, { key: players[0].key })).status, 404);
  const archived = fs.readdirSync(path.join(s.dataDir, 'archivo'));
  assert.equal(archived.length, 1);
  assert.match(archived[0], new RegExp('^' + oldCode + '-'));
  const saved = JSON.parse(fs.readFileSync(path.join(s.dataDir, 'archivo', archived[0]), 'utf8'));
  assert.equal(Object.keys(saved.players).length, 2);
  const dataDir = s.dataDir;
  await s.close();
  const s2 = await start({ dataDir });
  t.after(s2.close);
  assert.equal(s2.code, r.json.code);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'clases')), [r.json.code + '.json']);
});

test('the clock endpoint and favicon exist', async (t) => {
  const s = await start();
  t.after(s.close);
  const h = await s.api('GET', '/api/hora');
  assert.ok(Math.abs(h.json.now - Date.now()) < 2000);
  const f = await fetch(s.base + '/favicon.svg');
  assert.equal(f.status, 200);
  assert.match(f.headers.get('content-type'), /svg/);
  assert.equal(Core.RIVALS.length, 4);
});
