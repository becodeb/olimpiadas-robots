import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, robotOf, TORNADO, RULO, TITA, OLE } from './helpers.mjs';
import { localParts, validateTimes, layoutCup, DEFAULT_TIMES } from '../schedule.mjs';

/** A class server on a fake clock. Buenos Aires is UTC-3 all year, so 13:10 there is 16:10 UTC. */
const BA = (hm, day = 1) => {
  const [h, m, sec = 0] = hm.split(':').map(Number);
  return Date.UTC(2026, 11, day, h + 3, m, sec);
};
async function sched(opts = {}) {
  const clock = { t: BA('12:00') };
  const s = await start({ autoSchedule: true, now: () => clock.t, ...opts });
  const setT = (hm) => (clock.t = BA(hm));
  const tick = () => s.app.tickSchedule();
  const phase = async () => (await s.api('GET', `/api/clases/${s.code}`)).json.phase;
  const horario = (body) => (body ? s.api('PUT', `/api/clases/${s.code}/horario`, { teacherKey: s.teacherKey, body }) : s.api('GET', `/api/clases/${s.code}/horario`, { teacherKey: s.teacherKey }));
  return { s, clock, setT, tick, phase, horario };
}
async function join(s, rivals) {
  for (const [i, r] of rivals.entries()) {
    const j = (await s.api('POST', `/api/clases/${s.code}/jugadores`, { body: { robot: robotOf(r, 'R' + i) } })).json;
    const put = await s.api('PUT', `/api/clases/${s.code}/jugadores/${j.id}`, { key: j.key, body: { robot: j.robot, examples: r.examples } });
    assert.equal(put.status, 200);
  }
}

test('timezone: a known UTC instant reads as Buenos Aires time (full ICU is available)', () => {
  const p = localParts(Date.UTC(2026, 11, 1, 15, 50, 30));
  assert.equal(p.hm, '12:50');
  assert.equal(p.date, '2026-12-01');
  assert.equal(localParts(Date.UTC(2026, 11, 1, 2, 59, 59)).date, '2026-11-30');
  assert.equal(localParts(BA('13:10')).hm, '13:10');
});

test('schedule: defaults are 12:50 / 13:10 / 13:22 / 13:27 / 13:38 and auto is on', async (t) => {
  const { s, horario } = await sched();
  t.after(s.close);
  assert.equal((await s.api('GET', `/api/clases/${s.code}/horario`)).status, 403);
  const h = (await horario()).json;
  assert.equal(h.auto, true);
  assert.deepEqual(h.times, { entrenar: '12:50', desafios: '13:10', aviso: '13:22', torneo: '13:27', premios: '13:38' });
  assert.equal(h.tz, 'America/Argentina/Buenos_Aires');
  assert.equal(h.nowHM, '12:00');
  assert.equal(h.phase, 'llegada');
  assert.equal(h.next.phase, 'entrenar');
  assert.equal(h.next.inMs, 50 * 60000);
  assert.deepEqual(h.steps.map((x) => x.id), ['llegada', 'entrenar', 'desafios', 'aviso', 'torneo', 'premios']);
});

test('schedule: the class walks through the phases by itself, with the projector closed', async (t) => {
  const { s, setT, tick, phase } = await sched();
  t.after(s.close);
  await join(s, [TORNADO, TITA, OLE, RULO]);
  setT('12:49');
  tick();
  assert.equal(await phase(), 'llegada', 'before 12:50 everybody is still arriving');
  setT('12:50');
  tick();
  assert.equal(await phase(), 'entrenar');
  setT('13:09');
  tick();
  assert.equal(await phase(), 'entrenar');
  setT('13:10');
  tick();
  assert.equal(await phase(), 'desafios');
  setT('13:22');
  tick();
  const st = (await s.api('GET', `/api/clases/${s.code}`)).json;
  assert.equal(st.phase, 'aviso');
  assert.equal(st.avisoEndsAt, BA('13:27'), 'the countdown runs to the minute the Copa starts');
  setT('13:27');
  tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await phase(), 'torneo');
  const cup = (await s.api('GET', `/api/clases/${s.code}/torneo`)).json;
  assert.ok(cup.matches.length >= 3);
  setT('13:38');
  tick();
  assert.equal(await phase(), 'premios');
});

