// Pure game rules for the class server: Elo, bets, feed texts, public views.
import Core, { NAME_MAX } from './core-bridge.mjs';

export const START_POINTS = 100;
export const BET_AMOUNTS = [10, 25, 50];
export const MAX_PAYOUT_FACTOR = 3;

/** Elo with K=32. score is the result of player A: 1 win, 0.5 draw, 0 loss. */
export function elo(ra, rb, score, K = 32) {
  const ea = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  const delta = K * (score - ea);
  return [ra + delta, rb - delta];
}

/** Appends " 2", " 3"... until the name is free (case-insensitive). `taken` holds lowercase names. */
export function uniqueName(name, taken) {
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; n < 1000; n++) {
    const suffix = ' ' + n;
    const cand = name.slice(0, NAME_MAX - suffix.length).trimEnd() + suffix;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
  return name;
}

const CAUSE_PHRASE = {
  empujado: 'sacándolo del ring',
  afuera: 'sacándolo del ring',
  ole: 'con un olé',
  solo: 'porque se cayó solo',
  tiempo: 'por tiempo',
};

/** Cause of the round that decided the duel (the last one won by the duel winner). */
export function decisiveCause(rec) {
  const rounds = rec.rounds;
  for (let i = rounds.length - 1; i >= 0; i--) {
    if (rec.winner >= 0 && rounds[i].winner === rec.winner) return rounds[i].cause;
  }
  return rounds.length ? rounds[rounds.length - 1].cause : 'tiempo';
}

/** Up to three short, kid-friendly highlights of a duel. */
export function funnyLines(rec) {
  const out = [];
  const add = (s) => {
    if (out.length < 3 && !out.includes(s)) out.push(s);
  };
  const [na, nb] = rec.names;
  for (const r of rec.rounds) {
    for (const ev of r.events) {
      if (ev.type === 'fall' && ev.cause === 'solo') add(`${rec.names[ev.who]} se cayó solo`);
      if (ev.type === 'fall' && ev.cause === 'ole') add(`${rec.names[ev.who]} cayó con un olé`);
    }
  }
  for (const r of rec.rounds) {
    for (const ev of r.events) {
      if (ev.type === 'lift') add(`${rec.names[ev.who]} levantó a ${rec.names[1 - ev.who]} con la pala`);
      if (ev.type === 'grab') add(`${rec.names[ev.who]} agarró a ${rec.names[1 - ev.who]} con la pinza`);
      if (ev.type === 'burst') add(`¡Embestida de ${rec.names[ev.who]}!`);
    }
  }
  if (rec.rounds.some((r) => r.cause !== 'tiempo' && r.t < 6)) add('Una ronda relámpago');
  if (rec.rounds.length === 3 && rec.wins[0] + rec.wins[1] >= 2 && Math.abs(rec.wins[0] - rec.wins[1]) === 1) add(`Duelo parejo entre ${na} y ${nb}`);
  return out;
}

export function duelFeedText(rec) {
  const [na, nb] = rec.names;
  if (rec.winner < 0) return `${na} y ${nb} empataron`;
  const w = rec.names[rec.winner], l = rec.names[1 - rec.winner];
  const phrase = CAUSE_PHRASE[decisiveCause(rec)] || '';
  return `${w} le ganó a ${l}${phrase ? ' ' + phrase : ''}`;
}

export function summarizeDuel(d) {
  return { id: d.id, a: d.a, b: d.b, names: d.names, winner: d.winner, wins: d.wins, cause: d.cause, funny: d.funny, at: d.at };
}

export function voteCounts(cls) {
  const counts = {};
  for (const p of Object.values(cls.players)) if (p.voteTo && cls.players[p.voteTo]) counts[p.voteTo] = (counts[p.voteTo] || 0) + 1;
  return counts;
}

export function publicPlayer(cls, p, counts = voteCounts(cls)) {
  return {
    id: p.id,
    robot: p.robot,
    nEx: p.examples.length,
    rating: Math.round(p.rating),
    wins: p.wins,
    losses: p.losses,
    draws: p.draws,
    votes: counts[p.id] || 0,
    updatedAt: p.updatedAt,
    online: (cls.rt.online.get(p.id) || 0) > 0,
    style: p.style || null,
  };
}

export function betTotals(m) {
  const t = { a: 0, b: 0, count: 0 };
  for (const b of Object.values(m.bets)) {
    t[b.pick] += b.amount;
    t.count++;
  }
  return t;
}

