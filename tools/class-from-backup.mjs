// Builds a class file in the OLD format (phase premios, no home codes, no libre flag) from a public-state backup
// (backups/clase-*.json: { state, brains, torneo, horario }), so the migration can be checked on real data.
// Usage: node tools/class-from-backup.mjs <backup.json> <DATA_DIR>
// The keys are new random ones and the votes are re-created to match each robot's vote count (the backup has counts only).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [src, dataDir] = process.argv.slice(2);
if (!src || !dataDir) {
  console.error('Usage: node tools/class-from-backup.mjs <backup.json> <DATA_DIR>');
  process.exit(1);
}
const b = JSON.parse(fs.readFileSync(src, 'utf8'));
const s = b.state;
const snaps = {};
const snap = (id) => {
  const data = { robot: b.brains[id].robot, examples: b.brains[id].examples };
  const ref = crypto.createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 16);
  snaps[ref] = data;
  return ref;
};

const players = {};
for (const p of s.players) {
  const br = b.brains[p.id];
  players[p.id] = {
    id: p.id, key: crypto.randomBytes(16).toString('hex'), robot: br.robot, examples: br.examples, rating: p.rating, minRating: Math.min(1000, p.rating),
    wins: p.wins, losses: p.losses, draws: p.draws, points: 100, voteTo: null, createdAt: s.createdAt, updatedAt: p.updatedAt, notifications: [],
    cheers: 0, chMade: 0, chWon: 0, style: p.style,
  };
}
// votes: hand each robot its number of votes from robots that have not voted yet
const voters = Object.keys(players);
for (const p of s.players) {
  for (let i = 0; i < p.votes; i++) {
    const v = voters.find((id) => id !== p.id && !players[id].voteTo);
    if (v) players[v].voteTo = p.id;
  }
}
const duels = s.duels.slice().reverse().map((d) => ({ ...d, refs: [snap(d.a), snap(d.b)], causes: [] }));

let torneo = null;
if (b.torneo && b.torneo.matches) {
  const t = b.torneo;
  const revealAt = {};
  for (let r = 0; r < t.rounds; r++) revealAt[r] = t.startedAt;
  torneo = {
    id: t.id, startedAt: t.startedAt, size: t.size, rounds: t.rounds, entrants: t.players, revealAt, champion: t.champion,
    matches: t.matches.map((m) => ({
      id: m.id, round: m.round, idx: m.idx, a: m.a, b: m.b, bye: m.bye, live: m.live, winner: m.winner, wins: m.wins || [0, 0], cause: m.cause,
      ...(m.bye ? {} : { refs: [snap(m.a), snap(m.b)], durMs: 20000 }),
      ...(m.live ? { betOpensAt: m.betOpensAt, startsAt: m.startsAt, endsAt: m.endsAt, bets: {}, settled: true, results: {}, winnerSide: m.winner === m.a ? 'a' : 'b' } : {}),
    })),
  };
}

const cls = {
  code: s.code, createdAt: s.createdAt, touchedAt: Date.now(), phase: 'premios', avisoEndsAt: null, players, duels, snaps, torneo,
  feed: s.feed.slice().reverse(), moments: [], awards: s.awards, schedule: { auto: b.horario.auto, times: b.horario.times, day: null, fired: {} },
};
fs.mkdirSync(path.join(dataDir, 'clases'), { recursive: true });
const file = path.join(dataDir, 'clases', s.code + '.json');
fs.writeFileSync(file, JSON.stringify(cls));
console.log(`${file}: ${Object.keys(players).length} robots, ${Object.values(players).reduce((n, p) => n + p.examples.length, 0)} examples, ${duels.length} duels`);
