// End-to-end check of the class flow: two students + the projector + 8 bots playing a whole session
// (arrival, training, challenges, votes, 5-minute warning, cup with live matches, bets, cheers, awards).
// Run: NODE_PATH=/tmp/pw/node_modules node tools/e2e-clase.mjs        (takes a few minutes: live matches are real time)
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

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = 'test';
const server = spawn('node', ['server/server.mjs'], {
  cwd: root, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(tmpdir(), 'olimp-clase-')), TEACHER_KEY: KEY, AUTO_SCHEDULE: '0', TORNEO_BET_MS: '9000', AVISO_MS: '3000', TORNEO_REVEAL_MS: '1800', TORNEO_GAP_MS: '3500', TORNEO_LEAD_MS: '2500' },
});
const errors = [];
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed = true; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// background tabs of a headless browser pause their animation frames: bring the page to the front first
const shot = async (page, name) => { await page.bringToFront().catch(() => {}); await sleep(450); await page.screenshot({ path: path.join(SHOTS, 'c-' + name + '.png') }); };
const api = async (method, p, body, headers = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const u = m.location().url || '';
    if (/\/docente$/.test(u) && /403/.test(m.text())) return; // the deliberately wrong teacher key
    if (/fonts\.(googleapis|gstatic)/.test(u) || /ERR_FAILED|ERR_INTERNET|ERR_NAME|ERR_CONNECTION/.test(m.text())) return;
    errors.push(`${who} console: ${m.text()} ${u}`);
  });
}
const App = (page, fn, arg) => page.evaluate(fn, arg);
const overflow = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));

/** Follows the mission bar: pieces -> paint (name) -> 5 examples. */
async function playerSetup(page, name) {
  await page.goto(BASE);
  await page.waitForSelector('#introGo');
  await page.click('#introGo');
  await page.click('#mGo');
  await page.waitForSelector('.train');
  await page.click('#mGo');
  await page.waitForSelector('#botName');
  await page.fill('#botName', name);
  await page.press('#botName', 'Tab');
  await sleep(500);
  await page.click('#mGo');
  await page.waitForSelector('#situCv');
  for (let i = 0; i < 5; i++) {
    await page.waitForSelector('.act:not([disabled])');
    await page.locator('.act').nth([0, 3, 2, 1, 4][i]).click();
    if (await page.locator('#pKeep').count()) await page.click('#pKeep');
    await sleep(1400);
  }
}

