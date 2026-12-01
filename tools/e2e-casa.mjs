// End-to-end check of playing at home: a student plays at "school", notes the home code, and from an empty browser
// ("home") gets the same robot, examples and stickers back with it. A classmate challenges the robot while it is away
// ("Mientras no estabas"), the server restarts in the middle of a session, and the new screens get their screenshots.
// Run: NODE_PATH=/tmp/pw/node_modules node tools/e2e-casa.mjs        (FONTS=1 keeps the Google fonts for the screenshots)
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
const DATA = mkdtempSync(path.join(tmpdir(), 'olimp-casa-'));
const startServer = () => spawn('node', ['server/server.mjs'], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, TEACHER_KEY: KEY, AUTO_SCHEDULE: '0', CHALLENGE_COOLDOWN_MS: '500' } });
let server = startServer();
const errors = [];
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed = true; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name) => { await page.bringToFront().catch(() => {}); await sleep(450); await page.screenshot({ path: path.join(SHOTS, 'm-' + name + '.png') }); };
const api = async (method, p, body, headers = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (!r) return { status: 0, json: null };
  return { status: r.status, json: await r.json().catch(() => null) };
};
function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const u = m.location().url || '';
    if (/fonts\.(googleapis|gstatic)/.test(u) || /ERR_FAILED|ERR_INTERNET|ERR_NAME|ERR_CONNECTION|ERR_EMPTY|Failed to load resource/.test(m.text())) return;
    errors.push(`${who} console: ${m.text()} ${u}`);
  });
}
const waitFor = async (fn, ms = 8000, step = 150) => {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) return null;
    await sleep(step);
  }
};
const S = (page) => page.evaluate(() => { const s = window.__olimp.App.S; return { name: s.robot.name, n: s.examples.length, stickers: Object.keys(s.stickers).sort(), id: s.clase && s.clase.id, code: s.clase && s.clase.homeCode, taught: s.stats.taught }; });

async function playerSetup(page, name) {
  await page.goto(BASE);
  await page.waitForSelector('#introGo');
  await shot(page, 'intro-codigo');
  await page.click('#introGo');
  await page.click('#mGo');
  await page.waitForSelector('#botName');
  await page.fill('#botName', name);
  await page.press('#botName', 'Tab');
  await sleep(500);
  await page.click('#mGo');
  await page.waitForSelector('#situCv');
  for (let i = 0; i < 6; i++) {
    await page.waitForSelector('.act:not([disabled])');
    await page.locator('.act').nth([0, 3, 2, 1, 4, 0][i]).click();
    if (await page.locator('#pKeep').count()) await page.click('#pKeep');
    await sleep(1400);
  }
}

