import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Core } from './helpers.mjs';

const SPEC = (bateria, herramienta = 'pala') => ({ traccion: 'ruedas', herramienta, bateria, sensores: ['ultra', 'linea'] });
const forced = (spec, action) => ({ spec, name: 'x', look: spec, model: { predict: () => ({ action, conf: 1, neighbors: [], votes: {} }) } });

/* Two equal robots pushing head to head, started at t = -100 so the 15 s round clock does not end the test.
   Returns the second at which robot 0 is empty. */
function secondsToEmpty(bateria) {
  const spec = SPEC(bateria);
  const m = new Core.Match(forced(spec, 'empujar'), forced(spec, 'empujar'), { start: { t: -100, bots: [{ x: -10, y: 0, h: 0, bat: 1 }, { x: 10, y: 0, h: Math.PI, bat: 1 }] } });
  for (let i = 0; i < 100 * 60 && !m.roundOver; i++) {
    m.step(1 / 60);
    if (m.bots[0].bat < 0.02) return m.t + 100;
  }
  return Infinity;
}

test('battery: nonstop pushing empties a small battery in ~8-9 s and a big one in ~14 s (rounds last 15 s)', () => {
  const chica = secondsToEmpty('chica'), grande = secondsToEmpty('grande');
  assert.ok(chica > 7.5 && chica < 10, 'chica ' + chica);
  assert.ok(grande > 12.5 && grande < 16, 'grande ' + grande);
  assert.ok(grande > chica * 1.5, 'the big battery lasts clearly longer');
});

test('battery: idle is almost free, driving is cheap, tools take a big chunk, the charge the most', () => {
  const run = (action, bateria, seconds, herramienta, start) => {
    const spec = SPEC(bateria, herramienta);
    const far = [{ x: -30, y: 0, h: 0, bat: 1 }, { x: 30, y: 0, h: Math.PI, bat: 1 }];
    const m = new Core.Match(forced(spec, action), forced(SPEC('grande'), 'esperar'), { start: { t: -100, bots: start || far } });
    for (let i = 0; i < seconds * 60 && !m.roundOver; i++) m.step(1 / 60);
    return m;
  };
  const idle = run('esperar', 'chica', 15);
  assert.ok(1 - idle.bots[0].bat < 0.2, 'idle 15 s costs ' + (1 - idle.bots[0].bat));
  const drive = run('centro', 'chica', 3, 'pala', [{ x: 40, y: 0, h: Math.PI, bat: 1 }, { x: -30, y: 0, h: 0, bat: 1 }]);
  const driveCost = 1 - drive.bots[0].bat;
  assert.ok(driveCost > 0.02 && driveCost < 0.14, 'driving 3 s costs ' + driveCost);
  const near = [{ x: -14, y: 0, h: 0, bat: 1 }, { x: 14, y: 0, h: Math.PI, bat: 1 }];
  const burst = run('herramienta', 'chica', 0.4, 'paragolpes', near);
  assert.ok(burst.events.some((e) => e.type === 'burst'));
  assert.ok(1 - burst.bots[0].bat > 0.3, 'one embestida costs ' + (1 - burst.bots[0].bat));
  const lift = run('herramienta', 'chica', 1, 'pala', [{ x: -9.5, y: 0, h: 0, bat: 1 }, { x: 9.5, y: 0, h: Math.PI, bat: 1 }]);
  assert.ok(lift.events.some((e) => e.type === 'lift'));
  assert.ok(1 - lift.bots[0].bat > 0.18 && 1 - lift.bots[0].bat < 0.4, 'a pala lift costs ' + (1 - lift.bots[0].bat));
  const big = run('herramienta', 'grande', 0.4, 'paragolpes', near);
  assert.ok(Math.abs((1 - big.bots[0].bat) / (1 - burst.bots[0].bat) - Core.BATTERY.cap.grande) < 0.05, 'the big battery pays 0.6 of the small one');
});

test('battery: below 20 % the robot is slow and weak, at 0 it barely moves', () => {
  assert.ok(Core.batPower(1) > 0.99);
  assert.ok(Core.batPower(0.2) > 0.8 && Core.batPower(0.2) < 0.9);
  assert.ok(Core.batPower(0.1) < 0.5);
  assert.ok(Core.batPower(0) < 0.08);
  const dist = (bat) => {
    const m = new Core.Match(forced(SPEC('chica'), 'empujar'), forced(SPEC('chica'), 'esperar'), { start: { t: 0, bots: [{ x: -30, y: 0, h: 0, bat }, { x: 30, y: 30, h: 0, bat: 1 }] } });
    for (let i = 0; i < 120; i++) m.step(1 / 60);
    return m.bots[0].x + 30;
  };
  const full = dist(1), low = dist(0.1), dead = dist(0);
  assert.ok(low < full * 0.6, `low ${low.toFixed(1)} vs full ${full.toFixed(1)}`);
  assert.ok(dead < full * 0.15, `dead ${dead.toFixed(1)}`);
});