test('schedule: it never moves back, and a manual change just moves the class forward', async (t) => {
  const { s, setT, tick, phase } = await sched();
  t.after(s.close);
  const go = (p) => s.api('POST', `/api/clases/${s.code}/fase`, { teacherKey: s.teacherKey, body: { phase: p } });
  setT('12:55');
  tick();
  assert.equal(await phase(), 'entrenar');
  await go('aviso'); // the teacher jumps ahead of the timetable
  setT('13:10');
  tick();
  assert.equal(await phase(), 'aviso', 'the 13:10 step does not pull the class back to desafios');
  setT('13:15');
  await go('entrenar'); // the teacher goes back on purpose
  tick();
  assert.equal(await phase(), 'entrenar', 'steps already passed do not fire again');
  setT('13:22');
  tick();
  assert.equal(await phase(), 'aviso', 'but the next step still does');
});

test('schedule: opening the class late jumps to the step that corresponds to now, forward only', async (t) => {
  const { s, setT, tick, phase } = await sched();
  t.after(s.close);
  setT('13:24');
  tick();
  assert.equal(await phase(), 'aviso');
  assert.equal((await s.api('GET', `/api/clases/${s.code}`)).json.avisoEndsAt, BA('13:27'));
});

test('schedule: with fewer than 2 robots the Copa is skipped and the class goes on to the awards', async (t) => {
  const { s, setT, tick, phase } = await sched();
  t.after(s.close);
  setT('13:23');
  tick();
  setT('13:27');
  tick();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(await phase(), 'aviso');
  setT('13:38');
  tick();
  assert.equal(await phase(), 'premios');
});

test('schedule: pause and resume', async (t) => {
  const { s, setT, tick, phase, horario } = await sched();
  t.after(s.close);
  assert.equal((await horario({ auto: false })).json.auto, false);
  setT('13:15');
  tick();
  assert.equal(await phase(), 'llegada', 'paused: nothing moves by itself');
  const manual = await s.api('POST', `/api/clases/${s.code}/fase`, { teacherKey: s.teacherKey, body: { phase: 'entrenar' } });
  assert.equal(manual.status, 200, 'manual changes still work while paused');
  assert.equal(await phase(), 'entrenar');
  await s.api('POST', `/api/clases/${s.code}/fase`, { teacherKey: s.teacherKey, body: { phase: 'llegada' } });
  const r = await horario({ auto: true });
  assert.equal(r.json.auto, true);
  assert.equal(await phase(), 'llegada', 'steps that passed while the teacher drove by hand are not replayed');
  setT('13:22');
  tick();
  assert.equal(await phase(), 'aviso');
  assert.equal((await horario({ auto: 'si' })).status, 400);
});

test('schedule: resuming after a plain pause jumps to the step that is due now', async (t) => {
  const { s, setT, tick, phase, horario } = await sched();
  t.after(s.close);
  await horario({ auto: false });
  setT('13:15');
  tick();
  assert.equal(await phase(), 'llegada');
  await horario({ auto: true });
  assert.equal(await phase(), 'desafios');
});

