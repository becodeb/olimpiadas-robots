/* clase.js — class mode: finds the class, registers the robot, keeps the brain synced, listens to the server (SSE),
   draws the "Clase" tab (classmates, challenges, votes, feed) and the class missions, stickers and notifications.
   If the server is unreachable the app stays in solo mode and retries every 20 s. */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons, K = window.ClassKit;
  const { $, $$, esc } = App;
  if (App.demo) return; // the demo ("/?muestra") never looks for the class: no registration, no sync, no events

  const Net = (App.Net = {
    code: null, phase: null, avisoEndsAt: null, players: new Map(), feed: [], duels: [], classExamples: 0,
    torneo: null, awards: null, offset: 0, points: 100, myBets: {}, myVote: null, notes: [],
    showCup: false, busy: false, es: null, backoff: 1000, lastSig: null, syncTimer: 0, registering: false, frozen: false,
    lastProgSig: null, progTimer: 0, reconciled: false, brainReady: false, awayDone: false, hiddenAt: 0,
  });
  const cl = () => (App.S.clase = App.S.clase || {});
  Net.awayBase = App.S.lastSeenAt || 0; // when this browser was last used: what "Mientras no estabas" counts from
  const registered = () => !!(cl().id && cl().code === Net.code);
  const me = () => (registered() ? Net.players.get(cl().id) || null : null);
  Net.registered = registered;
  Net.me = me;
  Net.serverNow = () => Date.now() + Net.offset;
  Net.myId = () => (registered() ? cl().id : null);

  /* ---------- http ---------- */
  async function api(method, path, body, o) {
    o = o || {};
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeout || 8000);
    try {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (o.key) headers['X-Key'] = o.key;
      const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
      let json = null;
      try { json = await res.json(); } catch (e) { /* no body */ }
      return { ok: res.ok, status: res.status, json };
    } catch (e) {
      return { ok: false, status: 0, json: null };
    } finally {
      clearTimeout(timer);
    }
  }
  const mine = (method, path, body) => api(method, `/api/clases/${Net.code}${path}`, body, { key: cl().key });
  Net.api = api;
  Net.mine = mine;

  async function syncClock() {
    let best = null;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      const r = await api('GET', '/api/hora', undefined, { timeout: 4000 });
      const t1 = Date.now();
      if (r.ok && r.json && (!best || t1 - t0 < best.rtt)) best = { rtt: t1 - t0, offset: r.json.now - (t0 + t1) / 2 };
    }
    if (best) { Net.offset = best.offset; Net.clockSynced = true; }
  }
  /* Before the precise clock sync finishes, guess the offset from a server timestamp. */
  function softOffset(serverNow) {
    if (!Net.clockSynced) Net.offset = serverNow - Date.now() - 40;
  }

  /* ---------- state ---------- */
  let rafPending = false;
  function changed() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (App.view === 'clase' && App.views.clase) App.views.clase.render();
      renderBell();
      App.renderMission && App.renderMission();
      if (App.Copa) App.Copa.afterChange();
    });
  }
  Net.changed = changed;

  function applyState(st) {
    Net.players = new Map(st.players.map((p) => [p.id, p]));
    Net.feed = st.feed;
    Net.duels = st.duels;
    Net.classExamples = st.classExamples;
    Net.awards = st.awards || null;
    if (st.serverNow) softOffset(st.serverNow);
    applyPhase(st.phase, st.avisoEndsAt);
    if (st.torneo && !Net.torneo && (st.phase === 'torneo' || st.phase === 'premios' || st.phase === 'libre')) fetchTorneo();
    checkGoal();
  }
  async function loadState() {
    if (!Net.code) return;
    const r = await api('GET', `/api/clases/${Net.code}`);
    if (r.ok) {
      applyState(r.json);
      if (registered() && !Net.players.has(cl().id) && !cl().removed) lostPlayer();
      changed();
    } else if (r.status === 404) {
      recheckClass();
    }
  }
  async function fetchTorneo() {
    if (!Net.code) return;
    const r = await api('GET', `/api/clases/${Net.code}/torneo`);
    if (r.ok) {
      Net.torneo = r.json;
      Net.torneoAt = Date.now();
      softOffset(r.json.serverNow);
      if (App.Copa) App.Copa.onTorneo();
      changed();
    }
  }
  Net.fetchTorneo = fetchTorneo;

  const PHASE_TOAST = { entrenar: '¡A entrenar!', desafios: '¡Se abrieron los desafíos!', aviso: '¡Últimos minutos para entrenar!', torneo: '¡Empieza la Copa!', premios: '¡Hora de los premios!' };
  function applyPhase(phase, ends) {
    const prev = Net.phase;
    Net.phase = phase;
    Net.avisoEndsAt = ends || null;
    document.body.classList.toggle('copa', phase === 'torneo');
    if (prev === phase) return;
    if (phase === 'torneo') {
      Net.torneo = null;
      Net.showCup = false;
      fetchTorneo();
      App.go('clase');
    }
    if (phase === 'premios') {
      Net.showCup = false;
      if (!Net.torneo) fetchTorneo();
      loadState();
    }
    if (prev && PHASE_TOAST[phase]) {
      App.toast(PHASE_TOAST[phase], 3200);
      App.Snd.whistle();
    }
    if (App.view === 'clase') changed();
  }

  /* ---------- class goal ---------- */
  let lastGoal = null;
  function checkGoal() {
    const n = Net.classExamples;
    if (lastGoal !== null && n > lastGoal) {
      const hit = K.MILESTONES.find((m) => lastGoal < m && n >= m);
      if (hit) {
        App.toast(`¡Entre todos llegaron a ${hit} jugadas!`, 3500);
        App.Snd.fanfare();
      }
    }
    lastGoal = n;
  }

  /* ---------- registration and brain sync ---------- */
  const wantsToJoin = () => !!(App.S.flags.named || App.S.flags.pintarSkip || App.S.stats.taught >= 1);
  function badName() {
    const S = App.S;
    S.robot.name = App.DEFAULT_NAME;
    S.flags.named = false;
    S.flags.pintado = false;
    S.flags.pintarSkip = false;
    App.save();
    App.toast('Elegí otro nombre para tu robot.', 3800);
    App.renderNav();
    App.go('taller', 'pintar');
  }
  function adoptRobot(robot) {
    if (!robot || robot.name === App.S.robot.name) return;
    App.S.robot.name = robot.name;
    App.save();
    App.renderNav();
  }
  function clearRegistration() {
    Net.brainReady = false;
    Net.reconciled = false;
    App.S.clase = { seenAt: cl().seenAt || 0 };
    Net.lastSig = null;
    App.save();
  }
  function lostPlayer() {
    clearRegistration();
    maybeRegister();
  }
  async function register() {
    if (Net.registering || !Net.code || registered() || !wantsToJoin()) return;
    if (cl().removedName && cl().removedName === App.S.robot.name) return;
    Net.registering = true;
    try {
      const r = await api('POST', `/api/clases/${Net.code}/jugadores`, { robot: App.S.robot });
      if (r.ok) {
        App.S.clase = { code: Net.code, id: r.json.id, key: r.json.key, homeCode: r.json.homeCode, syncedAt: 0, seenAt: cl().seenAt || Date.now() };
        Net.brainReady = true; Net.reconciled = true; // a brand new player: the server has nothing to compare
        adoptRobot(r.json.robot);
        App.save();
        Net.lastSig = null;
        connectSSE();
        await syncNow();
        loadPrivate();
        loadState();
        App.changed();
        App.toast('¡Tu robot entró a la clase!', 2600);
      } else if (r.status === 400 && /otro nombre/i.test((r.json && r.json.error) || '')) badName();
      else if (r.status === 409) App.toast((r.json && r.json.error) || 'La clase está llena.', 3500);
    } finally {
      Net.registering = false;
    }
  }
  function maybeRegister() {
    if (Net.code && !registered() && wantsToJoin()) register();
  }
  const brainSig = () => JSON.stringify([App.S.robot, App.S.examples.map((e) => e.id + e.a)]);
  function scheduleSync() {
    if (!registered() || Net.frozen) return;
    if (brainSig() === Net.lastSig) return;
    clearTimeout(Net.syncTimer);
    Net.syncTimer = setTimeout(syncNow, 1500);
  }
  async function syncNow() {
    clearTimeout(Net.syncTimer);
    if (!registered() || Net.frozen || !Net.brainReady) return; // never send a brain before comparing it with the server's
    const sig = brainSig();
    if (sig === Net.lastSig) return;
    const r = await mine('PUT', `/jugadores/${cl().id}`, { robot: App.S.robot, examples: App.S.examples });
    if (r.ok) {
      Net.lastSig = sig;
      cl().syncedAt = r.json.updatedAt || cl().syncedAt || 0;
      App.save();
      adoptRobot(r.json.robot);
    } else if (r.status === 404 || r.status === 403) lostPlayer();
    else if (r.status === 409) { Net.frozen = true; Net.lastSig = sig; }
    else if (r.status === 400 && /otro nombre/i.test((r.json && r.json.error) || '')) badName();
  }
  Net.syncNow = syncNow;
  async function loadPrivate() {
    if (!registered()) return;
    const r = await mine('GET', `/jugadores/${cl().id}/privado`);
    if (r.ok) {
      Net.points = r.json.points;
      Net.myBets = r.json.myBets || {};
      Net.myVote = r.json.myVote || null;
      Net.notes = r.json.notifications || [];
      if (r.json.homeCode && cl().homeCode !== r.json.homeCode) { cl().homeCode = r.json.homeCode; App.save(); }
      if (Net.myVote) App.S.flags.voted = true;
      renderCodeBtn();
      changed();
      await reconcile(r.json);
      awayCheck();
    } else if (r.status === 404 || r.status === 403) lostPlayer();
  }
  Net.loadPrivate = loadPrivate;

  /* ---------- the same robot on two computers: the richer copy wins, nothing is thrown away ---------- */
  const exSig = (ex) => ex.map((e) => e.id + e.a).join();
  async function reconcile(priv) {
    if (Net.reconciled || !registered() || Net.frozen) return;
    Net.reconciled = true;
    if (priv.progress) App.progressIn(priv.progress, 'merge');
    const synced = cl().syncedAt || 0;
    if (!(priv.updatedAt > synced)) { Net.lastSig = Net.lastSig || brainSig(); return afterReconcile(); }
    const r = await api('GET', `/api/clases/${Net.code}/jugadores/${cl().id}/cerebro`);
    if (!r.ok) { Net.reconciled = false; return; }
    const S = App.S, remote = r.json;
    if (exSig(remote.examples) === exSig(S.examples) && remote.robot.name === S.robot.name) {
      cl().syncedAt = priv.updatedAt;
      Net.lastSig = brainSig();
    } else if (S.examples.length > remote.examples.length) {
      // this computer knows more (it was offline): it keeps its brain and the next sync sends it
      cl().syncedAt = priv.updatedAt;
      Net.lastSig = null;
    } else {
      // the other computer (home) taught more: bring it here, keeping a copy of what was here just in case
      if (S.examples.length) S.prev = { at: Date.now(), robot: S.robot, examples: S.examples };
      S.robot = remote.robot;
      S.examples = remote.examples;
      S.nextId = Math.max(S.nextId, 1 + Math.max(0, ...S.examples.map((e) => e.id)));
      App.invalidate();
      cl().syncedAt = priv.updatedAt;
      Net.lastSig = brainSig();
      App.save();
      App.renderNav();
      App.toast('Tu robot aprendió más jugadas en otra compu: ya están acá.', 4200);
      App.changed();
    }
    afterReconcile();
  }
  function afterReconcile() {
    Net.brainReady = true;
    App.save();
    scheduleSync();
    syncProgress(true);
  }

  /* ---------- progress sync (stickers, league, stats) ---------- */
  const progSig = () => { const o = App.progressBlob(); o.lastSeenAt = 0; return JSON.stringify(o); };
  function scheduleProgress() {
    if (!registered() || !Net.reconciled) return;
    if (progSig() === Net.lastProgSig) return;
    clearTimeout(Net.progTimer);
    Net.progTimer = setTimeout(() => syncProgress(false), 4000);
  }
  async function syncProgress(force) {
    clearTimeout(Net.progTimer);
    if (!registered()) return;
    const sig = progSig();
    if (sig === Net.lastProgSig && !force) return;
    const r = await mine('PUT', `/jugadores/${cl().id}/progreso`, { progress: App.progressBlob() });
    if (r.ok) Net.lastProgSig = sig;
  }
  Net.syncProgress = syncProgress;
  const touchSeen = () => { if (App.mode === 'clase') { App.S.lastSeenAt = Date.now(); App.save(); } };
  setInterval(touchSeen, 20000);

  /* ---------- "Mientras no estabas": what happened to your robot while you were away ---------- */
  function awayCheck() {
    if (Net.awayDone || !registered()) return;
    Net.awayDone = true;
    const since = Net.awayBase || 0;
    if (!since) { App.S.lastSeenAt = Date.now(); App.save(); return; }
    const list = Net.notes.filter((n) => n.kind === 'desafio' && n.at > since).sort((a, b) => a.at - b.at);
    App.S.lastSeenAt = Date.now();
    App.save();
    if (list.length) showAway(list);
  }
  Net.awayCheck = awayCheck;
  function showAway(list) {
    const S = App.S;
    list.forEach((n) => {
      if (n.result === 'ganaste') { S.stats.defended = (S.stats.defended || 0) + 1; S.stats.defStreak = (S.stats.defStreak || 0) + 1; S.stats.defBest = Math.max(S.stats.defBest || 0, S.stats.defStreak); }
      else if (n.result === 'perdiste') S.stats.defStreak = 0;
    });
    const won = list.filter((n) => n.result === 'ganaste').length, lost = list.filter((n) => n.result === 'perdiste').length;
    const head = `${list.length} ${list.length === 1 ? 'desafío' : 'desafíos'}`;
    const tail = !won && lost === list.length ? (lost === 1 ? 'perdiste' : `perdiste los ${lost}`) : won && !lost ? (won === 1 ? '¡ganaste!' : `¡ganaste los ${won}!`) : `ganaste ${won}${lost ? ` y perdiste ${lost}` : ''}`;
    const WORD = { ganaste: 'ganaste', perdiste: 'te ganó', empate: 'empataron' };
    const rows = list.slice(-6).reverse();
    App.Snd.pop();
    App.modal(`<div class="away">
      <span class="kicker">Mientras no estabas</span>
      <h3 class="modal-t">${I.svg('bell', 30)} ${head}: ${tail}</h3>
      <ul class="away-list">${rows.map((n) => `<li class="${n.result}"><i class="res ${n.result === 'ganaste' ? 'w' : n.result === 'perdiste' ? 'l' : 'd'}">${n.result === 'ganaste' ? 'G' : n.result === 'perdiste' ? 'P' : 'E'}</i><span><b>${esc(n.fromName || 'Un robot')}</b> te desafió y ${WORD[n.result] || 'jugaron'}</span>${n.duelId ? `<button class="btn small" data-duel="${esc(n.duelId)}">Ver</button>` : ''}</li>`).join('')}</ul>
      ${list.length > rows.length ? `<p class="muted center">y ${list.length - rows.length} más, en los avisos</p>` : ''}
      <div class="center"><button class="btn go big" data-close>¡Listo!</button></div></div>`, (m, close) => {
      $$('[data-duel]', m).forEach((b) => b.addEventListener('click', () => { close(); openDuel(b.dataset.duel); }));
    }, 'away-card');
    App.changed();
  }

  /* ---------- the home code: show it, and use it to come back ---------- */
  function renderCodeBtn() {
    const b = $('#codeBtn');
    if (!b) return;
    const show = App.mode === 'clase' && registered() && !!cl().homeCode;
    b.hidden = !show;
    if (show && !b._on) { b._on = true; b.innerHTML = `${I.svg('key', 24)}<span>Mi código</span>`; }
  }
  Net.renderCodeBtn = renderCodeBtn;
  function openCode() {
    const code = cl().homeCode;
    if (!code) return;
    App.modal(`<span class="kicker">Para jugar en casa</span>
      <h3 class="modal-t">${I.svg('key', 30)} Tu código</h3>
      <div class="home-code" aria-label="Tu código: ${esc(code.replace('-', ' '))}">${esc(code)}</div>
      <p class="home-help"><b>Anotalo en un papel.</b> En tu casa abrí la página, tocá «Ya tengo un robot» y escribí tu código: vuelve tu robot con todas sus jugadas y figuritas.</p>
      <div class="row center"><button class="btn" id="codeCopy">Copiar</button><button class="btn go" data-close>Listo</button></div>`, (m) => {
      $('#codeCopy', m).addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(code); App.toast('Código copiado', 1800); } catch (e) { App.toast('Anotalo: ' + code, 3000); }
      });
    }, 'code-card');
  }
  const cb = $('#codeBtn');
  if (cb) cb.addEventListener('click', () => { App.Snd.click(); openCode(); });

  /* Restores a robot from its code: fresh browser = take everything the server has. */
  Net.restore = async function (text) {
    const r = await api('POST', '/api/codigo', { code: text });
    if (!r.ok) return { ok: false, error: r.status === 0 ? 'No hay conexión. Probá de nuevo en un rato.' : (r.json && r.json.error) || 'No pudimos usar ese código.' };
    const d = r.json, old = App.S;
    const prev = old.examples.length ? { at: Date.now(), robot: old.robot, examples: old.examples } : old.prev || null;
    App.S = Object.assign(App.freshState(), { robot: d.robot, examples: d.examples, sound: old.sound, prev });
    App.progressIn(d.progress, 'take');
    App.inferFlags();
    const same = d.classCode === Net.code;
    App.S.clase = same ? { code: d.classCode, id: d.id, key: d.key, homeCode: d.homeCode, syncedAt: 0, seenAt: Date.now() } : { seenAt: Date.now() };
    App.S.lastSeenAt = App.S.lastSeenAt || Date.now();
    Net.awayBase = App.S.lastSeenAt;
    App.invalidate();
    App.save();
    Object.assign(Net, { lastSig: null, lastProgSig: null, reconciled: !same, brainReady: !same, awayDone: false, frozen: false, myBets: {}, myVote: null });
    if (same) {
      Net.lastSig = brainSig();
      connectSSE();
      await loadPrivate();
      loadState();
    } else maybeRegister();
    App.renderNav();
    App.changed();
    renderCodeBtn();
    App.go(App.S.flags.listo ? 'entrenar' : 'taller', App.S.flags.listo ? undefined : 'piezas');
    return { ok: true, robot: d.robot, n: d.examples.length };
  };
  App.showRestore = async function () {
    // the intro can open before the class has answered: give it a moment
    for (let i = 0; i < 15 && App.mode !== 'clase'; i++) { if (i === 3) tryProbe(); await new Promise((r) => setTimeout(r, 200)); }
    if (App.mode !== 'clase') return App.toast('Sin conexión con la clase. Probá de nuevo en un rato.', 3000);
    const have = App.S.examples.length > 0 || App.S.stats.taught > 0;
    App.modal(`<span class="kicker">Volver a tu robot</span>
      <h3 class="modal-t">${I.svg('key', 30)} Poné tu código</h3>
      <form id="codeForm" autocomplete="off"><input id="codeIn" class="code-in" inputmode="text" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="LUNA-472" aria-label="Tu código">
      <p class="code-err" id="codeErr" role="alert" hidden></p>
      ${have ? '<p class="muted center">Ojo: el robot de esta compu se reemplaza por el de tu código.</p>' : ''}
      <div class="row center"><button class="btn go big" id="codeGo" type="submit">¡Entrar!</button><button class="btn" type="button" data-close>Cancelar</button></div></form>`, (m, close) => {
      const input = $('#codeIn', m), err = $('#codeErr', m), go = $('#codeGo', m);
      input.focus();
      $('#codeForm', m).addEventListener('submit', async (e) => {
        e.preventDefault();
        go.disabled = true;
        const out = await Net.restore(input.value);
        go.disabled = false;
        if (!out.ok) { err.textContent = out.error; err.hidden = false; App.Snd.nope(); return; }
        close();
        App.Snd.fanfare();
        App.toast(`¡Volvió ${out.robot.name}! Tiene ${out.n} ${out.n === 1 ? 'jugada' : 'jugadas'}.`, 4200);
      });
    }, 'code-card');
  };

  /* ---------- events from the server ---------- */
  function connectSSE() {
    if (Net.es) { Net.es.close(); Net.es = null; }
    if (!Net.code) return;
    const q = registered() ? `?player=${encodeURIComponent(cl().id)}` : '';
    const es = new EventSource(`/api/clases/${Net.code}/eventos${q}`);
    Net.es = es;
    es.onopen = () => {
      Net.backoff = 1000;
      loadState();
      if (Net.phase === 'torneo') fetchTorneo();
      if (registered()) { loadPrivate(); syncNow(); syncProgress(false); } // after a server restart: catch up quietly
    };
    es.onerror = () => {
      if (es.readyState === 2 && Net.es === es) {
        Net.es = null;
        setTimeout(recheckClass, Net.backoff);
        Net.backoff = Math.min(15000, Net.backoff * 2);
      }
    };
    ['jugador', 'feed', 'duelo', 'voto', 'fase', 'torneo', 'apuestas', 'porra', 'reset'].forEach((ev) => es.addEventListener(ev, (e) => {
      try { onEvent(ev, JSON.parse(e.data)); } catch (err) { console.error(err); }
    }));
  }
  async function recheckClass() {
    const r = await api('GET', '/api/clase');
    if (!r.ok) { Net.backoff = Math.min(15000, Net.backoff * 2); return setTimeout(recheckClass, Net.backoff); }
    if (r.json.code !== Net.code) return newClass(r.json.code);
    connectSSE();
  }
  function newClass(code) {
    if (Net.es) { Net.es.close(); Net.es = null; }
    Net.code = code;
    Net.players = new Map();
    Net.feed = [];
    Net.duels = [];
    Net.torneo = null;
    Net.awards = null;
    Net.phase = null;
    Net.classExamples = 0;
    Net.myBets = {};
    Net.myVote = null;
    Net.notes = [];
    Net.frozen = false;
    lastGoal = null;
    clearRegistration();
    delete App.S.flags.voted;
    document.body.classList.remove('copa');
    App.toast('Empezó una clase nueva.', 3200);
    connectSSE();
    loadState().then(() => { maybeRegister(); if (App.view === 'clase') changed(); });
    if (App.view === 'clase') changed();
  }
  const CAUSE_WORD = { ole: 'con un olé' };
  function onEvent(ev, d) {
    if (ev === 'reset') { if (Net.es) { Net.es.close(); Net.es = null; } return newClass(d.code); }
    if (ev === 'jugador') {
      if (d.kind === 'removed') {
        Net.players.delete(d.player.id);
        if (registered() && d.player.id === cl().id) {
          cl().removedName = App.S.robot.name;
          const keep = { removedName: cl().removedName, seenAt: cl().seenAt };
          App.S.clase = keep;
          App.save();
          App.toast('Tu robot salió de la clase. Cambiale el nombre para volver a entrar.', 5000);
        }
      } else {
        Net.players.set(d.player.id, d.player);
        if (registered() && d.player.id === cl().id) adoptRobot(d.player.robot);
      }
      Net.classExamples = [...Net.players.values()].reduce((s, p) => s + p.nEx, 0);
      checkGoal();
    } else if (ev === 'feed') {
      Net.feed.unshift(d);
      Net.feed.length = Math.min(Net.feed.length, 30);
    } else if (ev === 'duelo') {
      Net.duels.unshift(d);
      if (registered() && d.b === cl().id) incoming(d);
    } else if (ev === 'voto') {
      Net.players.forEach((p) => { p.votes = d.counts[p.id] || 0; });
    } else if (ev === 'fase') {
      if (d.serverNow) softOffset(d.serverNow);
      applyPhase(d.phase, d.avisoEndsAt);
    } else if (ev === 'torneo') {
      Net.torneo = d;
      Net.torneoAt = Date.now();
      softOffset(d.serverNow);
      if (App.Copa) App.Copa.onTorneo();
    } else if (ev === 'apuestas') {
      const m = Net.torneo && Net.torneo.matches.find((x) => x.id === d.match);
      if (m) m.bets = d.bets;
      if (App.Copa) App.Copa.onBets(d);
      return;
    } else if (ev === 'porra') {
      if (App.Copa) App.Copa.onPorra(d);
      return;
    }
    changed();
  }

  /* ---------- notifications ---------- */
  function ensureNoteHost() {
    let h = $('#notes');
    if (!h) {
      h = document.createElement('div');
      h.id = 'notes';
      h.setAttribute('role', 'status');
      document.body.appendChild(h);
    }
    return h;
  }
  let noteN = 0;
  function showNote(text, onSee) {
    const host = ensureNoteHost();
    while (host.children.length >= 3) host.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'sticky-toast tilt' + (noteN++ % 5);
    el.innerHTML = `<span class="st-t">${esc(text)}</span>${onSee ? '<button class="btn small go" data-see>Ver</button>' : ''}<button class="note-x" aria-label="Cerrar">${I.svg('x', 18)}</button>`;
    host.appendChild(el);
    App.Snd.pop();
    const close = () => el.remove();
    $('.note-x', el).addEventListener('click', close);
    if (onSee) $('[data-see]', el).addEventListener('click', () => { close(); onSee(); });
    setTimeout(close, 10000);
  }
  function incoming(d) {
    const who = d.names[0];
    const won = d.winner === cl().id, lost = d.winner && !won;
    const verdict = won ? 'y ganaste' : lost ? 'y te ganó' : 'y empataron';
    const text = `¡${who} desafió a tu robot ${verdict}!`;
    Net.notes.unshift({ at: Date.now(), kind: 'desafio', from: d.a, fromName: who, result: won ? 'ganaste' : lost ? 'perdiste' : 'empate', text: `${who} desafió a tu robot ${verdict}`, duelId: d.id });
    const st = App.S.stats;
    if (won) { st.defended = (st.defended || 0) + 1; st.defStreak = (st.defStreak || 0) + 1; st.defBest = Math.max(st.defBest || 0, st.defStreak); App.changed(); }
    else if (lost) { st.defStreak = 0; App.save(); }
    App.S.lastSeenAt = Date.now();
    if (App.view !== 'ring') showNote(text, () => openDuel(d.id));
    renderBell();
  }
  function renderBell() {
    const b = $('#bellBtn');
    if (!b) return;
    const show = App.mode === 'clase' && registered();
    b.hidden = !show;
    if (!show) return;
    const unread = Net.notes.filter((n) => n.at > (cl().seenAt || 0)).length;
    $('#bellN').textContent = unread > 9 ? '9+' : unread;
    $('#bellN').hidden = !unread;
  }
  function openBell() {
    const list = Net.notes.slice(0, 10);
    cl().seenAt = Date.now();
    App.save();
    renderBell();
    App.modal(`<h3 class="modal-t">${I.svg('bell', 30)} Avisos</h3>
      <ul class="bell-list">${list.map((n, i) => `<li><span>${esc(n.text)}</span>${n.duelId ? `<button class="btn small" data-duel="${esc(n.duelId)}">Ver</button>` : ''}</li>`).join('') || '<li class="muted">Todavía no hay avisos.</li>'}</ul>
      <div class="center"><button class="btn go" data-close>Listo</button></div>`, (m, close) => {
      $$('[data-duel]', m).forEach((b) => b.addEventListener('click', () => { close(); openDuel(b.dataset.duel); }));
    });
  }

  /* ---------- challenges ---------- */
  async function challenge(toId) {
    if (Net.busy || !registered()) return;
    Net.busy = true;
    $$('[data-ch]').forEach((b) => (b.disabled = true));
    try {
      await syncNow(); // the opponent is simulated with the brain saved on the server
      const r = await mine('POST', '/desafios', { from: cl().id, to: toId });
      if (!r.ok) {
        App.Snd.nope();
        App.toast((r.json && r.json.error) || 'No se pudo desafiar. Probá de nuevo.', 3600);
        return;
      }
      App.S.stats.chMade = (App.S.stats.chMade || 0) + 1;
      App.changed();
      playClassDuel(r.json.recording, 0, r.json.summary);
    } finally {
      Net.busy = false;
      changed();
    }
  }
  async function openDuel(id) {
    const r = await mine('GET', `/duelos/${encodeURIComponent(id)}`);
    if (!r.ok) return App.toast((r.json && r.json.error) || 'No pudimos abrir ese duelo.', 3000);
    playClassDuel(r.json.recording, r.json.summary.a === cl().id ? 0 : 1, r.json.summary);
  }
  function playClassDuel(rec, meIdx, summary) {
    const other = meIdx === 0 ? summary.b : summary.a;
    const last = {
      rec, me: meIdx, sig: App.sig(), oppId: 'clase', oppPlayer: other, back: () => App.go('clase'), backLabel: 'Clase',
      rematch: () => { App.go('clase'); challenge(other); },
    };
    App.last = last;
    App.go('ring', { rec, me: meIdx, back: () => App.go('clase'), backLabel: 'Clase', onEnd: () => finishClassDuel(rec, meIdx, last) });
  }
  /* The champion of the class: the Copa winner when there was one, else whoever leads the ranking. */
  function championId() {
    if (Net.awards && Net.awards.campeon) return Net.awards.campeon.player;
    const top = [...Net.players.values()].sort((a, b) => b.rating - a.rating)[0];
    return top ? top.id : null;
  }
  function finishClassDuel(rec, meIdx, last) {
    const w = rec.winner === meIdx ? 1 : rec.winner === 1 - meIdx ? -1 : 0;
    if (w === 1) App.Snd.fanfare(); else App.Snd.sad();
    const clean = w === 1 && !rec.rounds.some((r) => r.winner === 1 - meIdx);
    if (w === 1) {
      if (App.Ring && App.Ring.endBattery(rec, meIdx) > 0.5) App.S.flags.pilaSobrada = true;
      if (last.oppPlayer && last.oppPlayer === championId()) App.S.flags.venciCampeon = true;
    }
    App.setPendingFix(!clean, last.oppId, rec.names[1 - meIdx], w === 1); // same rule as the league: a clean win moves on
    const card = $('#arenaCard');
    if (!card) return;
    const label = w === 1 ? '¡GANASTE!' : w === -1 ? 'PERDISTE' : 'EMPATE';
    const el = document.createElement('div');
    el.className = 'end-overlay';
    el.innerHTML = `<div class="end-box">
      <canvas id="endBot" aria-hidden="true"></canvas>
      <div class="stamp-res ${w === 1 ? 'win' : w === -1 ? 'lose' : 'tie'}" role="status">${label}</div>
      <div class="score num">${rec.wins[meIdx]} – ${rec.wins[1 - meIdx]}</div>
      ${clean ? '<p class="clean">¡Sin perder ninguna ronda!</p>' : ''}
      <div class="row center">${clean ? '<button class="btn go big" id="toClase">¡Seguir!</button><button class="btn" id="toWhy">Ver por qué</button>' : '<button class="btn go big" id="toWhy">Ver por qué</button>'}</div>
      ${clean ? '' : '<button class="link" id="toClase">Volver a la clase</button>'}</div>`;
    card.appendChild(el);
    D.portrait($('#endBot'), rec.looks[meIdx], { fit: 22, mood: w === 1 ? 'happy' : w === -1 ? 'ko' : 'doubt' });
    $('#toWhy').addEventListener('click', () => App.go('ring', { replay: true }));
    $('#toClase').addEventListener('click', () => App.go('clase'));
    $(clean ? '#toClase' : '#toWhy').focus();
    App.changed();
  }
  Net.playRecording = function (rec, meIdx, o) {
    // used by the cup: "see your match" from the path list
    const last = { rec, me: meIdx, sig: App.sig(), oppId: 'copa', back: () => App.go('clase'), backLabel: 'La Copa', rematch: () => App.go('clase') };
    App.last = last;
    App.go('ring', { rec, me: meIdx, back: () => App.go('clase'), backLabel: 'La Copa', onEnd: () => finishClassDuel(rec, meIdx, last), ...(o || {}) });
  };

  async function vote(toId) {
    if (!registered()) return;
    const r = await mine('POST', '/votos', { player: cl().id, to: toId });
    if (!r.ok) return App.toast((r.json && r.json.error) || 'No se pudo votar.', 3000);
    Net.myVote = toId;
    Net.players.forEach((p) => { p.votes = r.json.votes[p.id] || 0; });
    App.S.flags.voted = true;
    App.Snd.pop();
    App.changed();
    changed();
  }

  /* ---------- the Clase tab ---------- */
  const PHASES = {
    llegada: { icon: 'paint', k: 'Llegada', t: 'Armá y pintá tu robot' },
    entrenar: { icon: 'brain', k: 'Entrenar', t: 'Enseñale jugadas a tu robot' },
    desafios: { icon: 'ring', k: 'Desafíos', t: '¡Desafiá a tus compañeros!' },
    aviso: { icon: 'clock', k: '¡Últimos minutos!', t: 'Quedan <b id="phaseCd" class="num"></b> para entrenar' },
    premios: { icon: 'trophy', k: 'Premios', t: '¡Mirá los premios!' },
    libre: { icon: 'ring', k: 'Modo libre', t: '¡Desafiá cuando quieras!' },
  };
  function cdText() {
    return K.fmtTime((Net.avisoEndsAt || 0) - Net.serverNow());
  }
  function phaseNote() {
    const ph = PHASES[Net.phase] || PHASES.llegada;
    const extra = Net.phase === 'premios' ? '' : '';
    const sub = Net.phase === 'libre' ? '<span class="sub">Se juega en casa, sin horarios. Entrená, desafiá y subí en el ranking.</span>' : extra;
    return `<div class="sticky tilt1 ph-${Net.phase || 'llegada'}"><span class="kicker">${ph.k}</span><div class="sticky-t">${I.svg(ph.icon, 46)}<span>${ph.t}</span></div>${sub}</div>`;
  }

  function challengeInfo(p) {
    if (!registered()) return { off: true, why: 'poneles nombre a tu robot' };
    if (Net.phase === 'llegada' || Net.phase === 'entrenar') return { off: true, why: 'se abre en Desafíos' };
    if (!App.S.examples.length) return { off: true, why: 'enseñale algo a tu robot' };
    if (!p.nEx) return { off: true, why: 'todavía no aprendió' };
    return { off: false, why: '' };
  }
  function styleStamp(p) {
    const st = p.style && C.STYLES[p.style];
    return st ? `<span class="stamp-style" style="--sc:${st.color}">${st.name}</span>` : '<span class="stamp-style" style="--sc:#8E8A9E">Sin jugadas</span>';
  }
  function cardSig(p) {
    const mineCard = registered() && p.id === cl().id;
    const ci = mineCard ? null : challengeInfo(p);
    return [p.robot.name, p.wins, p.draws, p.losses, p.online ? 1 : 0, p.votes, Net.myVote === p.id ? 1 : 0, p.style, ci ? ci.why : '', Net.busy ? 1 : 0, mineCard ? App.S.examples.length : '', JSON.stringify(p.robot)].join('|');
  }
  function cardHTML(p, i) {
    const mineCard = registered() && p.id === cl().id;
    const ci = mineCard ? null : challengeInfo(p);
    const voted = Net.myVote === p.id;
    const body = mineCard
      ? `<div class="figu-foot"><span class="vos-note">${App.S.examples.length} jugadas</span><span class="heart-n" aria-label="${p.votes} votos">${I.svg('heart', 26)}<b class="num">${p.votes}</b></span></div>`
      : `<div class="figu-foot">
          <div class="ch-wrap"><button class="btn ${ci.off ? '' : 'go'}" data-ch="${p.id}" ${ci.off || Net.busy ? 'disabled' : ''} aria-label="Desafiar a ${esc(p.robot.name)}">Desafiar</button>${ci.why ? `<span class="why">${ci.why}</span>` : ''}</div>
          <button class="heart ${voted ? 'on' : ''}" data-vote="${p.id}" ${registered() ? '' : 'disabled'} aria-pressed="${voted}" aria-label="Votar el robot más lindo: ${esc(p.robot.name)}">${I.svg('heart', 30)}<b class="num">${p.votes || ''}</b></button>
        </div>`;
    return `<article class="figu cfigu tilt${i % 5} ${mineCard ? 'mine' : ''}" data-pid="${p.id}" style="--fc:${p.robot.body}">
      <div class="figu-top"><span class="figu-n">${mineCard ? '<b class="vos">VOS</b>' : `<i class="dot ${p.online ? 'on' : ''}" title="${p.online ? 'conectado' : 'desconectado'}"></i>`}</span>${styleStamp(p)}</div>
      <div class="figu-art"><canvas data-pl="${p.id}" aria-hidden="true"></canvas></div>
      <h3>${esc(p.robot.name)}</h3>
      <div class="rec" aria-label="${p.wins} ganadas, ${p.draws} empates, ${p.losses} perdidas"><i class="res w">G</i>${p.wins}<i class="res d">E</i>${p.draws}<i class="res l">P</i>${p.losses}</div>
      ${body}
    </article>`;
  }
  function sortedPlayers() {
    const id = registered() ? cl().id : null;
    return [...Net.players.values()].sort((a, b) => (a.id === id ? -1 : b.id === id ? 1 : a.robot.name.localeCompare(b.robot.name, 'es')));
  }
  function syncCards(box) {
    const list = sortedPlayers();
    const keep = new Set(list.map((p) => p.id));
    $$('[data-pid]', box).forEach((el) => { if (!keep.has(el.dataset.pid)) el.remove(); });
    list.forEach((p, i) => {
      let el = $(`[data-pid="${p.id}"]`, box);
      const sig = cardSig(p);
      if (!el || el._sig !== sig) {
        const t = document.createElement('div');
        t.innerHTML = cardHTML(p, i);
        const fresh = t.firstElementChild;
        fresh._sig = sig;
        if (el) el.replaceWith(fresh);
        else box.appendChild(fresh);
        el = fresh;
        D.portrait($('canvas', el), p.robot, { fit: 27, heading: p.id === (registered() ? cl().id : null) ? -Math.PI / 2 : Math.PI, mood: 'neutral' });
      }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
    });
  }
  /* Free mode: the ranking and the awards of the last Copa stay on the Clase tab. */
  function rankHTML() {
    const list = [...Net.players.values()].filter((p) => p.wins + p.losses + p.draws > 0 || p.nEx > 0).sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.robot.name.localeCompare(b.robot.name, 'es'));
    if (!list.length) return '';
    const id = registered() ? cl().id : null, top = list.slice(0, 8);
    const mine = id && !top.some((p) => p.id === id) ? list.find((p) => p.id === id) : null;
    const row = (p) => `<li class="rk ${p.id === id ? 'mine' : ''}"><b class="rk-n num">${list.indexOf(p) + 1}</b><canvas data-rk="${p.id}" aria-hidden="true"></canvas><span class="rk-name">${esc(p.robot.name)}${p.id === id ? ' <i class="vos">VOS</i>' : ''}</span><span class="rk-rec">${p.wins} G · ${p.losses} P</span><b class="rk-pts num">${p.rating}</b></li>`;
    return `<h3 class="sec-title">Ranking</h3><div class="card tape rank"><ol class="rank-list">${top.map(row).join('')}${mine ? `<li class="rk gap">…</li>${row(mine)}` : ''}</ol>
      ${Net.torneo ? '<button class="btn small ghost" data-seecup>Ver la llave de la Copa</button>' : ''}</div>`;
  }
  function renderFreeExtras(box) {
    const free = Net.phase === 'libre';
    const rank = free ? rankHTML() : '';
    if (box._rank !== rank) {
      $('#rankBox').innerHTML = box._rank = rank;
      $$('canvas[data-rk]', box).forEach((cv) => { const p = Net.players.get(cv.dataset.rk); if (p) D.portrait(cv, p.robot, { fit: 27, heading: Math.PI, mood: 'neutral' }); });
    }
    const aw = free && Net.awards && Net.awardsHTML ? Net.awardsHTML() : '';
    if (box._aw !== aw) $('#awardsBox').innerHTML = box._aw = aw;
  }
  function feedHTML() {
    const items = Net.feed.slice(0, 5);
    return items.length ? `<ul class="feedlist">${items.map((f) => `<li>${I.svg('mic', 20)}<span>${esc(f.text)}</span></li>`).join('')}</ul>` : '<p class="muted">Acá aparece lo que va pasando en la clase.</p>';
  }
  function renderLobby(host) {
    let box = $('.clase', host);
    if (!box) {
      host.innerHTML = `<div class="clase">
        <div id="phaseNote"></div>
        <div class="card tape goal" id="goalCard"></div>
        <div id="joinCard"></div>
        <div id="rankBox"></div>
        <div id="awardsBox"></div>
        <div class="league-head"><h2 class="page-title">Tu clase</h2><span class="count-chip" id="whoCount"></span></div>
        <div class="figus" id="classFigus"></div>
        <h3 class="sec-title">Lo que pasa</h3>
        <div class="card feed" id="feedCard"></div></div>`;
      box = $('.clase', host);
      host.onclick = (e) => {
        const ch = e.target.closest('[data-ch]'), hv = e.target.closest('[data-vote]');
        if (ch && !ch.disabled) { App.Snd.click(); challenge(ch.dataset.ch); }
        else if (hv && !hv.disabled) vote(hv.dataset.vote);
        else if (e.target.closest('#joinGo')) App.go('taller', 'pintar');
        else if (e.target.closest('#joinCode')) App.showRestore();
        else if (e.target.closest('[data-seecup]')) { Net.showCup = true; App.views.clase.render(); }
      };
    }
    const note = phaseNote();
    if (box._note !== note) { $('#phaseNote').innerHTML = (box._note = note); }
    const goal = K.thermoHTML(Net.classExamples);
    if (box._goal !== goal) { $('#goalCard').innerHTML = (box._goal = goal); }
    const join = registered() ? '' : '<div class="note"><b>Poneles nombre a tu robot</b> para entrar a la clase.<div class="row"><button class="btn go" id="joinGo">Pintar</button><button class="link" id="joinCode">Ya tengo un robot: poné tu código</button></div></div>';
    if (box._join !== join) { $('#joinCard').innerHTML = (box._join = join); }
    $('#whoCount').textContent = Net.players.size;
    renderFreeExtras(box);
    syncCards($('#classFigus'));
    const feed = feedHTML();
    if (box._feed !== feed) { $('#feedCard').innerHTML = (box._feed = feed); }
    tickClock();
  }
  function tickClock() {
    const cd = $('#phaseCd');
    if (cd) cd.textContent = cdText();
    if (App.mode === 'clase' && Net.phase === 'aviso') {
      const t = $('#mission .m-text');
      if (t && App.currentMission().id === 'c-aviso') t.textContent = App.currentMission().text();
    }
  }
  setInterval(() => { if (App.mode === 'clase') { tickClock(); if (App.Copa) App.Copa.tick(); } }, 1000);

  function render() {
    const host = $('#v-clase');
    if (!Net.code) {
      host.innerHTML = '<div class="card note"><b>Sin conexión.</b> Tu robot sigue funcionando solo. Cuando vuelva la señal, aparece tu clase.</div>';
      return;
    }
    if (Net.phase === 'torneo' && App.Copa) { App.Copa.renderCup(host); return; }
    if (Net.phase === 'premios' && App.Copa) { Net.showCup ? App.Copa.renderCup(host) : App.Copa.renderPremios(host); return; }
    if (Net.phase === 'libre' && Net.showCup && Net.torneo && App.Copa) { App.Copa.renderCup(host); return; }
    if (App.Copa) App.Copa.leaveCup();
    renderLobby(host);
  }
  App.views.clase = { render, leave() { if (App.Copa) App.Copa.leaveCup(); const host = $('#v-clase'); if (host) { host.innerHTML = ''; host._premios = null; host.onclick = null; } } };

  /* ---------- missions, stickers, navigation lock ---------- */
  const baseGo = App.go;
  App.go = function (id, arg) {
    if (App.mode === 'clase' && Net.phase === 'torneo' && id !== 'clase' && !(id === 'ring' && arg && arg.rec)) {
      App.toast('Durante la Copa, a mirar los partidos.', 2200);
      id = 'clase';
      arg = undefined;
    }
    return baseGo.call(App, id, arg);
  };
  App.missionOverride = function () {
    if (App.mode !== 'clase' || !Net.code) return null;
    const ph = Net.phase, reg = registered();
    if (ph === 'torneo') return { id: 'c-copa', text: () => '¡Mirá la Copa!', btn: () => 'Ver la Copa', act: () => App.go('clase'), done: () => false };
    if (ph === 'premios') return { id: 'c-premios', text: () => '¡Mirá los premios!', btn: () => 'Premios', act: () => { Net.showCup = false; App.go('clase'); }, done: () => false };
    if (ph === 'aviso') {
      return {
        id: 'c-aviso', text: () => (Net.avisoEndsAt - Net.serverNow() <= 0 ? '¡Tiempo! Ya empieza la Copa' : `¡Entrená! Quedan ${cdText()}`),
        btn: () => 'Entrenar', act: () => App.go('entrenar'), done: () => false,
      };
    }
    if ((ph === 'desafios' || ph === 'libre') && reg && App.S.examples.length) {
      if (!(App.S.stats.chMade > 0)) return { id: 'c-desafiar', text: () => 'Desafiá a un compañero', btn: () => 'Elegir', act: () => App.go('clase'), done: () => false };
      if (!App.S.flags.voted) return { id: 'c-votar', text: () => 'Votá el robot más lindo', btn: () => 'Votar', act: () => App.go('clase'), done: () => false };
    }
    return null;
  };

  function addStickers() {
    const A = App.Album;
    if (!A || A.classAdded) return;
    A.classAdded = true;
    const reach = (n) => () => (App.S.flags.reach || 0) >= n;
    A.STICKERS.push(
      { id: 'c-unirse', name: 'Te sumaste a la clase', icon: 'flag', color: '#14B8A6', test: () => !!(App.S.clase && App.S.clase.id) },
      { id: 'c-desafio', name: 'Primer desafío', icon: 'ring', color: '#FF8A3D', test: () => (App.S.stats.chMade || 0) >= 1 },
      { id: 'c-defensa', name: 'Defendiste tu robot', icon: 'esperar', color: '#30A46C', test: () => (App.S.stats.defended || 0) >= 1 },
      { id: 'c-voto', name: 'Votaste', icon: 'heart', color: '#E93D82', test: () => !!App.S.flags.voted },
      { id: 'c-alentaste', name: 'Alentaste en la Copa', icon: 'horns', color: '#E5484D', test: () => !!App.S.flags.cheered },
      { id: 'c-cuartos', name: 'Llegaste a cuartos', icon: 'medal', color: '#3E7BFA', test: reach(3) },
      { id: 'c-semis', name: 'Llegaste a semis', icon: 'medal', color: '#8E4EC6', test: reach(4) },
      { id: 'c-final', name: 'Llegaste a la final', icon: 'trophy', color: '#FF8A3D', test: reach(5) },
      { id: 'c-campeon', name: 'Campeón', icon: 'crown', color: '#FFC53D', test: reach(6) },
      { id: 'c-diez', name: '10 desafíos', text: '10', color: '#FF8A3D', test: () => (App.S.stats.chMade || 0) >= 10 },
      { id: 'c-invicta', name: 'Defensa invicta', icon: 'esperar', color: '#30A46C', test: () => (App.S.stats.defBest || 0) >= 5 },
      { id: 'c-rey', name: 'Le ganaste al campeón', icon: 'crown', color: '#E93D82', test: () => !!App.S.flags.venciCampeon },
    );
  }

  /* ---------- boot ---------- */
  async function probe() {
    const r = await api('GET', '/api/clase', undefined, { timeout: 5000 });
    if (!r.ok || !r.json || !r.json.code) return false;
    App.mode = 'clase';
    addStickers();
    const tab = App.tabs.find((t) => t.id === 'clase');
    if (tab) { tab.hidden = false; tab.icon = 'people'; }
    App.renderNav();
    Net.code = r.json.code;
    if (cl().code && cl().code !== Net.code) clearRegistration();
    if (cl().code === Net.code && cl().id) Net.lastSig = null;
    connectSSE();
    await syncClock();
    await loadState();
    if (registered()) { await loadPrivate(); syncNow(); }
    maybeRegister();
    App.renderMission();
    renderCodeBtn();
    return true;
  }
  App.onChange(() => { if (App.mode === 'clase') { maybeRegister(); scheduleSync(); scheduleProgress(); } });
  const bell = $('#bellBtn');
  if (bell) { bell.innerHTML = `${I.svg('bell', 26)}<span id="bellN" class="bell-n" hidden></span>`; bell.addEventListener('click', openBell); }
  window.addEventListener('online', () => { if (App.mode === 'clase') { if (!Net.es) recheckClass(); syncNow(); syncProgress(false); } });
  document.addEventListener('visibilitychange', () => {
    if (App.mode !== 'clase') return;
    if (document.hidden) { Net.hiddenAt = Date.now(); Net.awayBase = Net.hiddenAt; touchSeen(); syncProgress(true); return; }
    if (Net.hiddenAt && Date.now() - Net.hiddenAt > 60000) { Net.reconciled = false; Net.awayDone = false; loadPrivate(); }
    syncClock();
    loadState();
    if (Net.phase === 'torneo') fetchTorneo();
    if (!Net.es) recheckClass();
  });
  let probing = false;
  async function tryProbe() {
    if (probing || App.mode === 'clase') return;
    probing = true;
    try { await probe(); } finally { probing = false; }
  }
  setInterval(() => {
    if (App.mode !== 'clase') return tryProbe();
    if (!Net.es && !document.hidden) recheckClass();
    maybeRegister();
    if (registered() && !Net.brainReady && !Net.reconciling) loadPrivate();
    scheduleSync();
    scheduleProgress();
    if (Net.phase === 'torneo') fetchTorneo();
  }, 20000);
  tryProbe();
})();
