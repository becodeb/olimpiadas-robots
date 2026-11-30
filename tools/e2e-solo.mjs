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

const server = spawn('node', ['server/server.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(tmpdir(), 'olimp-')) }, stdio: 'ignore' });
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
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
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
  await page.waitForSelector('.train');
  check((await mission(page)).id === 'pintar', 'after ¡Listo! mission is "Pintalo"');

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
  await page.click('#mGo');
  await page.waitForSelector('#situCv');
  await sleep(400);
  await shot(page, '04-entrenar-primera');
  for (let i = 0; i < 5; i++) {
    await page.waitForSelector('.act:not([disabled])');
    await page.locator('.act').nth([0, 3, 2, 1, 4][i]).click();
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
  await page.waitForSelector('.end-overlay', { timeout: 120000 });
  await sleep(700);
  await shot(page, '11-duelo-final');
  check((await mission(page)).id === 'corregir', 'after the duel mission is "corregilo"');

  // 5. Replay + correction
  await page.click('#mGo');
  await page.waitForSelector('[data-fix]');
  await sleep(400);
  await shot(page, '12-repeticion');
  await page.locator('[data-fix]').nth(1).click();
  await sleep(400);
  await shot(page, '13-repeticion-corregida');
  const m5 = await mission(page);
  check(m5.id === 'ganar-tornado', 'after the correction mission is "Ganale a Tornado" (' + m5.id + ')');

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
  await mctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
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
  await mp.click('.tab[data-go="entrenar"]');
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