test('battery: low and empty are announced once; every round starts full except round 3, which starts at half', () => {
  const spec = SPEC('chica');
  const m = new Core.Match(forced(spec, 'empujar'), forced(spec, 'empujar'), { start: { t: -100, bots: [{ x: -10, y: 0, h: 0, bat: 1 }, { x: 10, y: 0, h: Math.PI, bat: 1 }] } });
  for (let i = 0; i < 40 * 60 && !m.roundOver; i++) m.step(1 / 60);
  assert.equal(m.events.filter((e) => e.type === 'lowbat' && e.who === 0).length, 1);
  assert.equal(m.events.filter((e) => e.type === 'nobat' && e.who === 0).length, 1);
  // an exhausted robot does not carry its empty battery into the next round
  const m2 = new Core.Match(forced(spec, 'esperar'), forced(spec, 'esperar'));
  assert.deepEqual(m2.bots.map((b) => b.bat), [1, 1]);
  m2.bots[0].bat = 0.01;
  m2.finishRound(0, 'afuera');
  m2.nextRound();
  assert.deepEqual(m2.bots.map((b) => b.bat), [1, 1], 'round 2 starts full');
  m2.finishRound(1, 'afuera');
  assert.equal(m2.over, false);
  m2.nextRound();
  assert.equal(m2.round, 2);
  assert.deepEqual(m2.bots.map((b) => b.bat), [0.5, 0.5], 'round 3: ¡media pila!');
  assert.equal(Core.roundStartBat(0), 1);
  assert.equal(Core.roundStartBat(2), Core.ROUND3_BAT);
});

test('battery: round 3 shows in the recording (the thinking features carry the battery) and a small battery runs dry', () => {
  const spec = SPEC('chica');
  const m = new Core.Match(forced(spec, 'empujar'), forced(spec, 'empujar'));
  m.finishRound(0, 'afuera');
  m.nextRound();
  m.finishRound(1, 'afuera');
  m.nextRound();
  m.step(1 / 60);
  assert.ok(Math.abs(m.decisions[0].f[Core.FI.bat] - 0.5) < 0.01, 'first decision of round 3 sees ~50 %');
  let t = 0;
  while (m.bots[0].bat > 0.02 && t < 15 * 60) (m.step(1 / 60), t++);
  assert.ok(t / 60 < 5.5, 'half of a small battery pushing nonstop is gone in ' + t / 60 + ' s');
});

test('previewAction still works with the new battery', () => {
  const me = { x: -20, y: 0, h: 0 }, rv = { x: 20, y: 0, h: Math.PI, vx: 0, vy: 0 };
  const f = Core.sense(me, rv, { fuerza: 0.5, bat: 0.1, timeLeft: 20 });
  const fr = Core.previewAction({ me, rv, f }, 'empujar', SPEC('chica'));
  assert.ok(fr.length > 40 && fr.every((x) => x.bat >= 0 && x.bat <= 1));
});

/* ---- Chispa, the tricky first opponent ---- */
const brainOf = (n, seed, pick) => {
  const rng = Core.rngFrom(seed), ex = [];
  for (let i = 0; i < n; i++) {
    const s = Core.makeSituation(rng);
    ex.push({ id: i + 1, f: s.f, a: pick(s.f, i) });
  }
  return Core.brainEntry({ name: 'Peque', ...SPEC('chica'), body: '#ffffff', accent: '#000000', face: 'feliz', calco: 'ninguno', accesorio: 'ninguno' }, ex);
};
const FI = Core.FI;

test('Chispa: a robot taught only "Empujar" loses the first duel', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const m = Core.runDuel(brainOf(5, seed, () => 'empujar'), Core.rivalEntry(Core.SPARRING));
    assert.equal(m.winner, 1, 'seed ' + seed + ' wins ' + m.wins);
    assert.ok(m.rounds.some((r) => r.winner === 1 && r.events.some((e) => e.type === 'fall' && e.who === 0)), 'falls off the ring');
  }
});

test('Chispa: robots that wait, or go to the center at the edge and dodge when attacked, beat her', () => {
  let waiters = 0, dodgers = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const waiter = brainOf(8, seed, (f) => (f[FI.borde] < 0.15 ? 'centro' : 'esperar'));
    if (Core.runDuel(waiter, Core.rivalEntry(Core.SPARRING)).winner === 0) waiters++;
    const careful = brainOf(8, seed, (f) => (f[FI.borde] < 0.15 ? 'centro' : f[FI.ataca] > 0.5 && f[FI.dist] < 0.3 ? 'esquivar' : 'esperar'));
    if (Core.runDuel(careful, Core.rivalEntry(Core.SPARRING)).winner === 0) dodgers++;
  }
  assert.ok(waiters >= 11, 'waiters won ' + waiters + '/12');
  assert.ok(dodgers >= 10, 'careful robots won ' + dodgers + '/12');
});

test('Chispa keeps her look and name and is a deterministic duel opponent', () => {
  assert.equal(Core.SPARRING.name, 'Chispa');
  assert.equal(Core.SPARRING.look.body, '#FF8A3D');
  const a = Core.recordDuel(brainOf(5, 3, () => 'empujar'), Core.rivalEntry(Core.SPARRING));
  const b = Core.recordDuel(brainOf(5, 3, () => 'empujar'), Core.rivalEntry(Core.SPARRING));
  assert.deepEqual(a, b);
  assert.ok(Core.validateRobot({ ...Core.SPARRING.look, ...Core.SPARRING.spec, name: 'Chispa' }).ok);
});

test('action energy cost (0-3 bolts) comes from the drain model', () => {
  const c = (a, t) => Core.actionCost(a, t);
  assert.equal(c('esperar'), 0);
  assert.equal(c('centro'), 1);
  assert.equal(c('rodear'), 1);
  assert.equal(c('esquivar'), 1);
  assert.equal(c('empujar'), 3);
  assert.equal(c('herramienta', 'paragolpes'), 3);
  assert.equal(c('herramienta', 'pala'), 2);
  assert.equal(c('herramienta', 'brazo'), 2);
  assert.ok(c('empujar') > c('centro') && c('centro') > c('esperar'));
});