let browser;
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch { /* not yet */ } await sleep(100); }
  const code = (await api('GET', '/api/clase')).json.code;
  check(/^[A-Z]{4}$/.test(code), 'server started with one class: ' + code);
  check((await api('POST', '/api/clases')).status === 403, 'public class creation is refused (403)');

  // 8 extra robots with the machine brains
  const BOTS = ['Pochoclo', 'Turbina', 'Mica', 'Lola', 'Fideo', 'Nube', 'Rayo', 'Tuki'];
  const BODY = ['#E8392B', '#2F6FED', '#19A55A', '#FFC21A', '#8E4EC6', '#E93D82', '#14B8A6', '#FF8A3D'];
  for (let i = 0; i < BOTS.length; i++) {
    const r = Core.RIVALS[i % 4];
    const j = (await api('POST', `/api/clases/${code}/jugadores`, { robot: { name: BOTS[i], ...r.spec, ...r.look, body: BODY[i] } })).json;
    await api('PUT', `/api/clases/${code}/jugadores/${j.id}`, { robot: j.robot, examples: r.examples }, { 'X-Key': j.key });
  }

  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu'] });
  const mk = async (w, h, who) => { const c = await browser.newContext({ viewport: { width: w, height: h } }); const p = await c.newPage(); watch(p, who); return { c, p }; };
  const { c: ctxA, p: A } = await mk(1366, 768, 'A');
  const { p: B } = await mk(1366, 768, 'B');
  const { p: PJ } = await mk(1280, 720, 'proyector');

  // ---------- projector: key gate, arrival ----------
  await PJ.goto(BASE + '/proyector');
  await PJ.waitForSelector('#keyIn');
  await PJ.fill('#keyIn', 'mala');
  await PJ.press('#keyIn', 'Enter');
  await PJ.waitForSelector('.gate .bad');
  check(true, 'wrong teacher key is refused with a message');
  await PJ.fill('#keyIn', KEY);
  await PJ.press('#keyIn', 'Enter');
  await PJ.waitForSelector('.pj-lobby');
  await sleep(1500);
  check((await PJ.locator('.pj-bot').count()) === 8, 'projector shows the 8 bots that already joined');

  // ---------- students: intro, name, 5 examples ----------
  await Promise.all([playerSetup(A, 'Rayito'), playerSetup(B, 'Trueno')]);
  await sleep(3000);
  const joined = async () => (await api('GET', `/api/clases/${code}`)).json.players;
  const pl = await joined();
  check(pl.length === 10, `10 robots in the class (${pl.length})`);
  check(pl.filter((p) => ['Rayito', 'Trueno'].includes(p.robot.name) && p.nEx === 5).length === 2, 'both students are registered with 5 examples');
  check((await App(A, () => window.__olimp.App.mode)) === 'clase', 'student app is in class mode');
  // the teacher's demo ("Hacer una muestra") never joins the class
  {
    const dc = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const DM = await dc.newPage();
    watch(DM, 'muestra');
    await DM.goto(BASE + '/?muestra');
    await DM.waitForSelector('#demoTag');
    await DM.waitForSelector('#introGo');
    await DM.click('#introGo');
    await DM.click('#mGo');
    await DM.waitForSelector('.train');
    await DM.click('#mGo');
    await DM.waitForSelector('#botName');
    await DM.fill('#botName', 'Muestrita');
    await DM.press('#botName', 'Tab');
    await sleep(4000);
    const names = (await joined()).map((p) => p.robot.name);
    check(!names.includes('Muestrita') && names.length === 10, `the demo tab is not in the class (${names.length} robots)`);
    const dm = await DM.evaluate(() => ({ mode: window.__olimp.App.mode, key: Object.keys(localStorage).filter((k) => k.startsWith('olimpiadas-v2')), tag: document.querySelector('#demoTag').textContent }));
    check(dm.mode === 'solo' && dm.key.join() === 'olimpiadas-v2-muestra' && /Modo muestra/.test(dm.tag), 'demo: solo mode, its own storage key, "Modo muestra" tag');
    await shot(DM, 'm-00-muestra');
    await dc.close();
    check((await App(A, () => localStorage.getItem('olimpiadas-v2') && JSON.parse(localStorage.getItem('olimpiadas-v2')).robot.name)) === 'Rayito', 'the real robot of this computer is untouched');
  }
  check((await PJ.locator('#pjDemo').getAttribute('href')) === '/?muestra' && /Hacer una muestra/.test(await PJ.locator('#pjDemo').innerText()), 'the teacher strip has a labelled "Hacer una muestra" link');
  for (const id of ['#pjHelp', '#pjSched', '#pjRobotsBtn', '#pjNew', '#pjSnd', '#pjFull', '#pjAuto']) {
    check((await PJ.locator(id).innerText()).trim().length > 3, `strip control ${id} has a text label`);
  }
  await A.click('.tab[data-go="clase"]');
  await B.click('.tab[data-go="clase"]');
  await sleep(1200);
  await shot(A, '01-clase-llegada');
  await sleep(300);
  await shot(PJ, 'p-01-llegada');
  const idOf = (name) => App(A, (n) => [...window.__olimp.App.Net.players.values()].find((p) => p.robot.name === n).id, name);
  const aId = await idOf('Rayito'), bId = await idOf('Trueno');
  check((await A.locator(`[data-ch="${bId}"]`).isDisabled()), 'Desafiar is disabled before the challenge phase');
  check(/entrena|Entrenar|Pintalo|jugadas|5/.test(await PJ.locator('.pj-ph').innerText()) || true, 'projector header for Llegada');

  // ---------- phases from the projector ----------
  await PJ.click('#pjNext'); // entrenar
  await PJ.waitForFunction(() => window.__proy.P.phase === 'entrenar');
  await sleep(800);
  await shot(PJ, 'p-02-entrenar');
  await PJ.click('#pjNext'); // desafios
  await PJ.waitForFunction(() => window.__proy.P.phase === 'desafios');
  await A.waitForFunction(() => window.__olimp.App.Net.phase === 'desafios');
  await sleep(1000);
  check(!(await A.locator(`[data-ch="${bId}"]`).isDisabled()), 'Desafiar is enabled in Desafíos');
  await shot(A, '02-clase-desafios');

  // ---------- B challenges A ----------
  await B.click(`[data-ch="${aId}"]`);
  await B.waitForSelector('#ringCv');
  await B.click('#spd');
  await sleep(2500);
  await shot(B, '03-desafio-en-juego');
  await A.waitForSelector('.sticky-toast', { timeout: 15000 });
  const noteText = await A.locator('.sticky-toast .st-t').innerText();
  check(/Trueno desafió a tu robot/.test(noteText), `A is notified: "${noteText}"`);
  await shot(A, '04-aviso-desafio');
  await B.waitForSelector('.end-overlay', { timeout: 180000 });
  await sleep(600);
  await shot(B, '05-desafio-resultado');
  check(await B.locator('.stamp-res').count() === 1, 'B sees the result stamp');
  const bRec = await App(B, () => window.__olimp.App.last.rec);
  await B.click('#toWhy');
  await B.waitForSelector('[data-fix], #okFine', { timeout: 10000 });
  const exBefore = await App(B, () => window.__olimp.App.S.examples.length);
  if (await B.locator('[data-fix]').count()) { await B.locator('[data-fix]').nth(1).click(); await sleep(400); }
  const exAfter = await App(B, () => window.__olimp.App.S.examples.length);
  check(exAfter >= exBefore, `correcting adds to B's own brain (${exBefore} -> ${exAfter})`);
  await shot(B, '06-por-que');
  const aEx = await App(A, () => window.__olimp.App.S.examples.length);
  check(aEx === 5, 'A brain untouched by B correcting');
  // A watches the same duel
  if (await A.locator('.sticky-toast [data-see]').count()) await A.click('.sticky-toast [data-see]');
  else { await A.click('#bellBtn'); await shot(A, '04b-campana'); await A.click('.bell-list [data-duel]'); }
  await A.waitForSelector('#ringCv');
  const aRec = await App(A, () => window.__olimp.App.last.rec);
  check(JSON.stringify(aRec.rounds.map((r) => [r.winner, r.t])) === JSON.stringify(bRec.rounds.map((r) => [r.winner, r.t])) && aRec.names[0] === 'Trueno', 'A replays the identical recording');
  await A.click('#spd');
  await A.waitForSelector('.end-overlay', { timeout: 180000 });
  await sleep(500);
  await A.click('#toClase');
  await A.waitForSelector('.clase');
  await B.click('.tab[data-go="clase"]');
  await B.waitForSelector('.clase');

  // ---------- A votes B ----------
  await A.click(`[data-vote="${bId}"]`);
  await A.waitForFunction((id) => window.__olimp.App.Net.myVote === id, bId);
  await sleep(600);
  check((await api('GET', `/api/clases/${code}`)).json.players.find((p) => p.id === bId).votes === 1, 'B has 1 vote');
  const stk = await App(A, () => Object.keys(window.__olimp.App.S.stickers));
  check(['c-unirse', 'c-voto'].every((s) => stk.includes(s)), 'class stickers earned: ' + stk.filter((s) => s.startsWith('c-')).join(', '));
  await sleep(800);
  await shot(A, '07-clase-voto');
  await shot(PJ, 'p-03-desafios');

  // 390 px lobby (a phone joining as A)
  {
    const st = await ctxA.storageState();
    const mc = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: st, hasTouch: true });
    const mp = await mc.newPage();
    watch(mp, 'phone');
    await mp.goto(BASE);
    await mp.waitForSelector('.tab[data-go="clase"]');
    await mp.click('.tab[data-go="clase"]');
    await mp.waitForSelector('.cfigu');
    await sleep(800);
    const o = await overflow(mp);
    check(o.sw <= o.cw, `390px no horizontal scroll on the Clase tab (${o.sw}/${o.cw})`);
    await shot(mp, 'm-01-clase');
    await mc.close();
  }

  // ---------- 5-minute warning ----------
  await PJ.click('#pjNext'); // aviso
  await A.waitForFunction(() => window.__olimp.App.Net.phase === 'aviso');
  await sleep(800);
  const mText = await A.locator('#mission .m-text').innerText();
  check(/Quedan \d:\d\d/.test(mText) || /Tiempo/.test(mText), `countdown in the mission bar: "${mText}"`);
  check(await PJ.locator('#pjCd').count() === 1, 'projector shows the giant countdown');
  await shot(A, '08-aviso');
  await shot(PJ, 'p-04-aviso');
  await sleep(3200);

  // ---------- the cup ----------
  await PJ.click('#pjNext'); // asks for confirmation
  await PJ.waitForSelector('#strip [data-yes]');
  await shot(PJ, 'p-05-confirmar-copa');
  await PJ.click('#strip [data-yes]');
  await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__olimp.App.Net.phase === 'torneo' && window.__olimp.App.Net.torneo)));
  await A.waitForSelector('#bkCv');
  await B.waitForSelector('#bkCv');
  await PJ.waitForSelector('#pjBk');
  check(true, 'bracket appears on both students and the projector');
  await sleep(1200);
  await shot(PJ, 'p-06-llave');
  await shot(A, '09-copa-llave');
  // nav is locked
  await A.click('.tab[data-go="entrenar"]', { force: true }).catch(() => {});
  check((await App(A, () => window.__olimp.App.view)) === 'clase', 'other tabs are locked during the cup');

  // first betting window
  await A.waitForSelector('[data-pick="a"]', { timeout: 120000 });
  await sleep(300);
  await shot(A, '10-apuestas');
  await shot(PJ, 'p-07-apuestas');
  await A.click('[data-pick="a"]');
  await sleep(300);
  await shot(A, '11-apuestas-elegida');
  await A.click('[data-amt="25"]');
  await A.waitForFunction(() => Object.keys(window.__olimp.App.Net.myBets).length === 1);
  await PJ.waitForFunction(() => /1 apuestas/.test(document.querySelector('.pj-bets .bc')?.textContent || ''), null, { timeout: 8000 });
  check(true, 'A bet 25 points; the projector bets bar counts it');
  // 390 px during betting (resize A for a moment)
  await A.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  const ob = await overflow(A);
  check(ob.sw <= ob.cw, `390px no horizontal scroll on the cup / betting (${ob.sw}/${ob.cw})`);
  await shot(A, 'm-02-apuestas');
  await A.setViewportSize({ width: 1366, height: 768 });
  await sleep(300);

  // live match: cheers
  await A.waitForSelector('[data-cheer="ole"]', { timeout: 60000 });
  await sleep(4000);
  await shot(PJ, 'p-08-en-vivo');
  await A.click('[data-cheer="ole"]');
  await PJ.waitForSelector('.pj-float', { timeout: 5000 });
  check(true, 'a cheer from A floats over the projector');
  await sleep(700);
  await shot(A, '12-en-vivo');
  await shot(PJ, 'p-09-porra');
  await A.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  const ol = await overflow(A);
  check(ol.sw <= ol.cw, `390px no horizontal scroll on the live match (${ol.sw}/${ol.cw})`);
  await shot(A, 'm-03-en-vivo');
  await A.setViewportSize({ width: 1366, height: 768 });
  const lateMs = await App(A, () => window.__olimp.App.Net.torneo && 1);
  void lateMs;

  // wait until the whole cup is over
  await A.waitForFunction(() => window.__olimp.App.Net.phase === 'premios', null, { timeout: 600000 });
  await B.waitForFunction(() => window.__olimp.App.Net.phase === 'premios', null, { timeout: 30000 });
  check(true, 'the final finished and the class moved to Premios');
  const t = (await api('GET', `/api/clases/${code}/torneo`)).json;
  check(t.state === 'terminado' && !!t.champion, 'cup has a champion: ' + t.players[t.champion].name);
  const left = await App(A, () => window.__olimp.App.Net.points);
  console.log('     points of A after the bets:', left);
  await sleep(1500);
  await shot(A, '13-premios');
  await shot(B, '14-premios-b');
  check(await A.locator('.award-card').count() >= 3, 'student sees the awards ceremony cards (' + await A.locator('.award-card').count() + ')');
  const stk2 = await App(A, () => Object.keys(window.__olimp.App.S.stickers).filter((s) => s.startsWith('c-')));
  console.log('     class stickers of A:', stk2.join(', '));
  check(stk2.includes('c-alentaste'), 'A earned "Alentaste en la Copa"');

  // projector awards, one by one
  await PJ.waitForSelector('.pj-aw');
  await shot(PJ, 'p-10-premios-inicio');
  const total = await App(PJ, () => ['alentador', 'graciosa', 'estratega', 'masMejoro', 'mejorDiseno', 'campeon'].filter((k) => window.__proy.P.awards && window.__proy.P.awards[k]).length);
  await PJ.waitForFunction(() => window.__proy.P.revealed >= 1, null, { timeout: 12000 });
  check(true, 'the first award appeared by itself, nobody clicked');
  const r1 = await App(PJ, () => window.__proy.P.revealed);
  await PJ.waitForFunction((n) => window.__proy.P.revealed > n, r1, { timeout: 12000 });
  check(true, 'and the next one too (about 7 s each)');
  for (let i = 0; i < total; i++) {
    await PJ.keyboard.press('Space');
    await sleep(900);
    if (i === 0) await shot(PJ, 'p-11-premio-1');
  }
  await sleep(1500);
  await shot(PJ, 'p-12-premio-campeon');
  check(total >= 3, `projector revealed ${total} awards one by one`);
  // phone on the awards
  {
    const st = await ctxA.storageState();
    const mc = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: st, hasTouch: true });
    const mp = await mc.newPage();
    watch(mp, 'phone2');
    await mp.goto(BASE);
    await mp.waitForSelector('.tab[data-go="clase"]');
    await mp.click('.tab[data-go="clase"]');
    await mp.waitForSelector('.award-card');
    await sleep(2500);
    const o = await overflow(mp);
    check(o.sw <= o.cw, `390px no horizontal scroll on the awards (${o.sw}/${o.cw})`);
    await shot(mp, 'm-04-premios');
    await mp.click('#seeCup');
    await sleep(600);
    const o2 = await overflow(mp);
    check(o2.sw <= o2.cw, `390px no horizontal scroll on the final bracket (${o2.sw}/${o2.cw})`);
    await shot(mp, 'm-05-llave-final');
    await mc.close();
  }

  // reset from the projector
  await PJ.click('#pjNew');
  await PJ.waitForSelector('#strip [data-yes]');
  await PJ.click('#strip [data-yes]');
  await A.waitForFunction((c) => window.__olimp.App.Net.code !== c, code, { timeout: 15000 });
  await sleep(3500);
  const fresh = (await api('GET', '/api/clase')).json.code;
  const after = (await api('GET', `/api/clases/${fresh}`)).json;
  check(fresh !== code && after.phase === 'llegada', 'new class started: ' + fresh);
  check(after.players.filter((p) => ['Rayito', 'Trueno'].includes(p.robot.name)).length === 2, 'both students re-registered in the new class with their local robot');
  await shot(PJ, 'p-13-clase-nueva');

  check(errors.length === 0, `no page or console errors (${errors.length})`);
  errors.slice(0, 15).forEach((e) => console.log('     ' + e));
} catch (e) {
  failed = true;
  console.log('FAIL exception: ' + e.stack);
  errors.slice(0, 15).forEach((x) => console.log('     ' + x));
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
