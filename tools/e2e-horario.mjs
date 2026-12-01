// The automatic timetable end to end, with NO browser and NO projector: the server clock is set to 12:49:40 in Buenos Aires
// and the steps are 1 minute apart, so the class walks llegada -> entrenar -> desafios -> aviso -> Copa -> premios by itself.
// Run: node tools/e2e-horario.mjs        (about 8 minutes: the Copa is real time)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'public', 'core.js'));
const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const d = new Date();
const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 15, 49, 40); // 12:49:40 in Buenos Aires
const server = spawn('node', ['server/server.mjs'], {
  cwd: root, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(tmpdir(), 'olimp-hor-')), TEACHER_KEY: 'test', CLOCK_OFFSET_MS: String(start - Date.now()), SCHEDULE_TICK_MS: '1000', TORNEO_BET_MS: '8000', TORNEO_REVEAL_MS: '2000', TORNEO_GAP_MS: '3000', TORNEO_LEAD_MS: '2000' },
});
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed = true; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, p, body, headers = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const T = { 'X-Teacher-Key': 'test' };
async function waitPhase(code, phase, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const st = (await api('GET', `/api/clases/${code}`)).json;
    if (st.phase === phase) return st;
    await sleep(500);
  }
  return null;
}
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch { /* not yet */ } await sleep(100); }
  const code = (await api('GET', '/api/clase')).json.code;
  for (const r of Core.RIVALS.slice(0, 3)) {
    const j = (await api('POST', `/api/clases/${code}/jugadores`, { robot: { name: r.name, ...r.spec, ...r.look } })).json;
    await api('PUT', `/api/clases/${code}/jugadores/${j.id}`, { robot: j.robot, examples: r.examples }, { 'X-Key': j.key });
  }
  const put = await api('PUT', `/api/clases/${code}/horario`, { times: { entrenar: '12:50', desafios: '12:51', aviso: '12:52', torneo: '12:53', premios: '12:57' } }, T);
  check(put.status === 200 && put.json.auto === true, 'timetable set (auto is on by default)');
  check((await api('GET', `/api/clases/${code}`)).json.phase === 'llegada', 'before 12:50 the class is in llegada');
  check(!!(await waitPhase(code, 'entrenar', 40000)), 'at 12:50 it moved to entrenar by itself');
  check(!!(await waitPhase(code, 'desafios', 80000)), 'at 12:51 it moved to desafios by itself');
  const av = await waitPhase(code, 'aviso', 80000);
  check(!!av, 'at 12:52 it moved to aviso by itself');
  check(av && av.avisoEndsAt - av.serverNow <= 62000 && av.avisoEndsAt - av.serverNow > 30000, 'the countdown runs to 12:53 (' + (av && Math.round((av.avisoEndsAt - av.serverNow) / 1000)) + ' s left)');
  const cup = await waitPhase(code, 'torneo', 80000);
  check(!!cup, 'at 12:53 the Copa started by itself');
  const t = (await api('GET', `/api/clases/${code}/torneo`)).json;
  check(t && t.matches.some((m) => m.live), 'the Copa has live matches');
  const end = await waitPhase(code, 'premios', 330000);
  check(!!end, 'the awards started by themselves');
  const h = (await api('GET', `/api/clases/${code}/horario`, undefined, T)).json;
  check(h.nowHM <= '12:57', 'and not later than the scheduled time 12:57 (it is ' + h.nowHM + ')');
  const t2 = (await api('GET', `/api/clases/${code}/torneo`)).json;
  check(t2.state === 'terminado' && !!t2.champion, 'the Copa finished with a champion');
} catch (e) {
  failed = true;
  console.log('FAIL exception: ' + e.stack);
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
