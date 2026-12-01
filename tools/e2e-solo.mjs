// End-to-end check of the solo flow: follows ONLY the mission bar's big button, then checks 390 px layouts.
// Run: NODE_PATH=/tmp/pw/node_modules node tools/e2e-solo.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3921;
const BASE = `http://127.0.0.1:${PORT}/`;
const SHOTS = path.join(root, 'shots');
mkdirSync(SHOTS, { recursive: true });

const server = spawn('node', ['server/server.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(tmpdir(), 'olimp-')), AUTO_SCHEDULE: '0' }, stdio: 'ignore' });
const errors = [];
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed = true; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not yet */ }
    await sleep(100);
  }
  throw new Error('server did not start');
}
function watch(page) {
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const u = m.location().url || '';
    if (/fonts\.(googleapis|gstatic)/.test(u) || /ERR_FAILED|ERR_INTERNET|ERR_NAME/.test(m.text())) return;
    errors.push('console: ' + m.text());
  });
}
async function mission(page) {
  return page.evaluate(() => ({ id: window.__olimp.App.currentMission().id, text: document.querySelector('.m-text').textContent.trim(), btn: document.querySelector('#mGo').textContent.trim() }));
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

let browser;
try {
  await waitServer();
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  if (!process.env.FONTS) await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  watch(page);
  await page.goto(BASE);
  await page.waitForSelector('#introGo');
  await sleep(500);
  await shot(page, '01-intro');
  await page.click('#introGo');
  check((await mission(page)).id === 'piezas', 'mission 1 is "Elegí las piezas"');
  await sleep(300);
  await shot(page, '02-taller');

  // 1. Taller: the mission button becomes "¡Listo!"
  await page.click('#mGo');
  await page.waitForSelector('#botName');
  check((await mission(page)).id === 'pintar', 'after ¡Listo! mission is "Pintalo" and the Pintar tab is open');

  // 2. Pintar: the mission button opens the tab; typing a name completes it
  await page.click('#mGo');
  await page.waitForSelector('#botName');
  await page.click('[data-lookopt="face:picaro"]');
  await page.click('[data-lookopt="calco:rayo"]');
  await page.click('[data-lookopt="accesorio:corona"]');
  await page.click('[data-color="body:#8E4EC6"]');
  await page.fill('#botName', 'Rayito');
  await page.press('#botName', 'Tab');
  await sleep(400);
  await shot(page, '03-taller-pintar');
  check((await mission(page)).id === 'ensenar', 'after naming mission is "Enseñale 5"');

  // 3. Entrenar: 5 examples
  await page.evaluate(() => localStorage.removeItem('olimpiadas-tour-v1')); // the quick visit in step 1 may have started the tour
  await page.click('#mGo');
  await page.waitForSelector('#situCv');
  // 3a. first-time tour: the 6 moves are shown one by one, it can be skipped, it never blocks
  await page.waitForSelector('#v-entrenar[data-tour="on"]', { timeout: 5000 });
  check(true, 'the first-time tour starts on the first visit with 0 examples');
  const seenActs = new Set();
  for (let i = 0; i < 60; i++) {
    const pv = await page.evaluate(() => ({ a: document.querySelector('#situCv').dataset.pv, f: +document.querySelector('#situCv').dataset.pvFrame || 0 }));
    if (pv.a) seenActs.add(pv.a);
    if (pv.a === 'esquivar' && pv.f >= 12 && pv.f <= 24) { await shot(page, 'a-tour'); break; }
    await sleep(80);
  }
  check(seenActs.has('empujar') && seenActs.has('rodear') && seenActs.has('esquivar'), 'the tour walks through the moves in order (' + [...seenActs].join(',') + ')');
  check((await page.locator('.act:not([disabled])').count()) === 6, 'the tour never disables the action buttons');
  await page.click('#tourSkip');
  check((await page.locator('#v-entrenar[data-tour="on"]').count()) === 0, '"Saltar" ends the tour');
  await sleep(300);
  check(!(await page.evaluate(() => document.querySelector('#situCv').dataset.pv)), 'no preview keeps running after the tour ends');
  await shot(page, 'a-scoreboard');
  const sb = await page.evaluate(() => ({ n: document.querySelectorAll('.scoreboard .sc').length, t: document.querySelector('.scoreboard').textContent }));
  check(sb.n === 2 && /\d+ %/.test(sb.t) && /\d+ s/.test(sb.t), 'the scoreboard shows battery % and seconds (' + sb.t.replace(/\s+/g, ' ').trim() + ')');

  // 3b. hover each action: the preview plays and the caption changes
  const caps = new Set();
  for (const a of ['empujar', 'rodear', 'esquivar', 'centro', 'esperar', 'herramienta']) {
    await page.hover(`[data-act="${a}"]`);
    await sleep(350);
    const f1 = await page.evaluate(() => document.querySelector('#situCv').dataset.pvFrame);
    await sleep(350);
    const st = await page.evaluate(() => ({ a: document.querySelector('#situCv').dataset.pv, f: document.querySelector('#situCv').dataset.pvFrame, cap: document.querySelector('#actCap').textContent.trim() }));
    caps.add(st.cap);
    check(st.a === a && st.f !== f1 && st.cap.length > 8, `hover ${a}: preview runs (frame ${f1} -> ${st.f}), caption "${st.cap}"`);
    if (a === 'esquivar' || a === 'centro') { await sleep(150); await shot(page, 'a-preview-' + a); }
  }
  check(caps.size === 6, 'six different captions');
  await page.mouse.move(5, 400);
  await sleep(300);
  check(!(await page.evaluate(() => document.querySelector('#situCv').dataset.pv)) && /mouse|Tocá/.test(await page.locator('#actCap').textContent()), 'leaving the button stops the preview and shows the hint');
  await page.focus('[data-act="rodear"]');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await sleep(300);
  check((await page.evaluate(() => document.querySelector('#situCv').dataset.pv)) === 'rodear', 'keyboard focus also plays the preview');
  await page.evaluate(() => document.activeElement.blur());
  await page.mouse.move(5, 400);
  await sleep(200);
  await shot(page, '04-entrenar-primera');
  for (let i = 0; i < 5; i++) {
    await page.waitForSelector('.act:not([disabled])');
    await page.locator('.act').nth(0).click(); // "Empujar" five times: the robot Chispa is built to beat
    if (await page.locator('#pKeep').count()) await page.click('#pKeep');
    if (i === 1) { await sleep(300); await shot(page, '05-entrenar-ding'); }
    await sleep(1400);
  }
  await page.waitForSelector('.act:not([disabled])');
  await shot(page, '06-entrenar-memoria');
  const m3 = await mission(page);
  check(m3.id === 'chispa', 'after 5 examples mission is "Probalo contra Chispa" (' + m3.id + ')');
  await page.click('#seeBrain');
  await page.waitForSelector('.sheet-panel');
  await sleep(500);
  await shot(page, '07-cerebro-mapa');
  await page.click('[data-ltab="ejemplos"]');
  await sleep(300);
  await shot(page, '08-cerebro-ejemplos');
  await page.click('[data-ltab="codigo"]');
  await sleep(200);
  await shot(page, '09-cerebro-codigo');
  await page.keyboard.press('Escape');
  check(await page.locator('#sheet').isHidden(), 'Esc closes the brain sheet');

  // 4. Duel vs Chispa at ×2
  await page.click('#mGo');
  await page.waitForSelector('#ringCv');
  await page.click('#spd');
  await sleep(2500);
  await shot(page, '10-duelo-ronda');
  const hud = await page.evaluate(() => ({ a: document.querySelector('#sbpA').textContent.trim(), b: document.querySelector('#sbpB').textContent.trim(), c: document.querySelector('#clock').textContent, tall: document.querySelectorAll('.arena-row .sb-svg').length, left: document.querySelector('.arena-row').firstElementChild.id }));
  check(/\d+ %/.test(hud.a) && /\d+ %/.test(hud.b) && hud.tall === 2 && hud.left === 'sbatA', `the duel shows a tall battery on each side (${hud.a} / ${hud.b}) and the clock (${hud.c})`);
  await shot(page, 'a-duel-hud');
  await page.waitForSelector('.end-overlay', { timeout: 120000 });
  await sleep(700);
  await shot(page, '11-duelo-final');
  check(/Perdiste|PERDISTE/i.test(await page.locator('.stamp-res').innerText()), 'Chispa beats a robot that only knows "Empujar"');
  check((await page.locator('#toWhy.go').count()) === 1 && (await page.locator('#goOn').count()) === 0, 'after a loss "Ver por qué" is the big button');
  check((await mission(page)).id === 'corregir' && /perdió/.test((await mission(page)).text), 'after the lost duel the mission is "Mirá por qué perdió y corregilo"');

  // 5. Replay + correction
  await page.click('#mGo');
  await page.waitForSelector('[data-fix]');
  await sleep(400);
  await shot(page, '12-repeticion');
  check((await page.locator('#why .scoreboard').count()) === 1, 'the replay key moment shows the battery/time scoreboard');
  await shot(page, 'a-replay');
  await page.locator('[data-fix]').nth(1).click();
  await sleep(400);
  await shot(page, '13-repeticion-corregida');
  const m5 = await mission(page);
  check(m5.id === 'corregir' && /revancha/i.test(m5.text), 'after the correction the mission is the rematch with Chispa (' + m5.text + ')');

  // 5b. a robot that learned to wait and to leave the edge (seeded, as if the kid had taught it) wins cleanly
  await page.evaluate(() => {
    const App = window.__olimp.App, C = App.C, rng = C.rngFrom(77);
    App.S.examples = [];
    for (let i = 0; i < 8; i++) {
      const s = C.makeSituation(rng);
      App.S.examples.push({ id: 100 + i, f: s.f, a: s.f[3] < 0.15 ? 'centro' : 'esperar', g: { me: { x: s.me.x, y: s.me.y, h: s.me.h }, rv: { x: s.rv.x, y: s.rv.y, h: s.rv.h, vx: s.rv.vx, vy: s.rv.vy } } });
    }
    App.invalidate();
    App.changed();
  });
  await page.click('#mGo');
  await page.waitForSelector('#ringCv');
  await page.click('#spd');
  await page.waitForSelector('.end-overlay', { timeout: 120000 });
  await sleep(700);
  await shot(page, 'a-win-clean');
  check(/GANASTE/.test(await page.locator('.stamp-res').innerText()) && (await page.locator('#goOn').count()) === 1, 'a clean win celebrates with "¡Seguir!" and "Ver por qué" is still there');
  check((await page.locator('#toWhy').count()) === 1, '"Ver por qué" is available after a win too');
  const m5b = await mission(page);
  check(m5b.id === 'ganar-tornado', 'after the clean win the mission is "Ganale a Tornado" (' + m5b.id + ')');

  // 6. Tornado duel (mission button), then the album
  await page.click('#mGo');
  await page.waitForSelector('#ringCv');
  await page.click('#spd');
  await page.waitForSelector('.end-overlay', { timeout: 120000 });
  await sleep(700);
  await shot(page, '14-duelo-tornado');
  const afterT = await mission(page);
  console.log('     after Tornado: "' + afterT.text + '" / "' + afterT.btn + '"');
  await page.click('.tab[data-go="ring"]');
  await page.waitForSelector('.figus');
  await sleep(400);
  await shot(page, '15-liga');
  await page.click('.tab[data-go="album"]');
  await page.waitForSelector('.album');
  await sleep(4200);
  await shot(page, '16-album');
  const earned = await page.evaluate(() => Object.keys(window.__olimp.App.S.stickers).length);
  check(earned >= 5, `album has ${earned} stickers`);

  // 390 px: no horizontal overflow on every tab (and the sheet)
  const state = await ctx.storageState();
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: state, hasTouch: true });
  if (!process.env.FONTS) await mctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const mp = await mctx.newPage();
  watch(mp);
  await mp.goto(BASE);
  await sleep(500);
  for (const [tab, extra] of [['taller', null], ['taller', 'pintar'], ['entrenar', null], ['ring', null], ['album', null]]) {
    await mp.click(`.tab[data-go="${tab}"]`);
    if (extra) await mp.click(`[data-ttab="${extra}"]`);
    await sleep(500);
    const w = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    check(w.sw <= w.cw, `390px no horizontal scroll on ${tab}${extra ? '/' + extra : ''} (${w.sw}/${w.cw})`);
    await shot(mp, `m-${tab}${extra ? '-' + extra : ''}`);
  }
  // long press on touch: shows the preview and must NOT teach; a normal tap still teaches
  await mp.click('.tab[data-go="entrenar"]');
  await mp.waitForSelector('.act:not([disabled])');
  const cdp = await mctx.newCDPSession(mp);
  await mp.locator('[data-act="esquivar"]').scrollIntoViewIfNeeded();
  const box = await mp.locator('[data-act="esquivar"]').boundingBox();
  const px = box.x + box.width / 2, py = box.y + box.height / 2;
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const nEx = () => mp.evaluate(() => window.__olimp.App.S.examples.length);
  const n0 = await nEx();
  await touch('touchStart', [{ x: px, y: py }]);
  await sleep(600);
  const lp = await mp.evaluate(() => document.querySelector('#situCv').dataset.pv);
  check((await mp.locator('#peek #peekCv').count()) === 1, 'on a phone the long press floats a copy of the situation');
  await shot(mp, 'a-longpress');
  await touch('touchEnd', []);
  await sleep(300);
  check((await mp.locator('#peek').count()) === 0, 'the floating copy goes away on release');
  check(lp === 'esquivar' && (await nEx()) === n0, `long press shows the preview (${lp}) without teaching (${n0} -> ${await nEx()})`);
  await touch('touchStart', [{ x: px, y: py }]);
  await sleep(80);
  await touch('touchEnd', []);
  await sleep(300);
  check((await nEx()) === n0 + 1, 'a normal tap still teaches');
  await sleep(1300);
  const wt = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check(wt.sw <= wt.cw, `390px no horizontal scroll with scoreboard and caption (${wt.sw}/${wt.cw})`);
  await shot(mp, 'a-m-entrenar');
  await mp.click('#seeBrain');
  await sleep(500);
  const ws = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check(ws.sw <= ws.cw, `390px no horizontal scroll with the brain sheet (${ws.sw}/${ws.cw})`);
  await shot(mp, 'm-cerebro');
  await mp.keyboard.press('Escape');
  await mp.click('#mGo').catch(() => {});
  await sleep(2500);
  await shot(mp, 'm-duelo');
  const wd = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check(wd.sw <= wd.cw, `390px no horizontal scroll in the duel (${wd.sw}/${wd.cw})`);

  check(errors.length === 0, `no page or console errors (${errors.length})`);
  errors.slice(0, 10).forEach((e) => console.log('     ' + e));
} catch (e) {
  failed = true;
  console.log('FAIL exception: ' + e.stack);
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
