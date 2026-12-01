// Screenshots for the schedule / demo / battery / Chispa work: shots/h-*.png.
// Run: NODE_PATH=/tmp/pw/node_modules FONTS=1 node tools/shots-h.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = require(path.join(root, 'public', 'core.js'));
const SHOTS = path.join(root, 'shots');
mkdirSync(SHOTS, { recursive: true });
const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// the server believes it is 13:05:10 in Buenos Aires
const d = new Date();
const target = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 16, 5, 10);
const server = spawn('node', ['server/server.mjs'], {
  cwd: root, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(tmpdir(), 'olimp-h-')), TEACHER_KEY: 'test', CLOCK_OFFSET_MS: String(target - Date.now()), AUTO_SCHEDULE: '0', TORNEO_BET_MS: '3000', TORNEO_REVEAL_MS: '1500', TORNEO_GAP_MS: '3000', TORNEO_LEAD_MS: '1500' },
});
const api = async (method, p, body, headers = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, 'h-' + name + '.png') });
const errors = [];
const watch = (page, who) => {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.|ERR_|400|403|409/.test(m.text() + (m.location().url || ''))) errors.push(`${who}: ${m.text()}`); });
};
let browser;
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch { /* not yet */ } await sleep(100); }
  const code = (await api('GET', '/api/clase')).json.code;
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = async (w, h) => { const c = await browser.newContext({ viewport: { width: w, height: h } }); if (!process.env.FONTS) await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort()); return c; };

  // ---- teacher panel: timeline and editor ----
  const PJ = await (await ctx(1280, 720)).newPage();
  watch(PJ, 'proyector');
  await PJ.goto(BASE + '/proyector');
  await PJ.fill('#keyIn', 'test');
  await PJ.press('#keyIn', 'Enter');
  await PJ.waitForSelector('#pjSched');
  await api('PUT', `/api/clases/${code}/horario`, { auto: true }, { 'X-Teacher-Key': 'test' });
  await sleep(800);
  await PJ.click('#pjSched');
  await PJ.waitForSelector('.sc-track');
  await sleep(500);
  await shot(PJ, 'panel-timeline');
  await PJ.fill('input[data-t="desafios"]', '13:02');
  await PJ.click('#scSave');
  await sleep(400);
  await shot(PJ, 'panel-editor-error');
  await PJ.fill('input[data-t="desafios"]', '13:12');
  await PJ.click('#scSave');
  await PJ.click('#scAuto');
  await sleep(500);
  await shot(PJ, 'panel-editor-paused');
  await PJ.click('#scAuto');
  await PJ.click('#scClose');
  await PJ.click('#pjHelp');
  await PJ.waitForSelector('#help ol');
  await sleep(300);
  await shot(PJ, 'panel-ayuda');
  await PJ.click('#hpClose');
  await shot(PJ, 'panel-auto-si');
  await PJ.click('#pjAuto');
  await sleep(600);
  await shot(PJ, 'panel-auto-no-boton-amarillo');
  await PJ.click('#pjAuto');
  await sleep(300);

  // ---- demo mode: tag, own storage, never in the class ----
  const D1 = await (await ctx(1366, 768)).newPage();
  watch(D1, 'demo');
  await D1.goto(BASE + '/?muestra');
  await D1.waitForSelector('#introGo');
  await D1.click('#introGo');
  await sleep(1200);
  await shot(D1, 'demo-tag');

  // a robot that only knows "Empujar" (5 examples), seeded straight into the demo's own storage
  const seed = (kind) => D1.evaluate(([k]) => {
    const App = window.__olimp.App, C = App.C, rng = C.rngFrom(77);
    const pick = { push: () => 'empujar', wait: (f) => (f[3] < 0.15 ? 'centro' : 'esperar') }[k];
    App.S.examples = [];
    for (let i = 0; i < (k === 'push' ? 5 : 8); i++) {
      const s = C.makeSituation(rng);
      App.S.examples.push({ id: i + 1, f: s.f, a: pick(s.f), g: { me: { x: s.me.x, y: s.me.y, h: s.me.h }, rv: { x: s.rv.x, y: s.rv.y, h: s.rv.h, vx: s.rv.vx, vy: s.rv.vy } } });
    }
    App.S.nextId = 20;
    Object.assign(App.S.flags, { listo: true, pintado: true, ex5: true });
    App.S.stats.taught = 5;
    App.S.league = {};
    App.invalidate();
    App.changed();
  }, [kind]);
  await seed('push');
  const fastForward = () => D1.evaluate(() => { const t = window.__olimp.App.Ring; return !!t; });
  await D1.evaluate(() => window.__olimp.App.Ring.startDuel('tornado'));
  await D1.waitForSelector('#ringCv');
  await sleep(4200);
  await shot(D1, 'duel-batteries-high');
  const ok = await D1.evaluate(() => ({ tall: !!document.querySelector('#sbatA .sb-svg'), pctA: document.querySelector('#sbpA').textContent, pctB: document.querySelector('#sbpB').textContent }));
  console.log('side batteries:', JSON.stringify(ok));

  // low battery: the same duel, with the recording's batteries drained so the tired faces and blinking show
  await D1.evaluate(() => {
    const App = window.__olimp.App, C = App.C;
    const rec = C.recordDuel(App.myEntry(), App.rivalEntry('tornado'));
    rec.rounds.forEach((r) => r.decisions.forEach((x) => { x.f[6] = x.who === 0 ? 0.13 : 0.62; }));
    App.Ring.playRec(rec, { me: 0, back: () => App.go('ring'), backLabel: 'Liga' });
  });
  await sleep(4200);
  await shot(D1, 'duel-batteries-low');

  // Chispa first duel with the push-only robot: a loss -> the mandatory correction mission
  await D1.evaluate(() => window.__olimp.App.Ring.startDuel('chispa'));
  await D1.waitForSelector('#ringCv');
  await D1.click('#spd');
  await D1.waitForSelector('.end-overlay', { timeout: 180000 });
  await sleep(700);
  await shot(D1, 'chispa-loss');
  const m = await D1.evaluate(() => ({ id: window.__olimp.App.currentMission().id, text: document.querySelector('.m-text').textContent.trim() }));
  console.log('mission after the Chispa loss:', JSON.stringify(m));
  await D1.click('#toWhy');
  await D1.waitForSelector('[data-fix]');
  await sleep(500);
  await shot(D1, 'chispa-key-moment');
  await shot(D1, 'energia-replay');

  // a clean win celebrates and moves on
  await seed('wait');
  await D1.evaluate(() => window.__olimp.App.Ring.startDuel('chispa'));
  await D1.waitForSelector('#ringCv');
  await D1.click('#spd');
  await D1.waitForSelector('.end-overlay', { timeout: 180000 });
  await sleep(700);
  await shot(D1, 'chispa-win');
  console.log('mission after the Chispa win:', await D1.evaluate(() => window.__olimp.App.currentMission().id));

  // ---- training: energy cost on the buttons, the hover highlight and the battery that drops in the preview ----
  const E = await (await ctx(1366, 768)).newPage();
  watch(E, 'entrenar');
  await E.goto(BASE + '/?muestra');
  await E.waitForSelector('#introGo');
  await E.click('#introGo');
  await E.evaluate(() => { const App = window.__olimp.App; Object.assign(App.S.flags, { listo: true, pintado: true }); localStorage.setItem('olimpiadas-tour-v1-muestra', '1'); App.go('entrenar'); });
  await E.waitForSelector('#situCv');
  await sleep(800);
  await E.mouse.move(5, 400);
  await shot(E, 'energia-botones');
  for (const a of ['empujar', 'esperar', 'esquivar']) {
    await E.hover(`[data-act="${a}"]`);
    await sleep(a === 'empujar' ? 1300 : 700);
    await shot(E, 'hover-' + a);
    if (a === 'empujar') {
      await shot(E, 'energia-preview-empujar');
      const bat = await E.evaluate(() => document.querySelector('.scoreboard .sc-t b').textContent);
      console.log('scoreboard battery during the empujar preview:', bat);
    }
  }
  await E.mouse.move(5, 400);
  const M2 = await (await ctx(390, 844)).newPage();
  await M2.goto(BASE + '/?muestra');
  await M2.waitForSelector('#introGo');
  await M2.click('#introGo');
  await M2.evaluate(() => { const App = window.__olimp.App; Object.assign(App.S.flags, { listo: true, pintado: true }); localStorage.setItem('olimpiadas-tour-v1-muestra', '1'); App.go('entrenar'); });
  await M2.waitForSelector('#situCv');
  await sleep(600);
  await M2.locator('.actions').scrollIntoViewIfNeeded();
  await M2.hover('[data-act="empujar"]');
  await sleep(1000);
  await shot(M2, 'energia-390');
  await shot(M2, 'hover-390');

  // ---- 390 px duel ----
  const M = await (await ctx(390, 844)).newPage();
  watch(M, 'movil');
  await M.goto(BASE + '/?muestra');
  await M.waitForSelector('#introGo');
  await M.click('#introGo');
  await M.evaluate(() => {
    const App = window.__olimp.App, C = App.C, rng = C.rngFrom(5);
    App.S.examples = [];
    for (let i = 0; i < 5; i++) { const s = C.makeSituation(rng); App.S.examples.push({ id: i + 1, f: s.f, a: 'empujar', g: { me: s.me, rv: s.rv } }); }
    Object.assign(App.S.flags, { listo: true, pintado: true, ex5: true });
    App.invalidate();
    App.changed();
    App.Ring.startDuel('tornado');
  });
  await M.waitForSelector('#ringCv');
  await sleep(7000);
  await shot(M, 'duel-390');
  const w = await M.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, side: getComputedStyle(document.querySelector('#sbatA')).display, bar: getComputedStyle(document.querySelector('#hbatA')).display }));
  console.log('390px:', JSON.stringify(w));

  // ---- projector big match with side batteries ----
  for (const [i, r] of Core.RIVALS.entries()) {
    const j = (await api('POST', `/api/clases/${code}/jugadores`, { robot: { name: r.name, ...r.spec, ...r.look } })).json;
    await api('PUT', `/api/clases/${code}/jugadores/${j.id}`, { robot: j.robot, examples: r.examples }, { 'X-Key': j.key });
  }
  await api('PUT', `/api/clases/${code}/horario`, { auto: false }, { 'X-Teacher-Key': 'test' });
  console.log('start cup:', (await api('POST', `/api/clases/${code}/torneo`, undefined, { 'X-Teacher-Key': 'test' })).status);
  await PJ.waitForSelector('#pjStage #ringCv', { timeout: 60000 });
  await sleep(9000);
  await shot(PJ, 'proyector-match');
  console.log('errors:', errors.length);
  errors.slice(0, 10).forEach((e) => console.log('   ' + e));
} catch (e) {
  console.log('FAIL ' + e.stack);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill();
}
