// Liga 2 ("Liga de campeones"): four tougher machine rivals that can still be beaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Core } from './helpers.mjs';

const FI = Core.FI;
const spec0 = { traccion: 'ruedas', herramienta: 'pala', bateria: 'chica', sensores: ['ultra', 'linea'] };
const brain = (n, seed, pick, spec = spec0) => {
  const rng = Core.rngFrom(seed), ex = [];
  for (let i = 0; i < n; i++) { const s = Core.makeSituation(rng); ex.push({ id: i + 1, f: s.f, a: pick(s.f) }); }
  return Core.brainEntry({ name: 'Peque', ...spec, body: '#ffffff', accent: '#000000', face: 'feliz', calco: 'ninguno', accesorio: 'ninguno' }, ex);
};
const POLICIES = {
  empujar: () => 'empujar',
  espera: (f) => (f[FI.borde] < 0.15 ? 'centro' : 'esperar'),
  borde: (f) => (f[FI.borde] < 0.2 ? 'centro' : f[FI.dist] < 0.4 ? 'empujar' : 'esperar'),
  bate: (f) => (f[FI.borde] < 0.15 ? 'centro' : f[FI.dist] < 0.12 && f[FI.ang] < 0.2 && f[FI.bat] > 0.4 ? 'empujar' : f[FI.tiempo] < 0.25 && f[FI.dist] < 0.5 ? 'empujar' : 'esperar'),
};
const SPECS = { chica: spec0, orugas: { ...spec0, traccion: 'orugas' }, grande: { ...spec0, bateria: 'grande' }, ogr: { ...spec0, traccion: 'orugas', herramienta: 'paragolpes' } };

test('Liga 2: four valid, uniquely named rivals with their own brains', () => {
  assert.equal(Core.RIVALS2.length, 4);
  const ids = new Set([Core.SPARRING, ...Core.RIVALS, ...Core.RIVALS2].map((r) => r.id));
  assert.equal(ids.size, 9);
  for (const r of Core.RIVALS2) {
    assert.ok(Core.validateRobot({ ...r.look, ...r.spec, name: r.name }).ok, r.id + ' is a legal robot');
    assert.ok(Core.validateExamples(r.examples.map((e) => ({ id: e.id, f: e.f, a: e.a }))).ok, r.id + ' has legal examples');
    assert.ok(r.examples.length >= 12 && r.examples.length <= Core.BUDGET, r.id + ' example count');
    assert.equal(r.league, 2);
  }
});

test('Liga 2: tougher than Liga 1 against the machine rivals (both sides), and every one can be beaten', () => {
  let l2wins = 0, l1wins = 0, n1 = 0;
  const duel = (a, b) => Core.runDuel(Core.rivalEntry(a), Core.rivalEntry(b));
  for (const x of Core.RIVALS) for (const y of Core.RIVALS) if (x !== y) { n1++; if (duel(x, y).winner === 0) l1wins++; }
  for (const r of Core.RIVALS2) {
    let w = 0;
    for (const x of Core.RIVALS) { if (duel(r, x).winner === 0) w++; if (duel(x, r).winner === 1) w++; }
    assert.ok(w >= 4, `${r.id} wins ${w}/8 against Liga 1`);
    l2wins += w;
  }
  assert.ok(l2wins / 32 > l1wins / n1, `Liga 2 wins ${l2wins}/32 against Liga 1, Liga 1 among itself ${l1wins}/${n1}`);
  // beatable: a Liga 1 rival or a student-like brain beats each one in at least 2 of 3 tries
  for (const r of Core.RIVALS2) {
    let best = 0, by = '';
    for (const x of Core.RIVALS) {
      const w = [0, 1].filter((side) => (side ? duel(x, r).winner === 0 : duel(r, x).winner === 1)).length;
      if (w > best) (best = w, by = x.id);
    }
    for (const [pn, pf] of Object.entries(POLICIES)) for (const [sn, sp] of Object.entries(SPECS)) {
      let w = 0;
      for (let seed = 1; seed <= 3; seed++) if (Core.runDuel(brain(12, seed, pf, sp), Core.rivalEntry(r)).winner === 0) w++;
      if (w > best) (best = w, by = `${pn}/${sn}`);
    }
    assert.ok(best >= 2, `${r.id} cannot be beaten (best ${best} by ${by})`);
  }
});

test('Liga 2: a newbie robot that only pushes loses to every champion', () => {
  for (const r of Core.RIVALS2) {
    const m = Core.runDuel(brain(5, 1, POLICIES.empujar), Core.rivalEntry(r));
    assert.notEqual(m.winner, 0, r.id + ' beat the push-only robot');
  }
});
