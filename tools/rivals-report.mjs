// Prints the machine-rival pairings (winner, round wins, rounds ended by the clock) and what each rival loses to.
// Usage: node tools/rivals-report.mjs
import Core from '../server/core-bridge.mjs';

const all = [...Core.RIVALS, ...(Core.RIVALS2 || [])];
const rows = [];
let clock = 0, rounds = 0;
for (const a of all) for (const b of all) {
  if (a === b) continue;
  const m = Core.runDuel(Core.rivalEntry(a), Core.rivalEntry(b));
  const ended = m.rounds.filter((r) => r.cause === 'tiempo').length;
  clock += ended;
  rounds += m.rounds.length;
  rows.push({ a: a.id, b: b.id, winner: m.winner, wins: m.wins.join('-'), clock: ended });
}
for (const r of rows) console.log(`${r.a.padEnd(9)} vs ${r.b.padEnd(9)} ${r.winner === 0 ? r.a : r.winner === 1 ? r.b : 'empate'}  ${r.wins}  clock:${r.clock}`);
console.log(`rounds ended on the clock: ${clock}/${rounds} (${((100 * clock) / rounds).toFixed(0)} %)`);
for (const x of all) {
  const beaters = rows.filter((r) => (r.a === x.id && r.winner === 1) || (r.b === x.id && r.winner === 0)).map((r) => (r.a === x.id ? r.b : r.a));
  console.log(`${x.id} loses to: ${[...new Set(beaters)].join(', ') || 'NOBODY'}`);
}