/**
 * Settles the bets of a finished live match. Winners get a share of the pot (capped at 3x their bet),
 * losers lose the amount, a draw refunds everybody. Returns {playerId: pointsDelta}.
 */
export function settleBets(f, players) {
  const result = {};
  const totals = betTotals(f);
  const pot = totals.a + totals.b;
  const side = f.winnerSide;
  const winSide = side ? totals[side] : 0;
  for (const [id, bet] of Object.entries(f.bets)) {
    const p = players[id];
    if (!p) continue;
    let delta = 0;
    if (side && bet.pick === side) {
      delta = winSide > 0 ? Math.min(Math.round(bet.amount * (pot / winSide) - bet.amount), MAX_PAYOUT_FACTOR * bet.amount) : 0;
    } else if (side) {
      delta = -Math.min(bet.amount, p.points);
    }
    p.points += delta;
    result[id] = delta;
  }
  return result;
}

/* ---------- names ---------- */
const RUDE_EXACT = new Set(['puto', 'puta', 'putos', 'putas', 'pija', 'pijas', 'pito', 'culo', 'culos', 'pedo', 'chota', 'choto', 'verga', 'pene', 'vagina', 'teta', 'tetas', 'sexo', 'nazi', 'hitler', 'cagon', 'cagar', 'gil', 'paja', 'orto', 'zorra', 'zorro', 'mrd', 'hdp', 'ptm', 'ctm', 'lpm', 'pete', 'coger', 'cogi', 'cojo']);
const RUDE_PREFIX = ['boludo', 'boluda', 'pelotud', 'mierd', 'carajo', 'concha', 'forro', 'idiot', 'imbecil', 'estupid', 'cagad', 'sorete', 'trolo', 'trola', 'maricon', 'marica', 'garch', 'cogid', 'mogolic', 'retrasad', 'subnormal', 'tarad', 'pajer', 'putit', 'putea', 'puton', 'putaz', 'hijoput', 'hijodeput'];
const RUDE_SQUISHED = ['pelotud', 'mierda', 'hijodeput', 'hijoput', 'carajo', 'conchudo', 'boludo'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

/** True when a robot name looks like a Spanish insult or obscenity. Works on words so "computadora" stays fine. */
export function isRudeName(name) {
  const plain = String(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[013457@$!]/g, (c) => LEET[c]);
  const tokens = plain.split(/[^a-z]+/).filter(Boolean);
  const squished = tokens.join('').replace(/(.)\1+/g, '$1');
  if (tokens.some((t) => RUDE_EXACT.has(t) || RUDE_EXACT.has(t.replace(/(.)\1+/g, '$1')) || RUDE_PREFIX.some((p) => t.startsWith(p)))) return true;
  return RUDE_SQUISHED.some((w) => squished.includes(w));
}

/** Top style id of a brain ('embestidor', ...) or null for an empty brain. */
export function playerStyle(robot, examples) {
  if (!examples.length) return null;
  const per = Core.personality(Core.trainModel(examples, robot.sensores), robot.herramienta);
  if (!per) return null;
  let best = null;
  for (const k in per) if (!best || per[k] > per[best]) best = k;
  return best;
}

/* ---------- tournament ---------- */
/** Standard seed placement: 1 meets the weakest, the top seeds get the byes. */
export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}
export function bracketSize(n) {
  let size = 2;
  while (size < n) size *= 2;
  return size;
}

export const ROUND_NAMES = { 2: 'Final', 4: 'Semifinal', 8: 'Cuartos', 16: 'Octavos', 32: 'Dieciseisavos' };

/** Funny moments of a recording: an olé (credited to the dodger) or a robot that fell by itself. */
export function funnyMoments(rec, ids, looks = [null, null]) {
  const out = [];
  for (const r of rec.rounds) {
    for (const ev of r.events) {
      if (ev.type !== 'fall') continue;
      const who = ev.who, other = 1 - who;
      if (ev.cause === 'ole') out.push({ kind: 'ole', player: ids[other], name: rec.names[other], look: looks[other], text: `${rec.names[other]} esquivó con un olé y ${rec.names[who]} pasó de largo` });
      else if (ev.cause === 'solo') out.push({ kind: 'solo', player: ids[who], name: rec.names[who], look: looks[who], text: `${rec.names[who]} se cayó solito` });
    }
  }
  return out.slice(0, 2);
}

