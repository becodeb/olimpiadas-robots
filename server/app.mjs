// Olimpíadas de Robots class server: HTTP API, SSE and static files. Built-in modules only.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Core from './core-bridge.mjs';
import { Store } from './store.mjs';
import { pickCode, pickHomeCode, normalizeHomeCode } from './words.mjs';
import { createStatic } from './static.mjs';
import { TZ, TIMED, DEFAULT_TIMES, CUP_MARGIN_MS, localParts, atToday, validateTimes, layoutCup } from './schedule.mjs';
import {
  START_POINTS, BET_AMOUNTS, elo, uniqueName, decisiveCause, funnyLines, duelFeedText, summarizeDuel, voteCounts,
  publicPlayer, settleBets, betTotals, isRudeName, playerStyle, seedOrder, bracketSize, funnyMoments, torneoView,
  computeAwards, ROUND_NAMES,
} from './game.mjs';

const MAX_BODY = 64 * 1024;
const MAX_PLAYERS = 40;
const MAX_DUELS = 300;
const MAX_FEED = 100;
const MAX_NOTIFICATIONS = 50;
const MAX_PROGRESS = 32 * 1024; // serialized bytes of the client progress blob (flags, stickers, league results)
const MAX_CUPS = 5;
const FREE_AFTER_MS = 10 * 60 * 1000; // the awards stay up this long, then the class goes back to free play
const REC_CACHE = 20;
const PING_MS = 20000;
const PORRAS = ['vamos', 'ole', 'uh', 'aplauso'];
const PHASES = ['llegada', 'entrenar', 'desafios', 'aviso', 'torneo', 'premios', 'libre'];
const MAX_MOMENTS = 60;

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
  const clockOffsetMs = num(env.CLOCK_OFFSET_MS, 0);
  const cfg = {
    dataDir: opts.dataDir ?? env.DATA_DIR ?? './data',
    publicDir: opts.publicDir ?? fileURLToPath(new URL('../public/', import.meta.url)),
    now: opts.now ?? (() => Date.now() + clockOffsetMs), // CLOCK_OFFSET_MS: lets a test run "at 12:49" without waiting for it
    avisoMs: num(opts.avisoMs ?? env.AVISO_MS, 5 * 60 * 1000),
    torneoBetMs: num(opts.torneoBetMs ?? env.TORNEO_BET_MS, 20000),
    torneoRevealMs: num(opts.torneoRevealMs ?? env.TORNEO_REVEAL_MS, 6000),
    torneoGapMs: num(opts.torneoGapMs ?? env.TORNEO_GAP_MS, 6000),
    torneoLeadMs: num(opts.torneoLeadMs ?? env.TORNEO_LEAD_MS, 3000),
    autoSchedule: (opts.autoSchedule ?? env.AUTO_SCHEDULE) === undefined ? true : !['0', 'false', 'off', false].includes(opts.autoSchedule ?? env.AUTO_SCHEDULE),
    scheduleTickMs: num(opts.scheduleTickMs ?? env.SCHEDULE_TICK_MS, 5000),
    challengeCooldownMs: num(opts.challengeCooldownMs ?? env.CHALLENGE_COOLDOWN_MS, 8000),
    porraCooldownMs: num(opts.porraCooldownMs ?? env.PORRA_COOLDOWN_MS, 1500),
    writeDebounceMs: num(opts.writeDebounceMs, 1000),
    codeRateMax: num(opts.codeRateMax ?? env.CODE_RATE_MAX, 10), // POST /api/codigo per IP per minute
    codeFailMax: num(opts.codeFailMax ?? env.CODE_FAIL_MAX, 40), // wrong codes per minute, all IPs together
    maxAgeMs: opts.maxAgeMs,
    quiet: !!opts.quiet,
  };
  const now = () => cfg.now();

  /* The teacher key: env TEACHER_KEY, else a key generated once and kept in DATA_DIR/teacher-key.txt. */
  function resolveTeacherKey() {
    const given = opts.teacherKey ?? env.TEACHER_KEY;
    if (given) return String(given);
    const file = path.resolve(cfg.dataDir, 'teacher-key.txt');
    try {
      const k = fs.readFileSync(file, 'utf8').trim();
      if (k.length >= 8) return k;
    } catch {
      /* no key yet */
    }
    const k = hex(16);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, k + '\n', { mode: 0o600 });
    if (!cfg.quiet) console.log(`No había TEACHER_KEY: se generó una clave docente y se guardó en ${file}`);
    return k;
  }
  cfg.teacherKey = resolveTeacherKey();

  const store = new Store({
    dir: cfg.dataDir,
    debounceMs: cfg.writeDebounceMs,
    maxAgeMs: cfg.maxAgeMs,
    onLoad: (cls) => (migrate(cls), ensureSchedule(cls), scheduleTorneo(cls)),
  });
  store.init();
  const serveStatic = createStatic(cfg.publicDir);
  const recCache = new Map(); // "CODE:duelId" -> recording

  /* ---------- the class timetable ---------- */
  function newSchedule() {
    return { auto: cfg.autoSchedule, times: { ...DEFAULT_TIMES }, day: null, fired: {} };
  }
  function ensureSchedule(cls) {
    if (!cls.schedule || typeof cls.schedule !== 'object') cls.schedule = newSchedule();
    const sc = cls.schedule;
    const ok = sc.times && TIMED.every((k) => sc.times[k]) && validateTimes(sc.times).ok;
    if (!ok) sc.times = { ...DEFAULT_TIMES };
    if (typeof sc.auto !== 'boolean') sc.auto = true;
    if (!sc.fired || typeof sc.fired !== 'object') sc.fired = {};
    return sc;
  }

  /* ---------- home codes ---------- */
  /** Every class on disk, loaded (a handful at most). */
  function everyClass() {
    return [...store.codes].map((c) => store.get(c)).filter(Boolean);
  }
  function homeCodesInUse() {
    const used = new Set();
    for (const c of everyClass()) for (const p of Object.values(c.players)) if (p.homeCode) used.add(p.homeCode);
    return used;
  }
  /** Gives every player without one a short unique code ("LUNA-472"). Returns true when something changed. */
  function ensureHomeCodes(cls) {
    let used = null, changed = false;
    for (const p of Object.values(cls.players)) {
      if (p.homeCode) continue;
      used ??= homeCodesInUse();
      p.homeCode = pickHomeCode(used);
      used.add(p.homeCode);
      changed = true;
    }
    return changed;
  }
  function findByHomeCode(code) {
    for (const cls of everyClass()) for (const p of Object.values(cls.players)) if (p.homeCode === code) return { cls, p };
    return null;
  }

  /* ---------- loading old class files ---------- */
  /** When the awards went up in a class file (the last "premios" feed line, else the end of the cup, else its last touch). */
  function premiosStartedAt(cls) {
    if (cls.phaseAt) return cls.phaseAt;
    for (let i = (cls.feed || []).length - 1; i >= 0; i--) if (cls.feed[i].text === '¡Hora de los premios!') return cls.feed[i].at;
    const ms = cls.torneo && cls.torneo.matches ? cls.torneo.matches.map((m) => m.endsAt || 0) : [];
    return Math.max(0, ...ms) || cls.touchedAt || 0;
  }
  /** Runs once when a class file is read: nothing a robot has ever earned is touched, only added to. */
  function migrate(cls) {
    let changed = false;
    if (!cls.players || typeof cls.players !== 'object') cls.players = {};
    for (const p of Object.values(cls.players)) {
      if (!Array.isArray(p.notifications)) (p.notifications = [], changed = true);
    }
    if (ensureHomeCodes(cls)) changed = true;
    // today's class stays in the "premios" screen forever otherwise: after the awards, the game is free play
    if (cls.phase === 'premios' && !cls.libre && now() - premiosStartedAt(cls) > FREE_AFTER_MS) {
      cls.phase = 'libre';
      cls.libre = true;
      cls.avisoEndsAt = null;
      changed = true;
    }
    if (changed) store.markDirty(cls);
  }

  /* ---------- the one active class ---------- */
  function createClass() {
    const t = now();
    const code = pickCode(store.codes);
    const cls = {
      code, createdAt: t, touchedAt: t, phase: 'llegada', avisoEndsAt: null, players: {}, duels: [], snaps: {},
      torneo: null, feed: [], moments: [], awards: null, schedule: newSchedule(),
    };
    store.add(cls);
    return cls;
  }
  let activeCode = store.newestCode() || createClass().code;
  const active = () => store.get(activeCode) || (activeCode = createClass().code, store.get(activeCode));
  active();

  /* ---------- helpers ---------- */
  function getClass(code) {
    const cls = store.get(String(code).toUpperCase());
    if (!cls) fail(404, 'No encontramos esa clase.');
    tickTorneo(cls);
    tickSchedule(cls);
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
  function authTeacher(req) {
    if (!safeEq(req.headers['x-teacher-key'] || '', cfg.teacherKey)) fail(403, 'Solo el o la docente puede hacer esto.');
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
  function notify(p, text, duelId, matchId, extra) {
    p.notifications.push({ at: now(), text, duelId: duelId ?? null, matchId: matchId ?? null, ...(extra || {}) });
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
    if (cls.torneo) for (const m of cls.torneo.matches) (m.refs || []).forEach((r) => used.add(r));
    for (const c of cls.cups || []) for (const m of c.torneo.matches) (m.refs || []).forEach((r) => used.add(r));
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
  function matchRecording(cls, m) {
    const rt = cls.rt;
    let rec = rt.torneoRecs.get(m.id);
    if (rec) rt.torneoRecs.delete(m.id);
    else rec = recordFromRefs(cls, m.refs);
    rt.torneoRecs.set(m.id, rec);
    if (rt.torneoRecs.size > 8) rt.torneoRecs.delete(rt.torneoRecs.keys().next().value);
    return rec;
  }

  /* ---------- phases ---------- */
  function emitPhase(cls) {
    emit(cls, 'fase', { phase: cls.phase, avisoEndsAt: cls.avisoEndsAt, serverNow: now() });
  }
  const PHASE_FEED = {
    llegada: null,
    entrenar: 'A entrenar: ¡enseñenle a sus robots!',
    desafios: '¡Se abrieron los desafíos!',
    aviso: '¡Últimos 5 minutos para entrenar!',
    premios: '¡Hora de los premios!',
    libre: '¡Se juega en casa! Sin horarios: desafiá cuando quieras.',
  };
  function setPhase(cls, phase) {
    cls.phase = phase;
    cls.phaseAt = now();
    cls.libre = phase === 'libre' || (cls.libre && phase === 'premios'); // free play survives a hand-made Copa
    // with the timetable on, the countdown runs to the minute the Copa is due; otherwise it is the default 5 minutes
    const sc = cls.schedule;
    const due = sc && sc.auto ? atToday(now(), sc.times.torneo) : 0;
    cls.avisoEndsAt = phase === 'aviso' ? (due > now() ? due : now() + cfg.avisoMs) : null;
    if (phase === 'premios') cls.awards = computeAwards(cls);
    else if (phase !== 'libre') cls.awards = null; // free play keeps showing the last awards
    if (PHASE_FEED[phase]) pushFeed(cls, PHASE_FEED[phase]);
    emitPhase(cls);
    dirty(cls);
  }

  /* ---------- the cup ("Copa") ---------- */
  const roundName = (t, round) => ROUND_NAMES[2 ** (t.rounds - round)] || 'Ronda';
  function scheduleTorneo(cls) {
    cls.rt.timers.forEach(clearTimeout);
    cls.rt.timers = [];
    const t = cls.torneo;
    if (!t) return;
    const points = new Set(Object.values(t.revealAt));
    for (const m of t.matches) if (m.live) [m.betOpensAt, m.startsAt, m.endsAt].forEach((x) => points.add(x));
    for (const at of points) {
      const delay = at - now();
      if (delay > 0 && delay < 2 ** 31 - 1) {
        const timer = setTimeout(() => tickTorneo(cls), delay + 5);
        timer.unref();
        cls.rt.timers.push(timer);
      }
    }
  }
  function tickTorneo(cls) {
    const t = cls.torneo;
    if (!t) return;
    const n = now();
    for (const m of t.matches) if (m.live && !m.settled && n >= m.endsAt) settleMatch(cls, m);
    const last = t.matches[t.matches.length - 1];
    if (last.settled && cls.phase === 'torneo') finishCup(cls);
    const view = torneoView(t, n);
    const sig = view.matches.map((m) => m.state + (m.a || '') + (m.b || '') + (m.winner || '')).join('|');
    if (cls.rt.torneoEmitted !== sig) {
      cls.rt.torneoEmitted = sig;
      emit(cls, 'torneo', view);
    }
  }
  function settleMatch(cls, m) {
    m.settled = true;
    m.winnerSide = m.winner === m.a ? 'a' : 'b';
    m.results = settleBets(m, cls.players);
    const t = cls.torneo;
    const nameOf = (id) => (t.entrants[id] || {}).name || '?';
    const label = roundName(t, m.round);
    for (const [id, delta] of Object.entries(m.results)) {
      const p = cls.players[id];
      if (!p) continue;
      if (delta > 0) notify(p, `¡Acertaste en la ${label.toLowerCase()}! Ganaste ${delta} puntos de analista.`, null, m.id);
      else if (delta < 0) notify(p, `La ${label.toLowerCase()} no salió como pensabas: perdiste ${-delta} puntos de analista.`, null, m.id);
    }
    const loser = m.winner === m.a ? m.b : m.a;
    pushFeed(cls, `${label}: ${nameOf(m.winner)} le ganó a ${nameOf(loser)}`);
    dirty(cls);
  }
  function finishCup(cls) {
    const t = cls.torneo;
    const last = t.matches[t.matches.length - 1];
    t.champion = last.winner;
    pushFeed(cls, `¡${t.entrants[last.winner].name} es campeón de la clase!`);
    setPhase(cls, 'premios');
  }

  /** In free play a new Copa may be held by hand once the last one is over. */
  const canReplayCup = (cls) => cls.libre && cls.phase !== 'torneo' && !!cls.torneo.champion;
  /** Puts the finished Copa (and its awards) on the shelf so a new one can start; nothing in it is dropped. */
  function shelveCup(cls) {
    if (!cls.torneo) return;
    cls.cups = [...(cls.cups || []), { torneo: cls.torneo, awards: cls.awards, moments: cls.moments || [], endedAt: now() }].slice(-MAX_CUPS);
    cls.torneo = null;
    cls.awards = null;
    cls.moments = [];
    for (const t of cls.rt.timers) clearTimeout(t);
    cls.rt.timers = [];
    cls.rt.torneoEmitted = null;
  }

  async function startTorneo(cls, o = {}) {
    if (cls.torneo && !canReplayCup(cls)) fail(409, 'La Copa ya se jugó en esta clase.');
    if (cls.rt.building) fail(409, 'Ya se está armando la Copa.');
    const field = Object.values(cls.players).filter((p) => p.examples.length > 0);
    if (field.length < 2) fail(400, 'Hacen falta al menos 2 robots que hayan aprendido algo.');
    cls.rt.building = true;
    const prevPhase = cls.phase, prevAviso = cls.avisoEndsAt;
    cls.phase = 'torneo'; // freezes the brains right now
    try {
      field.sort((a, b) => b.rating - a.rating || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
      const entrants = {};
      const seeds = field.map((p, i) => {
        const ref = snapshot(cls, p);
        entrants[p.id] = { name: p.robot.name, look: p.robot, seed: i + 1 };
        return { id: p.id, seed: i + 1, ref };
      });
      const size = bracketSize(field.length);
      const rounds = Math.log2(size);
      let cur = seedOrder(size).map((s) => (s <= seeds.length ? seeds[s - 1] : null));
      const matches = [];
      const moments = [];
      let count = 0;
      for (let r = 0; r < rounds; r++) {
        const next = [];
        for (let i = 0; i < cur.length / 2; i++) {
          const A = cur[2 * i], B = cur[2 * i + 1];
          const m = { id: `r${r}m${i}`, round: r, idx: i, a: A ? A.id : null, b: B ? B.id : null, bye: !B, live: false };
          let winner = A;
          if (B) {
            m.refs = [A.ref, B.ref];
            const rec = recordFromRefs(cls, m.refs);
            let w = rec.winner;
            m.cause = decisiveCause(rec);
            if (w < 0) {
              w = A.seed < B.seed ? 0 : 1;
              m.cause = 'desempate';
            }
            winner = w === 0 ? A : B;
            m.wins = rec.wins;
            m.durMs = Math.round(Core.recordingDuration(rec) * 1000);
            funnyMoments(rec, [A.id, B.id], [entrants[A.id].look, entrants[B.id].look]).forEach((x) => moments.push(x));
            if (++count % 2 === 0) await new Promise((res) => setImmediate(res));
          } else {
            m.wins = [0, 0];
            m.cause = 'bye';
          }
          m.winner = winner.id;
          matches.push(m);
          next.push(winner);
        }
        cur = next;
      }
      const t0 = now();
      const real = matches.filter((m) => !m.bye);
      // With the timetable on, the Copa has to end CUP_MARGIN_MS before the awards: squeeze it if it starts late.
      const sc = ensureSchedule(cls);
      const premiosAt = atToday(t0, sc.times.premios);
      const deadline = !cls.libre && sc.auto && premiosAt > t0 ? premiosAt - CUP_MARGIN_MS : Infinity;
      const plan = layoutCup(real, { reveal: cfg.torneoRevealMs, gap: cfg.torneoGapMs, lead: cfg.torneoLeadMs, bet: cfg.torneoBetMs }, deadline - t0);
      if (!plan.fits && o.requireFit) fail(409, 'Ya no hay tiempo para la Copa.');
      const P = plan.params;
      const live = real.slice(-plan.live);
      live.forEach((m) => (m.live = true));
      const pre = [...new Set(real.filter((m) => !m.live).map((m) => m.round))].sort((x, y) => x - y);
      const revealAt = {};
      pre.forEach((r, k) => (revealAt[r] = t0 + (k + 1) * P.reveal));
      let cursor = t0 + pre.length * P.reveal + P.lead;
      for (const m of live) {
        m.betOpensAt = cursor;
        m.startsAt = cursor + P.bet;
        m.endsAt = m.startsAt + m.durMs;
        m.bets = {};
        m.settled = false;
        m.results = {};
        cursor = m.endsAt + P.gap;
      }
      if (cls.torneo) shelveCup(cls);
      cls.torneo = { id: 't' + hex(3), startedAt: t0, size, rounds, entrants, matches, revealAt, champion: null, squeezed: plan.params.bet < cfg.torneoBetMs || plan.live < Math.min(3, real.length), overtime: !plan.fits };
      cls.moments = [...(cls.moments || []), ...moments].slice(-MAX_MOMENTS);
      cls.avisoEndsAt = null;
      cls.awards = null;
      cls.rt.torneoEmitted = null;
      gcSnaps(cls);
      scheduleTorneo(cls);
      pushFeed(cls, '¡Empieza la Copa!');
      emitPhase(cls);
      tickTorneo(cls);
      dirty(cls);
    } catch (err) {
      cls.phase = prevPhase;
      cls.avisoEndsAt = prevAviso;
      throw err;
    } finally {
      cls.rt.building = false;
    }
  }


  /* ---------- the timetable: automatic phases ---------- */
  const LABELS = { llegada: 'Llegada', entrenar: 'Entrenar', desafios: 'Desafíos', aviso: 'Últimos 5 min', torneo: 'Copa', premios: 'Premios', libre: 'Modo libre' };
  const phaseIdx = (p) => PHASES.indexOf(p);

  /** A manual change at this moment settles every step whose time has already come: auto must not apply them again
      (it never moves the class backwards). Steps still in the future keep waiting for their time. */
  function markFired(cls) {
    const sc = ensureSchedule(cls), n = now();
    for (const p of TIMED) if (atToday(n, sc.times[p]) <= n) sc.fired[p] = true;
  }
  /** The Copa ran out of clock: settle whatever is left right now and go to the awards. */
  function forceFinishCup(cls) {
    const t = cls.torneo;
    for (const m of t.matches) if (m.live && !m.settled) settleMatch(cls, m);
    if (cls.phase === 'torneo') finishCup(cls);
    cls.rt.torneoEmitted = null;
    tickTorneo(cls);
  }
  function scheduleView(cls) {
    const sc = ensureSchedule(cls), n = now();
    const steps = [{ id: 'llegada', label: LABELS.llegada, at: null, atMs: null }];
    for (const id of TIMED) steps.push({ id, label: LABELS[id], at: sc.times[id], atMs: atToday(n, sc.times[id]) });
    const next = cls.libre ? null : steps.find((x) => x.atMs !== null && x.atMs > n && phaseIdx(x.id) > phaseIdx(cls.phase)) || null;
    return {
      libre: !!cls.libre, auto: sc.auto, times: { ...sc.times }, defaults: { ...DEFAULT_TIMES }, tz: TZ, serverNow: n, nowHM: localParts(n).hm,
      phase: cls.phase, steps, next: next ? { phase: next.id, label: next.label, at: next.at, inMs: next.atMs - n } : null,
    };
  }
  function emitSchedule(cls) {
    emit(cls, 'horario', scheduleView(cls));
    dirty(cls);
  }
  /** Moves the class forward when a step of the timetable has been reached. Cheap: called on every read and every few seconds. */
  function tickSchedule(cls) {
    if (cls.archived || cls.rt.building) return;
    const sc = ensureSchedule(cls), n = now(), lp = localParts(n);
    if (sc.day !== lp.date) {
      sc.day = lp.date;
      sc.fired = {};
      dirty(cls);
    }
    if (cls.libre) {
      // free play has no timetable; only the awards screen of a hand-made Copa goes back to it after a while
      if (cls.phase === 'premios' && n - (cls.phaseAt || 0) > FREE_AFTER_MS) {
        setPhase(cls, 'libre');
        emitSchedule(cls);
      }
      return;
    }
    if (!sc.auto) return;
    const t = cls.torneo;
    if (cls.phase === 'torneo' && t && !t.overtime && n >= atToday(n, sc.times.premios)) forceFinishCup(cls);
    const passed = TIMED.filter((p) => !sc.fired[p] && atToday(n, sc.times[p]) <= n);
    if (!passed.length) return;
    passed.forEach((p) => (sc.fired[p] = true));
    dirty(cls);
    for (const target of passed.slice().reverse()) {
      if (phaseIdx(target) <= phaseIdx(cls.phase)) return;
      if (target === 'torneo') {
        if (cls.torneo || cls.phase === 'torneo') continue;
        startTorneo(cls, { requireFit: true }).then(() => emitSchedule(cls), () => {
          // not enough robots or no time left: the class simply carries on until the awards
          const fallback = passed.filter((p) => p !== 'torneo' && phaseIdx(p) > phaseIdx(cls.phase)).pop();
          if (fallback && !cls.rt.building) setPhase(cls, fallback);
        });
        return;
      }
      if (target === 'premios' && cls.phase === 'torneo') return;
      setPhase(cls, target);
      emitSchedule(cls);
      return;
    }
  }

  /* ---------- public class view ---------- */
  function publicState(cls) {
    const counts = voteCounts(cls);
    const players = Object.values(cls.players).map((p) => publicPlayer(cls, p, counts));
    return {
      code: cls.code,
      createdAt: cls.createdAt,
      serverNow: now(),
      phase: cls.phase,
      avisoEndsAt: cls.avisoEndsAt,
      classExamples: players.reduce((s, p) => s + p.nEx, 0),
      players,
      duels: cls.duels.slice(-40).reverse().map(summarizeDuel),
      feed: cls.feed.slice(-30).reverse(),
      torneo: cls.torneo ? { id: cls.torneo.id, state: torneoView(cls.torneo, now()).state } : null,
      libre: !!cls.libre,
      awards: cls.phase === 'premios' ? cls.awards || (cls.awards = computeAwards(cls)) : cls.phase === 'libre' ? cls.awards || null : null,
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
  route('GET', '/api/hora', () => ({ now: now() }));
  route('GET', '/api/clase', () => ({ code: active().code }));

  // Classes are created by the server itself; nobody can open one through the API.
  route('POST', '/api/clases', () => fail(403, 'La clase se crea sola: entrá a la página y listo.'));

  route('POST', '/api/clase/nueva', async ({ req }) => {
    authTeacher(req);
    const old = active();
    const fresh = createClass();
    activeCode = fresh.code;
    emit(old, 'reset', { code: fresh.code });
    old.rt.timers.forEach(clearTimeout);
    old.rt.timers = [];
    for (const c of old.rt.clients) {
      try {
        c.res.end();
      } catch {
        /* already closed */
      }
    }
    old.rt.clients.clear();
    await store.archive(old);
    return { status: 201, body: { code: fresh.code } };
  });

  route('GET', '/api/clases/:code', ({ params }) => publicState(getClass(params.code)));

  route('POST', '/api/clases/:code/jugadores', ({ params, body }) => {
    const cls = getClass(params.code);
    // a demo ("Hacer una muestra") must never be a player: refuse it even if some client forgets to stay out
    if (body.demo === true || body.muestra === true || (body.robot && (body.robot.demo === true || body.robot.muestra === true))) fail(403, 'La muestra no entra a la clase.');
    if (Object.keys(cls.players).length >= MAX_PLAYERS) fail(409, 'La clase ya está llena.');
    const robot = checkRobot(body.robot);
    robot.name = uniqueName(robot.name, takenNames(cls));
    const t = now();
    let id;
    do id = 'p' + hex(3);
    while (cls.players[id]);
    const p = {
      id, key: hex(16), robot, examples: [], rating: 1000, minRating: 1000, wins: 0, losses: 0, draws: 0, points: START_POINTS,
      voteTo: null, createdAt: t, updatedAt: t, notifications: [], cheers: 0, chMade: 0, chWon: 0, style: null,
      homeCode: pickHomeCode(homeCodesInUse()), progress: null,
    };
    cls.players[id] = p;
    pushFeed(cls, `${robot.name} entró a la clase`);
    emitPlayer(cls, 'joined', p);
    dirty(cls);
    return { status: 201, body: { id, key: p.key, robot, homeCode: p.homeCode } };
  });

  route('PUT', '/api/clases/:code/jugadores/:id', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, params.id, req);
    if (body.demo === true || body.muestra === true) fail(403, 'La muestra no entra a la clase.');
    if (cls.phase === 'torneo') fail(409, 'La Copa ya empezó: tu robot quedó como estaba.');
    const robot = checkRobot(body.robot);
    const ex = Core.validateExamples(body.examples);
    if (!ex.ok) fail(400, ex.error);
    robot.name = uniqueName(robot.name, takenNames(cls, p.id));
    p.robot = robot;
    p.examples = Core.cleanExamples(body.examples);
    if (body.progress !== undefined) storeProgress(p, body.progress);
    p.style = playerStyle(p.robot, p.examples);
    p.updatedAt = now();
    emitPlayer(cls, 'updated', p);
    dirty(cls);
    return { ok: true, robot, nEx: p.examples.length, updatedAt: p.updatedAt };
  });

  /* Only the progress (flags, stickers, league results), without touching the robot: it also works during the Copa. */
  route('PUT', '/api/clases/:code/jugadores/:id/progreso', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, params.id, req);
    storeProgress(p, body.progress);
    dirty(cls);
    return { ok: true, progressAt: p.progressAt };
  });

  /* Home code -> the same player, anywhere: { classCode, id, key, robot, examples, progress, homeCode }. */
  const codeHits = new Map(); // ip -> recent attempt times
  let codeFails = [];
  route('POST', '/api/codigo', ({ req, body }) => {
    const t = now();
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = xff || req.socket.remoteAddress || '?';
    const recent = (codeHits.get(ip) || []).filter((x) => t - x < 60000);
    codeFails = codeFails.filter((x) => t - x < 60000);
    if (recent.length >= cfg.codeRateMax || codeFails.length >= cfg.codeFailMax) fail(429, 'Probaste muchas veces. Esperá un minuto y probá de nuevo.');
    recent.push(t);
    codeHits.set(ip, recent);
    if (codeHits.size > 500) for (const [k, v] of codeHits) if (!v.some((x) => t - x < 60000)) codeHits.delete(k);
    const code = normalizeHomeCode(body.code);
    const hit = code && findByHomeCode(code);
    if (!hit) {
      codeFails.push(t);
      fail(404, 'No encontramos ese código. Fijate que esté bien escrito: son 4 letras y 3 números.');
    }
    const { cls, p } = hit;
    return { classCode: cls.code, id: p.id, key: p.key, robot: p.robot, examples: p.examples, progress: p.progress || null, homeCode: p.homeCode, active: cls.code === activeCode };
  });

  /* Teacher: every robot with its home code (to hand out or copy). */
  route('GET', '/api/clases/:code/codigos', ({ params, req }) => {
    const cls = getClass(params.code);
    authTeacher(req);
    ensureHomeCodes(cls);
    return Object.values(cls.players)
      .sort((a, b) => a.robot.name.localeCompare(b.robot.name, 'es'))
      .map((p) => ({ id: p.id, name: p.robot.name, homeCode: p.homeCode }));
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
    const myBets = {};
    if (cls.torneo) {
      for (const m of cls.torneo.matches) {
        const b = m.live && m.bets[p.id];
        if (b) myBets[m.id] = { pick: b.pick, amount: b.amount, delta: m.settled ? (m.results[p.id] ?? 0) : null };
      }
    }
    return { points: p.points, myBets, myVote: p.voteTo, homeCode: p.homeCode, progress: p.progress || null, updatedAt: p.updatedAt, notifications: p.notifications.slice(-MAX_NOTIFICATIONS).reverse() };
  });

  route('DELETE', '/api/clases/:code/jugadores/:id', ({ params, req }) => {
    const cls = getClass(params.code);
    authTeacher(req);
    const p = cls.players[params.id];
    if (!p) fail(404, 'No encontramos a ese robot en la clase.');
    delete cls.players[p.id];
    for (const q of Object.values(cls.players)) if (q.voteTo === p.id) q.voteTo = null;
    if (cls.torneo) for (const m of cls.torneo.matches) if (m.live && !m.settled) delete m.bets[p.id];
    emit(cls, 'jugador', { kind: 'removed', player: publicPlayer(cls, p) });
    emit(cls, 'voto', { counts: voteCounts(cls) });
    dirty(cls);
    return { ok: true };
  });

  route('PATCH', '/api/clases/:code/jugadores/:id', ({ params, req, body }) => {
    const cls = getClass(params.code);
    authTeacher(req);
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
    authTeacher(req);
    return { ok: true };
  });

  route('GET', '/api/clases/:code/horario', ({ params, req }) => {
    const cls = getClass(params.code);
    authTeacher(req);
    return scheduleView(cls);
  });

  /* Body: { auto?: boolean, times?: { entrenar, desafios, aviso, torneo, premios }, reset?: true }. */
  route('PUT', '/api/clases/:code/horario', ({ params, req, body }) => {
    const cls = getClass(params.code);
    authTeacher(req);
    const sc = ensureSchedule(cls);
    if (body.auto !== undefined && typeof body.auto !== 'boolean') fail(400, 'Automático puede ser sí o no.');
    let times = null;
    if (body.reset === true) times = { ...DEFAULT_TIMES };
    else if (body.times !== undefined) {
      const v = validateTimes(body.times, sc.times);
      if (!v.ok) fail(400, v.error);
      times = v.times;
    }
    if (times) {
      sc.times = times;
      // a step moved into the future will fire again, unless the class is already past it
      const n = now();
      for (const p of TIMED) if (atToday(n, times[p]) > n && phaseIdx(p) > phaseIdx(cls.phase)) delete sc.fired[p];
      if (cls.phase === 'aviso' && sc.auto) {
        const due = atToday(n, times.torneo);
        if (due > n) cls.avisoEndsAt = due;
        emitPhase(cls);
      }
    }
    if (body.auto !== undefined) {
      if (body.auto && !sc.auto) {
        // resuming: whatever happened while paused is not replayed step by step; only the step that is due now applies
        const n = now();
        for (const p of TIMED) if (atToday(n, sc.times[p]) <= n && phaseIdx(p) <= phaseIdx(cls.phase)) sc.fired[p] = true;
      }
      sc.auto = body.auto;
    }
    dirty(cls);
    tickSchedule(cls);
    emitSchedule(cls);
    return scheduleView(cls);
  });

  route('POST', '/api/clases/:code/fase', async ({ params, req, body }) => {
    const cls = getClass(params.code);
    authTeacher(req);
    if (!PHASES.includes(body.phase)) fail(400, 'Esa fase no existe.');
    if (body.phase === 'torneo') {
      if (cls.phase !== 'torneo') await startTorneo(cls);
    } else if (cls.phase === 'torneo' && cls.torneo && !cls.torneo.matches[cls.torneo.matches.length - 1].settled) {
      fail(409, 'La Copa está en juego. Esperá a que termine.');
    } else if (body.phase === 'libre') {
      if (cls.phase !== 'libre') setPhase(cls, 'libre');
    } else {
      // back to the timetable for a new class: the old Copa goes on the shelf, nothing else is touched
      if (cls.libre) {
        if (cls.torneo && cls.torneo.champion) shelveCup(cls);
        cls.libre = false;
      }
      setPhase(cls, body.phase);
    }
    markFired(cls);
    emitSchedule(cls);
    return { phase: cls.phase, avisoEndsAt: cls.avisoEndsAt };
  });

  route('POST', '/api/clases/:code/torneo', async ({ params, req }) => {
    const cls = getClass(params.code);
    authTeacher(req);
    await startTorneo(cls);
    markFired(cls);
    emitSchedule(cls);
    return { status: 201, body: { torneo: torneoView(cls.torneo, now()) } };
  });

  route('GET', '/api/clases/:code/torneo', ({ params }) => {
    const cls = getClass(params.code);
    if (!cls.torneo) fail(404, 'Todavía no hay una Copa.');
    return torneoView(cls.torneo, now());
  });

  route('GET', '/api/clases/:code/torneo/partido/:id', ({ params }) => {
    const cls = getClass(params.code);
    if (!cls.torneo) fail(404, 'Todavía no hay una Copa.');
    const n = now();
    const view = torneoView(cls.torneo, n);
    const mv = view.matches.find((x) => x.id === params.id);
    const m = cls.torneo.matches.find((x) => x.id === params.id);
    if (!m || !mv) fail(404, 'Ese partido no existe.');
    const canSee = !m.bye && mv.state !== 'oculto' && mv.state !== 'proximo' && mv.state !== 'apuestas' && (!m.live || n >= m.startsAt);
    return { match: mv, recording: canSee ? matchRecording(cls, m) : null, serverNow: n };
  });

  route('POST', '/api/clases/:code/desafios', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const from = authPlayer(cls, body.from, req);
    const to = typeof body.to === 'string' ? cls.players[body.to] : undefined;
    if (!to) fail(404, 'Ese robot ya no está en la clase.');
    if (cls.phase === 'torneo') fail(409, 'Durante la Copa no se puede desafiar. ¡Mirá los partidos!');
    if (cls.phase === 'llegada' || cls.phase === 'entrenar') fail(409, 'Todavía no se abrieron los desafíos. ¡Seguí entrenando!');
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
    from.minRating = Math.min(from.minRating ?? 1000, from.rating);
    to.minRating = Math.min(to.minRating ?? 1000, to.rating);
    from.chMade = (from.chMade || 0) + 1;
    if (rec.winner === 0) (from.wins++, to.losses++, from.chWon = (from.chWon || 0) + 1);
    else if (rec.winner === 1) (to.wins++, from.losses++);
    else (from.draws++, to.draws++);
    const verdict = rec.winner === 1 ? '¡ganaste!' : rec.winner === 0 ? 'perdiste' : 'empataron';
    notify(to, `${from.robot.name} desafió a tu robot: ${verdict}`, duel.id, null, { kind: 'desafio', from: from.id, fromName: from.robot.name, result: rec.winner === 1 ? 'ganaste' : rec.winner === 0 ? 'perdiste' : 'empate' });
    pushFeed(cls, duelFeedText(rec));
    funnyMoments(rec, [from.id, to.id], [from.robot, to.robot]).forEach((x) => cls.moments.push(x));
    if (cls.moments.length > MAX_MOMENTS) cls.moments.splice(0, cls.moments.length - MAX_MOMENTS);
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

  route('POST', '/api/clases/:code/apuestas', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, body.player, req);
    const n = now();
    const t = cls.torneo;
    if (!t) fail(409, 'Todavía no hay partidos para apostar.');
    const m = t.matches.find((x) => x.id === body.match);
    if (!m || !m.live) fail(404, 'En ese partido no se apuesta.');
    if (n < m.betOpensAt) fail(409, 'Las apuestas todavía no abrieron.');
    if (n >= m.startsAt) fail(409, 'Las apuestas ya cerraron.');
    if (body.pick !== 'a' && body.pick !== 'b') fail(400, 'Elegí a cuál robot le apostás.');
    if (!BET_AMOUNTS.includes(body.amount)) fail(400, 'Podés apostar 10, 25 o 50 puntos.');
    if (body.amount > p.points) fail(400, 'No te alcanzan los puntos para esa apuesta.');
    m.bets[p.id] = { pick: body.pick, amount: body.amount };
    emit(cls, 'apuestas', { match: m.id, bets: betTotals(m) });
    dirty(cls);
    return { ok: true, points: p.points, myBet: { match: m.id, ...m.bets[p.id] } };
  });

  route('POST', '/api/clases/:code/porras', ({ params, req, body }) => {
    const cls = getClass(params.code);
    const p = authPlayer(cls, body.player, req);
    if (!PORRAS.includes(body.kind)) fail(400, 'Esa porra no existe.');
    const t = now();
    const last = cls.rt.lastPorra.get(p.id);
    if (last !== undefined && t - last < cfg.porraCooldownMs) fail(429, '¡Más despacio, campeón!');
    cls.rt.lastPorra.set(p.id, t);
    p.cheers = (p.cheers || 0) + 1;
    emit(cls, 'porra', { kind: body.kind, robot: p.robot.name, player: p.id });
    dirty(cls);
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

  /** The client's own progress blob: any plain JSON object up to 32 KB (the server never looks inside). */
  function storeProgress(p, progress) {
    if (progress === null) return void (p.progress = null);
    if (!progress || typeof progress !== 'object' || Array.isArray(progress) || Object.getPrototypeOf(progress) !== Object.prototype) fail(400, 'El progreso no se entiende.');
    if (JSON.stringify(progress).length > MAX_PROGRESS) fail(413, 'El progreso es demasiado grande.');
    p.progress = progress;
    p.progressAt = now();
  }

  function checkRobot(robot) {
    const v = Core.validateRobot(robot);
    if (!v.ok) fail(400, v.error);
    const clean = Core.cleanRobot(robot);
    if (isRudeName(clean.name)) fail(400, 'Elegí otro nombre.');
    return clean;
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
  const ticker = cfg.scheduleTickMs > 0 ? setInterval(() => {
    try {
      tickSchedule(active());
    } catch (err) {
      if (!cfg.quiet) console.error('schedule tick:', err);
    }
  }, cfg.scheduleTickMs) : null;
  ticker?.unref();

  return {
    server,
    store,
    config: cfg,
    activeCode: () => activeCode,
    /** Runs one timetable check on the active class now (the server does it every few seconds). */
    tickSchedule: () => tickSchedule(active()),
    listen(port, host = '0.0.0.0') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolve(server.address().port));
      });
    },
    async close() {
      clearInterval(pinger);
      if (ticker) clearInterval(ticker);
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
