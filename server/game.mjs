// Pure game rules for the class server: Elo, bets, feed texts, public views.
import { NAME_MAX } from './core-bridge.mjs';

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
  };
}

export function finalState(f, now) {
  return now < f.startsAt ? 'apuestas' : now < f.endsAt ? 'jugando' : 'terminada';
}

export function betTotals(f) {
  const t = { a: 0, b: 0, count: 0 };
  for (const b of Object.values(f.bets)) {
    t[b.pick] += b.amount;
    t.count++;
  }
  return t;
}

export function publicFinal(f, now) {
  if (!f) return null;
  const state = finalState(f, now);
  const o = { id: f.id, a: f.a, b: f.b, names: f.names, state, startsAt: f.startsAt, endsAt: f.endsAt, bets: betTotals(f) };
  if (state === 'terminada') o.winner = f.winner;
  return o;
}

/**
 * Settles the bets of a finished final. Winners get a share of the pot (capped at 3x their bet),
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