/** What a client may see of the cup at time `now`: nothing of a live match before its end, nothing of a round before its reveal. */
export function torneoView(t, now) {
  if (!t) return null;
  const byId = new Map(t.matches.map((m) => [m.id, m]));
  const feeder = (m, k) => byId.get(`r${m.round - 1}m${m.idx * 2 + k}`);
  const resultVisible = (m) => (m.bye ? true : m.live ? now >= m.endsAt : now >= (t.revealAt[m.round] ?? Infinity));
  const partsVisible = (m) => m.round === 0 || (resultVisible(feeder(m, 0)) && resultVisible(feeder(m, 1)));
  const matches = t.matches.map((m) => {
    const pv = partsVisible(m), rv = pv && resultVisible(m);
    let state;
    if (m.bye) state = 'bye';
    else if (!pv) state = 'oculto';
    else if (m.live) state = now < m.betOpensAt ? 'proximo' : now < m.startsAt ? 'apuestas' : now < m.endsAt ? 'jugando' : 'terminado';
    else state = rv ? 'terminado' : 'proximo';
    const o = { id: m.id, round: m.round, idx: m.idx, live: m.live, bye: m.bye, state, a: pv ? m.a : null, b: pv ? m.b : null };
    if (m.live) {
      o.betOpensAt = m.betOpensAt;
      o.startsAt = m.startsAt;
      o.endsAt = m.endsAt;
      if (state === 'apuestas' || state === 'jugando' || state === 'terminado') o.bets = betTotals(m);
    }
    if (rv) (o.winner = m.winner, o.wins = m.wins, o.cause = m.cause);
    return o;
  });
  const final = matches[matches.length - 1];
  const done = final.state === 'terminado';
  return {
    id: t.id, startedAt: t.startedAt, serverNow: now, size: t.size, rounds: t.rounds, players: t.entrants, matches,
    champion: done ? final.winner : null, state: done ? 'terminado' : 'en curso',
  };
}

/** The six awards, from what really happened in the class. */
export function computeAwards(cls) {
  const players = Object.values(cls.players);
  const t = cls.torneo;
  const card = (p, text) => (p ? { player: p.id, name: p.robot.name, robot: p.robot, text } : null);
  const out = { campeon: null, mejorDiseno: null, masMejoro: null, estratega: null, graciosa: null, alentador: null };
  if (t && t.champion) {
    const e = t.entrants[t.champion];
    const p = cls.players[t.champion];
    out.campeon = { player: t.champion, name: p ? p.robot.name : e.name, robot: p ? p.robot : e.look, text: 'Ganó la Copa' };
  }
  const counts = voteCounts(cls);
  const byName = (a, b) => a.robot.name.localeCompare(b.robot.name, 'es');
  const best = (list, score) => list.slice().sort((a, b) => score(b) - score(a) || byName(a, b))[0];
  const voted = players.filter((p) => counts[p.id] > 0);
  if (voted.length) {
    const p = best(voted, (x) => counts[x.id]);
    out.mejorDiseno = card(p, counts[p.id] === 1 ? 'Un voto de sus compañeros' : `${counts[p.id]} votos de sus compañeros`);
  }
  const rise = (p) => p.rating - (p.minRating ?? 1000);
  const risers = players.filter((p) => rise(p) >= 1);
  if (risers.length) {
    const p = best(risers, rise);
    out.masMejoro = card(p, `Subió ${Math.round(rise(p))} puntos desde su peor momento`);
  }
  const strat = players.filter((p) => (p.chMade || 0) >= 3);
  if (strat.length) {
    const rate = (p) => (p.chWon || 0) / p.chMade;
    const p = strat.slice().sort((a, b) => rate(b) - rate(a) || a.examples.length - b.examples.length || byName(a, b))[0];
    out.estratega = card(p, `Ganó ${p.chWon || 0} de ${p.chMade} desafíos con ${p.examples.length} jugadas`);
  }
  const moments = cls.moments || [];
  const fun = moments.find((m) => m.kind === 'ole') || moments[0];
  if (fun) {
    const p = cls.players[fun.player];
    out.graciosa = { player: fun.player, name: p ? p.robot.name : fun.name, robot: p ? p.robot : fun.look, text: fun.text };
  }
  const cheering = players.filter((p) => (p.cheers || 0) > 0);
  if (cheering.length) {
    const p = best(cheering, (x) => x.cheers);
    out.alentador = card(p, `Mandó ${p.cheers} porras a la clase`);
  }
  return out;
}