test('schedule: the editor validates, persists and can go back to the recommended times', async (t) => {
  const { s, horario } = await sched();
  t.after(s.close);
  assert.equal((await horario({ times: { entrenar: '25:00' } })).status, 400);
  assert.equal((await horario({ times: { entrenar: '9:5' } })).status, 400);
  assert.equal((await horario({ times: { desafios: '12:40' } })).status, 400, 'must come after entrenar (12:50)');
  assert.equal((await horario({ times: { premios: '13:27' } })).status, 400, 'strictly increasing');
  assert.equal((await horario({ times: { cena: '13:30' } })).status, 400);
  assert.equal((await s.api('PUT', `/api/clases/${s.code}/horario`, { body: { auto: false } })).status, 403);
  const ok = await horario({ times: { entrenar: '12:45', premios: '13:40' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.times.entrenar, '12:45');
  assert.equal(ok.json.times.premios, '13:40');
  assert.equal(ok.json.times.aviso, '13:22', 'untouched steps keep their time');
  await s.app.store.flush();
  const file = JSON.parse(fs.readFileSync(path.join(s.dataDir, 'clases', s.code + '.json'), 'utf8'));
  assert.equal(file.schedule.times.premios, '13:40');
  const back = await horario({ reset: true });
  assert.deepEqual(back.json.times, DEFAULT_TIMES);
  assert.equal(validateTimes({ entrenar: '12:00' }).ok, true);
});

test('schedule: survives a restart (stored in the class file)', async (t) => {
  const a = await sched();
  await a.horario({ times: { entrenar: '12:30' }, auto: false });
  const dataDir = a.s.dataDir;
  await a.s.close();
  const s2 = await start({ dataDir, autoSchedule: true, now: () => BA('12:00') });
  t.after(s2.close);
  const h = (await s2.api('GET', `/api/clases/${s2.code}/horario`, { teacherKey: s2.teacherKey })).json;
  assert.equal(h.times.entrenar, '12:30');
  assert.equal(h.auto, false);
});

test('Copa time budget: layoutCup squeezes bet windows, gaps and reveals, then keeps only the final live', () => {
  const real = [{ round: 0, durMs: 70000 }, { round: 0, durMs: 70000 }, { round: 1, durMs: 70000 }];
  const cfg = { reveal: 6000, gap: 6000, lead: 3000, bet: 20000 };
  const roomy = layoutCup(real, cfg, 1e9);
  assert.equal(roomy.live, 3);
  assert.deepEqual(roomy.params, cfg);
  const need = roomy.total;
  const tight = layoutCup(real, cfg, need - 15000);
  assert.equal(tight.live, 3);
  assert.ok(tight.fits && tight.total <= need - 15000 + 5);
  assert.ok(tight.params.bet < 20000 && tight.params.bet >= 10000 && tight.params.gap >= 3000);
  const tighter = layoutCup(real, cfg, 3 * 70000 + 3 * 10000 + 2 * 3000 + 1500 - 1);
  assert.equal(tighter.live, 2, 'drops to two live matches');
  const final = layoutCup(real, cfg, 70000 + 10000 + 2 * 2000 + 1500 + 100);
  assert.equal(final.live, 1);
  assert.ok(final.fits);
  assert.equal(layoutCup(real, cfg, 1000).fits, false);
});

test('Copa time budget: started late, everything ends 30 s before the awards', async (t) => {
  const { s, setT, tick, phase } = await sched({ torneoBetMs: 20000, torneoRevealMs: 6000, torneoGapMs: 6000, torneoLeadMs: 3000 });
  t.after(s.close);
  await join(s, [TORNADO, RULO, TITA, OLE]);
  setT('13:23');
  tick();
  assert.equal(await phase(), 'aviso');
  setT('13:36'); // 1.5 minutes to the cutoff: not enough for the comfortable layout
  tick();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(await phase(), 'torneo');
  const premios = BA('13:38');
  const stored = s.app.store.get(s.code).torneo;
  const lastEnd = Math.max(...stored.matches.filter((m) => m.live).map((m) => m.endsAt));
  assert.ok(lastEnd <= premios - 30000 + 10, `the final ends ${Math.round((premios - lastEnd) / 1000)} s before the awards`);
  assert.ok(stored.squeezed, 'it had to be squeezed');
  assert.equal(stored.overtime, false);
});

test('Copa time budget: when the clock runs out the awards start anyway, never later than the scheduled time', async (t) => {
  const { s, setT, tick, phase } = await sched();
  t.after(s.close);
  await join(s, [TORNADO, RULO, TITA, OLE]);
  setT('13:27');
  tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await phase(), 'torneo');
  const cup = s.app.store.get(s.code).torneo;
  for (const m of cup.matches) if (m.live) { m.startsAt += 1e8; m.endsAt += 1e8; m.betOpensAt += 1e8; } // pretend it got stuck
  setT('13:37');
  tick();
  assert.equal(await phase(), 'torneo');
  setT('13:38');
  tick();
  assert.equal(await phase(), 'premios');
  assert.ok(cup.matches.filter((m) => m.live).every((m) => m.settled));
  assert.ok(cup.champion);
});

test('Copa time budget: no time at all for the Copa -> it is skipped by the timetable, still startable by hand', async (t) => {
  const { s, setT, tick, phase } = await sched({ torneoBetMs: 20000 });
  t.after(s.close);
  await join(s, [TORNADO, RULO]);
  await s.api('PUT', `/api/clases/${s.code}/horario`, { teacherKey: s.teacherKey, body: { times: { torneo: '13:37', premios: '13:38' } } });
  setT('13:37:50');
  tick();
  await new Promise((r) => setTimeout(r, 30));
  assert.notEqual(await phase(), 'torneo');
  const r = await s.api('POST', `/api/clases/${s.code}/torneo`, { teacherKey: s.teacherKey });
  assert.equal(r.status, 201);
  assert.equal(s.app.store.get(s.code).torneo.overtime, true);
  setT('13:38');
  tick();
  assert.equal(await phase(), 'torneo', 'a Copa started by hand past its budget is not cut short');
});