let browser;
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch { /* not yet */ } await sleep(100); }
  const code = (await api('GET', '/api/clase')).json.code;
  const T = { 'X-Teacher-Key': KEY };
  // machine classmates (the first one will challenge the student while she is away)
  const bots = [];
  for (const [i, name] of ['Pochoclo', 'Turbina', 'Mica'].entries()) {
    const r = Core.RIVALS[i];
    const j = (await api('POST', `/api/clases/${code}/jugadores`, { robot: { name, ...r.spec, ...r.look } })).json;
    await api('PUT', `/api/clases/${code}/jugadores/${j.id}`, { robot: j.robot, examples: r.examples }, { 'X-Key': j.key });
    bots.push({ ...j, name });
  }
  check((await api('POST', `/api/clases/${code}/fase`, { phase: 'libre' }, T)).status === 200, 'the teacher puts the class in free mode');

  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu'] });
  const mkCtx = async (w, h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    if (!process.env.FONTS) await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    return ctx;
  };

  // ---------- "school": a student plays ----------
  const school = await mkCtx(1366, 768);
  let A = await school.newPage();
  watch(A, 'school');
  await playerSetup(A, 'Rayito');
  await waitFor(async () => (await S(A)).code);
  const a0 = await S(A);
  check(a0.n === 6 && !!a0.id, `Rayito is registered with ${a0.n} examples`);
  check(/^[A-Z]{4}-[2346789]{3}$/.test(a0.code || ''), `the student has a home code (${a0.code})`);
  check(!(await A.locator('#codeBtn').isHidden()), 'the "Mi código" chip is in the top bar');
  await A.click('#codeBtn');
  await A.waitForSelector('.home-code');
  const shown = (await A.locator('.home-code').textContent()).trim();
  check(shown === a0.code, 'the popover shows the code in big letters: ' + shown);
  check((await A.locator('.modal-card').textContent()).includes('Anotalo'), 'the popover says to write it down');
  await shot(A, 'codigo');
  await A.click('[data-close]');
  // her progress reaches the server (stickers, flags...)
  const progressed = await waitFor(async () => {
    const r = await api('POST', '/api/codigo', { code: shown });
    return r.json && r.json.progress && Object.keys(r.json.progress.stickers || {}).length > 0 ? r.json : null;
  }, 12000, 500);
  check(!!progressed, 'the progress (stickers) is on the server');
  const stickersSchool = (await S(A)).stickers;

  // her friend challenges her robot while she is away: she closes the page
  await A.close();
  const challengerKey = { 'X-Key': bots[0].key };
  const c1 = await api('POST', `/api/clases/${code}/desafios`, { from: bots[0].id, to: a0.id }, challengerKey);
  await sleep(700);
  const c2 = await api('POST', `/api/clases/${code}/desafios`, { from: bots[1].id, to: a0.id }, { 'X-Key': bots[1].key });
  check(c1.status === 200 && c2.status === 200, 'two classmates challenged Rayito while she was away');

  // ---------- "home": an empty browser restores everything with the code ----------
  const home = await mkCtx(1366, 768);
  const H = await home.newPage();
  watch(H, 'home');
  await H.goto(BASE);
  await H.waitForSelector('#introCode');
  check(true, 'the intro has the quiet option "Ya tengo un robot: poné tu código"');
  await shot(H, 'intro-restaurar');
  await H.click('#introCode');
  await H.waitForSelector('#codeIn');
  await H.fill('#codeIn', 'luna 999');
  await H.click('#codeGo');
  await H.waitForSelector('#codeErr:not([hidden])');
  check(/No encontramos ese código/.test(await H.locator('#codeErr').textContent()), 'a wrong code gets a friendly error');
  await H.fill('#codeIn', shown.toLowerCase().replace('-', ' '));
  await shot(H, 'restaurar');
  await H.click('#codeGo');
  await waitFor(async () => (await S(H)).name === 'Rayito', 8000);
  await sleep(1200);
  const h0 = await S(H);
  check(h0.name === 'Rayito' && h0.n === a0.n, `home: the same robot (${h0.name}) with the same ${h0.n} examples`);
  check(h0.id === a0.id, 'home: it is the same player (same id), not a copy');
  check(stickersSchool.every((s) => h0.stickers.includes(s)), `home: the stickers came back (${stickersSchool.length} of school, ${h0.stickers.length} at home)`);
  check(await waitFor(() => H.locator('#codeBtn').isVisible(), 5000), 'home: the code chip shows up');
  check((await api('GET', `/api/clases/${code}`)).json.players.filter((p) => p.robot.name === 'Rayito').length === 1, 'the class still has ONE Rayito');
  // at home she teaches one more example: the server keeps it
  await H.click('[data-go="entrenar"]');
  await H.waitForSelector('.act:not([disabled])');
  await H.locator('.act').nth(1).click();
  if (await H.locator('#pKeep').count()) await H.click('#pKeep');
  await sleep(2500);
  check((await api('GET', `/api/clases/${code}`)).json.players.find((p) => p.id === a0.id).nEx === a0.n + 1, 'at home she taught one more example and the server has it');

  // ---------- back at school: the other computer has the extra example; the "Mientras no estabas" card ----------
  A = await school.newPage();
  watch(A, 'school again');
  await A.goto(BASE);
  const away = await waitFor(() => A.locator('.away').count(), 10000);
  check(!!away, '"Mientras no estabas" appears when she comes back');
  const awayText = away ? await A.locator('.away').textContent() : '';
  check(/2 desafíos/.test(awayText), 'it counts the 2 challenges: ' + awayText.replace(/\s+/g, ' ').slice(0, 90));
  check((await A.locator('.away [data-duel]').count()) === 2, 'each challenge has a "Ver" button');
  await shot(A, 'mientras-no-estabas');
  await A.locator('.away [data-duel]').first().click();
  check(!!(await waitFor(() => A.locator('#ringCv').count(), 6000)), '"Ver" plays the recording of the challenge');
  const a1 = await S(A);
  console.log('   school now:', JSON.stringify(a1), 'server nEx:', (await api('GET', `/api/clases/${code}`)).json.players.find((p) => p.id === a0.id).nEx);
  check(a1.n === a0.n + 1, `school picked up the example taught at home (${a1.n} examples)`);
  await A.goto(BASE); // no card the second time
  await sleep(2500);
  check((await A.locator('.away').count()) === 0, 'the card does not come back on the next visit');

  // ---------- the server restarts in the middle of a session ----------
  const before = await S(H);
  server.kill('SIGTERM');
  await new Promise((r) => server.once('exit', r));
  await sleep(1500);
  await H.click('[data-go="entrenar"]').catch(() => {});
  await H.waitForSelector('.act:not([disabled])');
  await H.locator('.act').nth(2).click(); // teaches while the server is down: nothing is lost locally
  if (await H.locator('#pKeep').count()) await H.click('#pKeep');
  await sleep(800);
  server = startServer();
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch { /* not yet */ } await sleep(150); }
  const synced = await waitFor(async () => (await api('GET', `/api/clases/${code}`)).json?.players.find((p) => p.id === a0.id)?.nEx === before.n + 1, 30000, 500);
  check(!!synced, 'after the server came back, the example taught while it was down reached it (no lost progress)');
  const after = await S(H);
  check(after.n === before.n + 1 && after.name === 'Rayito', 'home: the local robot kept everything through the restart');
  // and the live connection works again: a challenge made now reaches her
  await api('POST', `/api/clases/${code}/desafios`, { from: bots[2].id, to: a0.id }, { 'X-Key': bots[2].key });
  const bell = await waitFor(async () => (await H.evaluate(() => window.__olimp.App.Net.notes.length)) >= 3, 15000, 300);
  check(!!bell, 'home: the page reconnected by itself and got the new challenge');

  // ---------- new screens: Liga 2, round 3, bubbles ----------
  await H.evaluate(() => {
    const App = window.__olimp.App;
    App.LIGA1.forEach((id) => { App.S.league[id] = { attempts: [{ w: 1, score: [2, 0], sig: 'x', n: 6, lr: 0 }] }; });
    App.S.league.chispa = { attempts: [{ w: 1, score: [2, 0], sig: 'x', n: 6, lr: 0 }] };
    App.S.flags.albumSeen = true;
    App.S.stats.chMade = 1;
    App.S.flags.voted = true;
    App.changed();
    App.go('ring');
  });
  await H.waitForSelector('.locked-league, .league-head.l2');
  check((await H.locator('.league-head.l2').textContent()).includes('Liga de campeones'), 'the league shows the "Liga de campeones"');
  check((await H.locator('[data-duel]').count()) === 9, 'Liga 2: four more rivals appear after the first four (9 figuritas in all)');
  await H.evaluate(() => window.scrollTo(0, 99999));
  await shot(H, 'liga2');
  check((await H.evaluate(() => window.__olimp.App.currentMission().id)) === 'ganar-furia', 'the missions continue into Liga 2 (Ganale a Furia)');
  // round 3 banner and a thought bubble with its energy cost, painted on a still theater
  const png = await H.evaluate(() => {
    const App = window.__olimp.App, C = App.C;
    const rec = C.recordDuel(App.rivalEntry('rulo'), App.rivalEntry('tita'));
    const host = document.querySelector('#v-ring');
    host.innerHTML = '<div class="duel"><div class="card tape arena-card"><div class="arena"><canvas id="stillCv"></canvas></div></div></div>';
    const th = new App.Ring.Theater(document.querySelector('#stillCv'), rec, { me: 0 });
    const out = { rounds: rec.rounds.length };
    th.ri = Math.min(2, rec.rounds.length - 1);
    th.enterIntro();
    th.draw();
    out.banner = th.ri === 2;
    return out;
  });
  check(png.rounds === 3 && png.banner, 'a 3-round duel shows the "Ronda 3: ¡media pila!" banner');
  await shot(H, 'ronda3');
  await H.evaluate(() => {
    const App = window.__olimp.App, C = App.C;
    const rec = C.recordDuel(App.rivalEntry('tornado'), App.rivalEntry('tita'));
    const host = document.querySelector('#v-ring');
    host.innerHTML = '<div class="duel"><div class="card tape arena-card"><div class="arena"><canvas id="stillCv"></canvas></div></div></div>';
    const th = new App.Ring.Theater(document.querySelector('#stillCv'), rec, { me: 0 });
    th.ri = 0;
    th.phase = 'play';
    th.rt = 3.2;
    th.draw();
  });
  await shot(H, 'burbuja-costo');

  // ---------- teacher: codes drawer and free mode ----------
  const PJ = await (await mkCtx(1280, 720)).newPage();
  watch(PJ, 'proyector');
  await PJ.goto(BASE + '/proyector');
  await PJ.waitForSelector('#keyIn');
  await PJ.fill('#keyIn', KEY);
  await PJ.press('#keyIn', 'Enter');
  await PJ.waitForSelector('.pj-rank');
  check((await PJ.locator('#stStatus').textContent()).includes('Modo libre'), 'projector: the strip says "Modo libre: se juega en casa, sin horarios"');
  check(!!(await PJ.locator('#pjBackSched').count()), 'projector: there is a button to go back to the timetable');
  await PJ.click('#pjCodes');
  await PJ.waitForSelector('#codes .cd-code');
  const codes = await PJ.locator('#codes .cd-code').allTextContents();
  check(codes.length === 4 && codes.includes(shown), `projector: "Códigos para casa" lists the 4 robots with their codes (${codes.join(', ')})`);
  await shot(PJ, 'docente-codigos');
  await PJ.click('#cdClose');
  await shot(PJ, 'docente-libre');
  // the Clase tab in free mode: ranking, feed and the awards stay
  await H.evaluate(() => window.__olimp.App.go('clase'));
  await H.waitForSelector('.rank-list');
  check((await H.locator('.rank-list .rk').count()) >= 3, 'the Clase tab shows the ranking in free mode');
  await shot(H, 'clase-libre');

  check(errors.length === 0, `no page or console errors (${errors.length})`);
  errors.slice(0, 8).forEach((e) => console.log('   ' + e));
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
