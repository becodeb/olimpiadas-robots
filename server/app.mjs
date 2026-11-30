// Olimpíadas de Robots class server: HTTP API, SSE and static files. Built-in modules only.
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Core from './core-bridge.mjs';
import { Store } from './store.mjs';
import { pickCode } from './words.mjs';
import { createStatic } from './static.mjs';
import {
  START_POINTS, BET_AMOUNTS, elo, uniqueName, decisiveCause, funnyLines, duelFeedText, summarizeDuel, voteCounts,
  publicPlayer, finalState, publicFinal, settleBets,
} from './game.mjs';

const MAX_BODY = 64 * 1024;
const MAX_PLAYERS = 40;
const MAX_DUELS = 300;
const MAX_FEED = 100;
const MAX_NOTIFICATIONS = 20;
const REC_CACHE = 20;
const PING_MS = 20000;
const PORRAS = ['vamos', 'ole', 'uh', 'aplauso'];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

const hex = (n) => crypto.randomBytes(n).toString('hex');
const sha = (s) => crypto.createHash('sha256').update(s).digest();
function safeEq(a, b) {
  return crypto.timingSafeEqual(sha(String(a)), sha(String(b)));
}
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

export function createServer(opts = {}) {
  const env = process.env;
  const cfg = {
    dataDir: opts.dataDir ?? env.DATA_DIR ?? './data',
    publicDir: opts.publicDir ?? fileURLToPath(new URL('../public/', import.meta.url)),
    now: opts.now ?? Date.now,
    finalBetMs: num(opts.finalBetMs ?? env.FINAL_BET_MS, 25000),
    challengeCooldownMs: num(opts.challengeCooldownMs ?? env.CHALLENGE_COOLDOWN_MS, 8000),
    porraCooldownMs: num(opts.porraCooldownMs ?? env.PORRA_COOLDOWN_MS, 1500),
    writeDebounceMs: num(opts.writeDebounceMs, 1000),
    maxAgeMs: opts.maxAgeMs,
    quiet: !!opts.quiet,
  };
  const now = () => cfg.now();

  const store = new Store({
    dir: cfg.dataDir,
    debounceMs: cfg.writeDebounceMs,
    maxAgeMs: cfg.maxAgeMs,
    onLoad: (cls) => scheduleFinal(cls),
  });
  store.init();
  const serveStatic = createStatic(cfg.publicDir);
  const recCache = new Map(); // "CODE:duelId" -> recording
  const classCreations = [];

  /* ---------- helpers ---------- */
  function getClass(code) {
    const cls = store.get(String(code).toUpperCase());
    if (!cls) fail(404, 'No encontramos esa clase. Revisá el código.');
    tickFinal(cls);
    if (now() - cls.touchedAt > 3600e3) {
      cls.touchedAt = now();
      store.markDirty(cls);
    }
    return cls;
  }
  function authPlayer(cls, id, req) {
    const p = typeof id === 'string' ? cls.players[id] : undefined;
    if (!p) fail(404, 'No encontramos a ese robot en la clase.');
    if (!safeEq(req.headers['x-key'] || '', p.key)) fail(403, 'Esa llave no es de este robot.');
    return p;
  }
  function authTeacher(cls, req) {
    if (!safeEq(req.headers['x-teacher-key'] || '', cls.teacherKey)) fail(403, 'Solo el o la docente puede hacer esto.');
  }
  function takenNames(cls, exceptId) {
    const s = new Set();
    for (const p of Object.values(cls.players)) if (p.id !== exceptId) s.add(p.robot.name.toLowerCase());
    return s;
  }
  function emit(cls, event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of cls.rt.clients) {
      try {
        c.res.write(msg);
      } catch {
        /* a dead connection is cleaned on close */
      }
    }
  }
  function pushFeed(cls, text) {
    const item = { at: now(), text };
    cls.feed.push(item);
    if (cls.feed.length > MAX_FEED) cls.feed.splice(0, cls.feed.length - MAX_FEED);
    emit(cls, 'feed', item);
  }
  function notify(p, text, duelId) {
    p.notifications.push({ at: now(), text, duelId: duelId ?? null });
    if (p.notifications.length > MAX_NOTIFICATIONS) p.notifications.splice(0, p.notifications.length - MAX_NOTIFICATIONS);
  }
  const dirty = (cls) => store.markDirty(cls);
  const emitPlayer = (cls, kind, p) => emit(cls, 'jugador', { kind, player: publicPlayer(cls, p) });

  /* ---------- brains and recordings ---------- */
  function snapshot(cls, p) {
    const data = { robot: p.robot, examples: p.examples };
    const ref = crypto.createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 16);
    if (!cls.snaps[ref]) cls.snaps[ref] = data;
    return ref;
  }
  function gcSnaps(cls) {
    const used = new Set();
    for (const d of cls.duels) d.refs.forEach((r) => used.add(r));
    if (cls.final) cls.final.refs.forEach((r) => used.add(r));
    for (const r of Object.keys(cls.snaps)) if (!used.has(r)) delete cls.snaps[r];
  }
  function recordFromRefs(cls, refs) {
    const [x, y] = refs.map((r) => cls.snaps[r]);
    return Core.recordDuel(Core.brainEntry(x.robot, x.examples), Core.brainEntry(y.robot, y.examples));
  }
  function duelRecording(cls, d) {
    const key = cls.code + ':' + d.id;
    let rec = recCache.get(key);
    if (rec) {
      recCache.delete(key);
    } else {
      rec = recordFromRefs(cls, d.refs);
    }
    recCache.set(key, rec);
    if (recCache.size > REC_CACHE) recCache.delete(recCache.keys().next().value);
    return rec;
  }
  function finalRecording(cls) {
    if (!cls.rt.finalRec || cls.rt.finalRec.id !== cls.final.id) {
      cls.rt.finalRec = { id: cls.final.id, rec: recordFromRefs(cls, cls.final.refs) };
    }
    return cls.rt.finalRec.rec;
  }

  /* ---------- final lifecycle ---------- */
  function scheduleFinal(cls) {
    cls.rt.timers.forEach(clearTimeout);
    cls.rt.timers = [];
    const f = cls.final;
    if (!f) return;
    for (const at of [f.startsAt, f.endsAt]) {
      const delay = at - now();
      if (delay > 0 && delay < 2 ** 31 - 1) {
        const t = setTimeout(() => tickFinal(cls), delay + 5);
        t.unref();
        cls.rt.timers.push(t);
      }
    }
  }
  function tickFinal(cls) {
    const f = cls.final;
    if (!f) return;
    const state = finalState(f, now());
    if (state === 'terminada' && !f.settled) settleFinal(cls);
    const tag = f.id + ':' + state;
    if (cls.rt.finalEmitted !== tag) {
      cls.rt.finalEmitted = tag;
      emit(cls, 'final', publicFinal(f, now()));
    }
  }
  function settleFinal(cls) {
    const f = cls.final;
    f.settled = true;
    f.results = settleBets(f, cls.players);
    for (const [id, delta] of Object.entries(f.results)) {
      const p = cls.players[id];
      if (!p) continue;
      if (f.winnerSide === null) notify(p, 'Empate en la final: te devolvimos tu apuesta.');
      else if (delta > 0) notify(p, `¡Acertaste en la final! Ganaste ${delta} puntos de analista.`);
      else notify(p, `La final no salió como pensabas: perdiste ${-delta} puntos de analista.`);
    }
    if (f.winnerSide) pushFeed(cls, `¡${f.names[f.winnerSide === 'a' ? 0 : 1]} es campeón de la clase!`);
    else pushFeed(cls, 'La final terminó empatada.');
    dirty(cls);
  }

  /* ---------- public class view ---------- */
  function publicState(cls) {
    const counts = voteCounts(cls);
    return {
      code: cls.code,
      createdAt: cls.createdAt,
      players: Object.values(cls.players).map((p) => publicPlayer(cls, p, counts)),
      duels: cls.duels.slice(-40).reverse().map(summarizeDuel),
      final: publicFinal(cls.final, now()),
      feed: cls.feed.slice(-30).reverse(),
    };
  }

  /* ---------- routes ---------- */
  const routes = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$');
    routes.push({ method, re, keys, handler });
  };

  route('GET', '/healthz', ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('ok');
    return false;
  });
  route('GET', '/api/hora', () => ({ now: Date.now() }));

  route('POST', '/api/clases', () => {
    const t = now();
    while (classCreations.length && t - classCreations[0] > 60000) classCreations.shift();
    if (classCreations.length >= 30) fail(429, 'Se están creando muchas clases juntas. Probá de nuevo en un minuto.');
    classCreations.push(t);
    const code = pickCode(store.codes);
    const cls = { code, teacherKey: hex(16), createdAt: t, touchedAt: t, players: {}, duels: [], snaps: {}, final: null, feed: [] };
    store.add(cls);
    return { status: 201, body: { code, teacherKey: cls.teacherKey } };
  });

  route('GET', '/api/clases/:code', ({ params }) => publicState(getClass(params.code)));

  route('POST', '/api/clases/:code/jugadores', ({ params, body }) => {
    const cls = getClass(params.code);
    if (Object.keys(cls.players).length >= MAX_PLAYERS) fail(409, 'La clase ya está llena.');
    const robot = checkRobot(body.robot);
    robot.name = uniqueName(robot.name, takenNames(cls));
    const t = now();
    let id;
    do id = 'p' + hex(3);
    while (cls.players[id]);
    const p = { id, key: hex(16), robot, examples: [], rating: 1000, wins: 0, losses: 0, draws: 0, points: START_POINTS, voteTo: null, createdAt: t, updatedAt: t, notifications: [] };
    cls.players[id] = p;
    pushFeed(cls, `${robot.name} entró a la clase`);
    emitPlayer(cls, 'joined', p);
    dirty(cls);
    return { status: 201, body: { id, key: p.key, robot } };
  });

  route('PUT', '/api/clases/:code/jugadores/:id', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, params.id, req);
    const robot = checkRobot(body.robot);
    const ex = Core.validateExamples(body.examples);
    if (!ex.ok) fail(400, ex.error);
    robot.name = uniqueName(robot.name, takenNames(cls, p.id));
    p.robot = robot;
    p.examples = Core.cleanExamples(body.examples);
    p.updatedAt = now();
    emitPlayer(cls, 'updated', p);
    dirty(cls);
    return { ok: true, robot, nEx: p.examples.length, updatedAt: p.updatedAt };
  });

  route('GET', '/api/clases/:code/jugadores/:id/cerebro', ({ params }) => {
    const cls = getClass(params.code);
    const p = cls.players[params.id];
    if (!p) fail(404, 'No encontramos a ese robot en la clase.');
    return { robot: p.robot, examples: p.examples };
  });

  route('GET', '/api/clases/:code/jugadores/:id/privado', ({ params, req }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, params.id, req);
    const bet = cls.final && cls.final.bets[p.id];
    const myBet = bet ? { finalId: cls.final.id, pick: bet.pick, amount: bet.amount, delta: cls.final.settled ? (cls.final.results[p.id] ?? 0) : null } : null;
    return { points: p.points, myBet, notifications: p.notifications.slice(-MAX_NOTIFICATIONS).reverse() };
  });

  route('DELETE', '/api/clases/:code/jugadores/:id', ({ params, req }) => {
    const cls = getClass(params.code);
    authTeacher(cls, req);
    const p = cls.players[params.id];
    if (!p) fail(404, 'No encontramos a ese robot en la clase.');
    delete cls.players[p.id];
    for (const q of Object.values(cls.players)) if (q.voteTo === p.id) q.voteTo = null;
    if (cls.final && cls.final.bets[p.id] && !cls.final.settled) delete cls.final.bets[p.id];
    emit(cls, 'jugador', { kind: 'removed', player: publicPlayer(cls, p) });
    if (cls.final) emit(cls, 'final', publicFinal(cls.final, now()));
    emit(cls, 'voto', { counts: voteCounts(cls) });
    dirty(cls);
    return { ok: true };
  });

  route('PATCH', '/api/clases/:code/jugadores/:id', ({ params, req, body }) => {
    const cls = getClass(params.code);
    authTeacher(cls, req);
    const p = cls.players[params.id];
    if (!p) fail(404, 'No encontramos a ese robot en la clase.');
    const v = Core.validateName(body.name);
    if (!v.ok) fail(400, v.error);
    p.robot = { ...p.robot, name: uniqueName(Core.cleanName(body.name), takenNames(cls, p.id)) };
    p.updatedAt = now();
    emitPlayer(cls, 'updated', p);
    dirty(cls);
    return { ok: true, robot: p.robot };
  });

  route('GET', '/api/clases/:code/docente', ({ params, req }) => {
    const cls = getClass(params.code);
    authTeacher(cls, req);
    return { ok: true };
  });

  route('POST', '/api/clases/:code/desafios', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const from = authPlayer(cls, body.from, req);
    const to = typeof body.to === 'string' ? cls.players[body.to] : undefined;
    if (!to) fail(404, 'Ese robot ya no está en la clase.');
    if (to.id === from.id) fail(400, 'No podés desafiar a tu propio robot.');
    if (!from.examples.length) fail(400, 'Primero entrená a tu robot: necesita al menos un ejemplo.');
    if (!to.examples.length) fail(400, 'Ese robot todavía no aprendió nada. Probá con otro.');
    const t = now();
    const last = cls.rt.lastChallenge.get(from.id);
    if (last !== undefined && t - last < cfg.challengeCooldownMs) fail(429, 'Esperá unos segundos antes de hacer otro desafío.');
    cls.rt.lastChallenge.set(from.id, t);

    const refs = [snapshot(cls, from), snapshot(cls, to)];
    const rec = recordFromRefs(cls, refs);
    const winner = rec.winner === 0 ? from.id : rec.winner === 1 ? to.id : null;
    const duel = {
      id: 'd' + hex(5), a: from.id, b: to.id, names: rec.names.slice(), refs, winner, wins: rec.wins,
      at: t, causes: rec.rounds.map((r) => r.cause), cause: decisiveCause(rec), funny: funnyLines(rec),
    };
    cls.duels.push(duel);
    if (cls.duels.length > MAX_DUELS) {
      cls.duels.splice(0, cls.duels.length - MAX_DUELS);
      gcSnaps(cls);
    }
    const score = rec.winner === 0 ? 1 : rec.winner === 1 ? 0 : 0.5;
    [from.rating, to.rating] = elo(from.rating, to.rating, score);
    if (rec.winner === 0) (from.wins++, to.losses++);
    else if (rec.winner === 1) (to.wins++, from.losses++);
    else (from.draws++, to.draws++);
    const verdict = rec.winner === 1 ? '¡ganaste!' : rec.winner === 0 ? 'perdiste' : 'empataron';
    notify(to, `${from.robot.name} desafió a tu robot: ${verdict}`, duel.id);
    pushFeed(cls, duelFeedText(rec));
    const summary = summarizeDuel(duel);
    emit(cls, 'duelo', summary);
    emitPlayer(cls, 'updated', from);
    emitPlayer(cls, 'updated', to);
    recCache.set(cls.code + ':' + duel.id, rec);
    if (recCache.size > REC_CACHE) recCache.delete(recCache.keys().next().value);
    dirty(cls);
    return { summary, recording: rec };
  });

  route('GET', '/api/clases/:code/duelos/:duelId', ({ params }) => {
    const cls = getClass(params.code);
    const d = cls.duels.find((x) => x.id === params.duelId);
    if (!d) fail(404, 'Ese duelo ya no está guardado.');
    return { summary: summarizeDuel(d), recording: duelRecording(cls, d) };
  });

  route('POST', '/api/clases/:code/final', ({ params, req, body }) => {
    const cls = getClass(params.code);
    authTeacher(cls, req);
    const a = typeof body.a === 'string' ? cls.players[body.a] : undefined;
    const b = typeof body.b === 'string' ? cls.players[body.b] : undefined;
    if (!a || !b) fail(404, 'Elegí dos robots que estén en la clase.');
    if (a.id === b.id) fail(400, 'La final necesita dos robots distintos.');
    if (!a.examples.length || !b.examples.length) fail(400, 'Los dos robots necesitan haber aprendido algo.');
    const old = cls.final;
    if (old && finalState(old, now()) === 'jugando') fail(409, 'Ya hay una final en juego. Esperá a que termine.');
    const refs = [snapshot(cls, a), snapshot(cls, b)];
    const rec = recordFromRefs(cls, refs);
    const startsAt = now() + cfg.finalBetMs;
    const endsAt = startsAt + Math.round(Core.recordingDuration(rec) * 1000);
    const winnerSide = rec.winner === 0 ? 'a' : rec.winner === 1 ? 'b' : null;
    cls.final = {
      id: 'f' + hex(4), a: a.id, b: b.id, names: rec.names.slice(), refs, startsAt, endsAt, bets: {}, settled: false,
      winnerSide, winner: winnerSide === 'a' ? a.id : winnerSide === 'b' ? b.id : null, results: {}, createdAt: now(),
    };
    cls.rt.finalRec = { id: cls.final.id, rec };
    cls.rt.finalEmitted = null;
    gcSnaps(cls);
    scheduleFinal(cls);
    pushFeed(cls, `¡Empieza la final! ${rec.names[0]} contra ${rec.names[1]}`);
    tickFinal(cls);
    dirty(cls);
    return { status: 201, body: { final: publicFinal(cls.final, now()) } };
  });

  route('GET', '/api/clases/:code/final/grabacion', ({ params }) => {
    const cls = getClass(params.code);
    if (!cls.final) fail(404, 'Todavía no hay una final.');
    const final = publicFinal(cls.final, now());
    // Nobody may peek at the result while bets are open.
    const recording = final.state === 'apuestas' ? null : finalRecording(cls);
    return { final, recording, serverNow: now() };
  });

  route('POST', '/api/clases/:code/apuestas', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, body.player, req);
    const f = cls.final;
    if (!f) fail(409, 'Todavía no hay una final para apostar.');
    if (finalState(f, now()) !== 'apuestas') fail(409, 'Las apuestas ya cerraron.');
    if (body.pick !== 'a' && body.pick !== 'b') fail(400, 'Elegí a cuál robot le apostás.');
    if (!BET_AMOUNTS.includes(body.amount)) fail(400, 'Podés apostar 10, 25 o 50 puntos.');
    if (body.amount > p.points) fail(400, 'No te alcanzan los puntos para esa apuesta.');
    f.bets[p.id] = { pick: body.pick, amount: body.amount };
    emit(cls, 'final', publicFinal(f, now()));
    dirty(cls);
    return { ok: true, points: p.points, myBet: { finalId: f.id, ...f.bets[p.id] } };
  });

  route('POST', '/api/clases/:code/porras', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, body.player, req);
    if (!PORRAS.includes(body.kind)) fail(400, 'Esa porra no existe.');
    const t = now();
    const last = cls.rt.lastPorra.get(p.id);
    if (last !== undefined && t - last < cfg.porraCooldownMs) fail(429, '¡Más despacio, campeón!');
    cls.rt.lastPorra.set(p.id, t);
    emit(cls, 'porra', { kind: body.kind, robot: p.robot.name, player: p.id });
    return { ok: true };
  });

  route('POST', '/api/clases/:code/votos', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, body.player, req);
    const to = typeof body.to === 'string' ? cls.players[body.to] : undefined;
    if (!to) fail(404, 'Ese robot ya no está en la clase.');
    if (to.id === p.id) fail(400, 'No podés votar a tu propio robot.');
    p.voteTo = to.id;
    const counts = voteCounts(cls);
    emit(cls, 'voto', { counts });
    dirty(cls);
    return { ok: true, myVote: to.id, votes: counts };
  });

  route('GET', '/api/clases/:code/eventos', ({ params, req, res, url }) => {
    const cls = getClass(params.code);
    const pid = url.searchParams.get('player');
    const player = pid && cls.players[pid] ? pid : null;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n: hola\n\n');
    const client = { res, player };
    cls.rt.clients.add(client);
    if (player) {
      const n = (cls.rt.online.get(player) || 0) + 1;
      cls.rt.online.set(player, n);
      if (n === 1) emitPlayer(cls, 'updated', cls.players[player]);
    }
    req.on('close', () => {
      cls.rt.clients.delete(client);
      if (!player) return;
      const n = (cls.rt.online.get(player) || 1) - 1;
      if (n > 0) cls.rt.online.set(player, n);
      else cls.rt.online.delete(player);
      if (n <= 0 && cls.players[player]) emitPlayer(cls, 'updated', cls.players[player]);
    });
    return false; // already answered, keep the connection open
  });

  function checkRobot(robot) {
    const v = Core.validateRobot(robot);
    if (!v.ok) fail(400, v.error);
    return Core.cleanRobot(robot);
  }

  /* ---------- http plumbing ---------- */
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0, over = false, done = false;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > 8 * MAX_BODY) return req.destroy();
        if (over) return;
        if (size > MAX_BODY) {
          over = true;
          chunks.length = 0;
        } else chunks.push(c);
      });
      req.on('end', () => {
        done = true;
        if (over) reject(new HttpError(413, 'Eso es demasiado grande para mandarlo.'));
        else resolve(Buffer.concat(chunks).toString('utf8'));
      });
      req.on('error', reject);
      req.on('close', () => {
        if (!done) reject(new HttpError(413, 'Eso es demasiado grande para mandarlo.'));
      });
    });
  }

  function sendJson(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(data),
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const isApi = pathname.startsWith('/api/') || pathname === '/healthz';
    try {
      if (!isApi) {
        if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Ese método no se puede usar acá.');
        await serveStatic(req, res, pathname);
        return;
      }
      let matched = null, params = {}, pathMatched = false;
      for (const r of routes) {
        const m = r.re.exec(pathname);
        if (!m) continue;
        pathMatched = true;
        if (r.method !== req.method) continue;
        matched = r;
        r.keys.forEach((k, i) => {
          try {
            params[k] = decodeURIComponent(m[i + 1]);
          } catch {
            fail(400, 'La dirección no se entiende.');
          }
        });
        break;
      }
      if (!matched) fail(pathMatched ? 405 : 404, pathMatched ? 'Ese método no se puede usar acá.' : 'No encontramos eso.');
      let body = {};
      if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
        const text = await readBody(req);
        if (text.trim()) {
          try {
            body = JSON.parse(text);
          } catch {
            fail(400, 'No pudimos entender lo que mandaste.');
          }
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'No pudimos entender lo que mandaste.');
      }
      const out = await matched.handler({ req, res, url, params, body });
      if (out === false) return; // the handler wrote the response
      if (out && out.status && out.body !== undefined) sendJson(res, out.status, out.body);
      else sendJson(res, 200, out);
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      if (!cfg.quiet) console.error(err);
      sendJson(res, 500, { error: 'Algo salió mal en el servidor. Probá de nuevo.' });
    }
  }

  const server = http.createServer((req, res) => {
    handle(req, res);
  });
  const pinger = setInterval(() => {
    for (const cls of store.all()) for (const c of cls.rt.clients) {
      try {
        c.res.write(': ping\n\n');
      } catch {
        /* closed */
      }
    }
  }, PING_MS);
  pinger.unref();

  return {
    server,
    store,
    config: cfg,
    listen(port, host = '0.0.0.0') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolve(server.address().port));
      });
    },
    async close() {
      clearInterval(pinger);
      for (const cls of store.all()) {
        cls.rt.timers.forEach(clearTimeout);
        for (const c of cls.rt.clients) c.res.end();
      }
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      await store.flush();
    },
  };
}
