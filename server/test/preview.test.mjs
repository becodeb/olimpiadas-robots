import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Core } from './helpers.mjs';

const ROBOT = { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'grande', sensores: ['ultra', 'linea'] };
const sit = (me, rv, extra = {}) => ({ me, rv, f: Core.sense(me, rv, { fuerza: 0.5, bat: 0.8, timeLeft: 20, ...extra }) });
const gap = (fr) => Math.hypot(fr.rv.x - fr.me.x, fr.rv.y - fr.me.y) - 2 * Core.BOT_R;

test('previewAction: deterministic, 30 Hz, about 1.6 s', () => {
  const s = sit({ x: -20, y: 0, h: 0 }, { x: 20, y: 5, h: Math.PI, vx: 0, vy: 0 });
  const a = Core.previewAction(s, 'empujar', ROBOT);
  const b = Core.previewAction(s, 'empujar', ROBOT);
  assert.deepEqual(a, b);
  assert.ok(a.length >= 45 && a.length <= 50, 'frames: ' + a.length);
  assert.equal(a[0].me.x, -20);
  assert.ok(Math.abs(a[a.length - 1].t - 1.6) < 0.05);
  assert.ok(a.every((f) => Number.isFinite(f.me.x) && Number.isFinite(f.rv.y) && f.bat > 0));
});

test('previewAction: empujar closes the gap, centro heads for the middle, esquivar slides sideways', () => {
  const s = sit({ x: -22, y: 0, h: 0 }, { x: 22, y: 0, h: Math.PI, vx: 0, vy: 0 });
  const push = Core.previewAction(s, 'empujar', ROBOT);
  assert.ok(gap(push[push.length - 1]) < gap(push[0]) - 10, 'gap should shrink a lot');

  const far = sit({ x: 34, y: 12, h: 0.4 }, { x: -10, y: -10, h: 0, vx: 0, vy: 0 });
  const mid = Core.previewAction(far, 'centro', ROBOT);
  const r0 = Math.hypot(mid[0].me.x, mid[0].me.y), r1 = Math.hypot(mid[mid.length - 1].me.x, mid[mid.length - 1].me.y);
  assert.ok(r1 < r0 - 8, `distance to center ${r0.toFixed(1)} -> ${r1.toFixed(1)}`);

  // rival coming at us along the x axis: dodging must move the bot across that line
  const coming = sit({ x: -10, y: 0, h: 0 }, { x: 25, y: 0, h: Math.PI, vx: -30, vy: 0 });
  assert.ok(coming.f[Core.FI.ataca] > 0.3);
  const dodge = Core.previewAction(coming, 'esquivar', ROBOT);
  const early = dodge.filter((f) => f.t <= 0.5).map((f) => f.me);
  const side = Math.max(...early.map((p) => Math.abs(p.y))), along = Math.max(...early.map((p) => Math.abs(p.x - -10)));
  assert.ok(side > 15, 'sideways displacement ' + side.toFixed(1));
  assert.ok(side > along * 3, `sideways ${side.toFixed(1)} vs along ${along.toFixed(1)}`);
  assert.ok(dodge.some((f) => f.rv.x < 25 - 5), 'the rival keeps coming');
});

test('previewAction: waiting rival stays, "esperar" stays put', () => {
  const s = sit({ x: -20, y: 0, h: 0 }, { x: 20, y: 0, h: Math.PI, vx: 0, vy: 0 });
  const w = Core.previewAction(s, 'esperar', ROBOT);
  const end = w[w.length - 1];
  assert.ok(Math.hypot(end.me.x - w[0].me.x, end.me.y - w[0].me.y) < 2);
  assert.ok(Math.hypot(end.rv.x - w[0].rv.x, end.rv.y - w[0].rv.y) < 2);
});

/* Intentionally re-baselined with the rationed battery (core: BATTERY, batPower) and the impatient machine rivals
   (they use the "tiempo" feature to stop waiting in the last seconds). Before: 20 of 28 rounds ended on the clock.
   Now: 17 of 30. Each rival still loses to at least one other style (Tornado to Tita, Rulo to Olé and Tornado,
   Tita to Rulo, Olé to Tita). The preview itself is not affected by this table. */
test('runDuel results for the 12 rival pairings (re-baselined for the rationed battery)', () => {
  const baseline = [['tornado', 'rulo', -1, [1, 1]], ['tornado', 'tita', 1, [0, 2]], ['tornado', 'ole', 0, [2, 0]], ['rulo', 'tornado', 1, [0, 2]], ['rulo', 'tita', 1, [1, 2]], ['rulo', 'ole', 1, [1, 2]], ['tita', 'tornado', 0, [2, 0]], ['tita', 'rulo', 1, [0, 2]], ['tita', 'ole', 0, [2, 0]], ['ole', 'tornado', -1, [1, 1]], ['ole', 'rulo', 0, [2, 0]], ['ole', 'tita', 1, [0, 2]]];
  const got = [];
  let clock = 0, rounds = 0;
  for (const a of Core.RIVALS) for (const b of Core.RIVALS) {
    if (a === b) continue;
    const m = Core.runDuel(Core.rivalEntry(a), Core.rivalEntry(b));
    got.push([a.id, b.id, m.winner, m.wins]);
    m.rounds.forEach((r) => { rounds++; if (r.cause === 'tiempo') clock++; });
  }
  assert.deepEqual(got, baseline);
  assert.ok(clock / rounds < 0.6, `rounds decided on the clock: ${clock}/${rounds}`);
});
