/* proyector.js — the teacher's projector page: huge type, little text, one big thing at a time.
   Shows who joined, the live ranking, the cup (bracket + live matches with bets and cheers) and the awards.
   Teacher controls live in a small strip at the bottom. Needs the teacher key (asked once, kept in localStorage). */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons, K = window.ClassKit;
  const { $, $$, esc } = App;
  const KEY_STORE = 'olimp-teacher-key';
  const ORDER = ['llegada', 'entrenar', 'desafios', 'aviso', 'torneo', 'premios'];
  const LABEL = { llegada: 'Llegada', entrenar: 'Entrenar', desafios: 'Desafíos', aviso: 'Últimos 5 min', torneo: 'Copa', premios: 'Premios' };
  const NEXT_BTN = { llegada: 'A entrenar', entrenar: 'Abrir desafíos', desafios: 'Aviso: 5 minutos', aviso: '¡Empezar la Copa!', torneo: 'Premios', premios: '' };

  const P = {
    code: null, key: null, phase: null, avisoEndsAt: null, players: new Map(), feed: [], duels: [], classExamples: 0,
    torneo: null, awards: null, offset: 0, view: null, revealed: 0, theater: null, theaterId: null, recs: new Map(), starting: false,
    es: null, backoff: 1000, building: false, seenIds: new Set(), clockSynced: false,
  };
  const nowS = () => Date.now() + P.offset;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- http ---------- */
  async function api(method, path, body, withKey) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (withKey) headers['X-Teacher-Key'] = P.key || '';
    try {
      const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
      let json = null;
      try { json = await res.json(); } catch (e) { /* no body */ }
      return { ok: res.ok, status: res.status, json };
    } catch (e) {
      return { ok: false, status: 0, json: null };
    }
  }
  const cls = (p) => `/api/clases/${P.code}${p}`;
  async function syncClock() {
    let best = null;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      const r = await api('GET', '/api/hora');
      const t1 = Date.now();
      if (r.ok && (!best || t1 - t0 < best.rtt)) best = { rtt: t1 - t0, offset: r.json.now - (t0 + t1) / 2 };
    }
    if (best) { P.offset = best.offset; P.clockSynced = true; }
  }
  const soft = (serverNow) => { if (!P.clockSynced && serverNow) P.offset = serverNow - Date.now() - 40; };

  /* ---------- key gate ---------- */
  function askKey(msg) {
    const g = $('#keyGate');
    g.hidden = false;
    g.innerHTML = `<form class="gate card tape"><h2>${I.svg('lock', 44)} Clave docente</h2>
      <input id="keyIn" type="password" autocomplete="off" aria-label="Clave docente" placeholder="Escribila acá">
      ${msg ? `<p class="bad">${esc(msg)}</p>` : ''}
      <button class="btn go big" type="submit">Entrar</button></form>`;
    $('#keyIn').focus();
    return new Promise((resolve) => {
      $('form', g).addEventListener('submit', (e) => {
        e.preventDefault();
        resolve($('#keyIn').value.trim());
      });
    });
  }
  async function auth() {
    P.key = null;
    try { P.key = localStorage.getItem(KEY_STORE); } catch (e) { /* storage blocked */ }
    let msg = '';
    for (;;) {
      if (!P.key) P.key = await askKey(msg);
      const r = await api('GET', cls('/docente'), undefined, true);
      if (r.ok) break;
      msg = r.status === 403 ? 'Esa clave no es.' : 'No hay conexión con el servidor.';
      P.key = null;
    }
    try { localStorage.setItem(KEY_STORE, P.key); } catch (e) { /* ignore */ }
    $('#keyGate').hidden = true;
  }

  /* ---------- data ---------- */
  function applyState(st) {
    P.players = new Map(st.players.map((p) => [p.id, p]));
    P.feed = st.feed;
    P.duels = st.duels;
    P.classExamples = st.classExamples;
    P.awards = st.awards || null;
    soft(st.serverNow);
    setPhase(st.phase, st.avisoEndsAt);
    if (st.torneo && !P.torneo && (st.phase === 'torneo' || st.phase === 'premios')) fetchTorneo();
  }
  async function loadState() {
    const r = await api('GET', cls(''));
    if (r.ok) { applyState(r.json); render(); } else if (r.status === 404) recheck();
  }
  async function fetchTorneo() {
    const r = await api('GET', cls('/torneo'));
    if (r.ok) { P.torneo = r.json; soft(r.json.serverNow); render(); }
  }
  function setPhase(phase, ends) {
    const prev = P.phase;
    P.phase = phase;
    P.avisoEndsAt = ends || null;
    if (prev === phase) return;
    if (phase === 'premios') { P.revealed = 0; if (prev) loadAwardsSoon(); }
    if (phase === 'torneo') { P.torneo = null; fetchTorneo(); }
    if (prev && phase === 'aviso') App.Snd.whistle();
    if (prev && phase === 'torneo') App.Snd.fanfare();
    stopTheater();
    P.view = null;
  }
  async function loadAwardsSoon() { await sleep(200); await loadState(); }

  function connect() {
    if (P.es) { P.es.close(); P.es = null; }
    const es = new EventSource(cls('/eventos'));
    P.es = es;
    es.onopen = () => { P.backoff = 1000; loadState(); };
    es.onerror = () => {
      if (es.readyState === 2 && P.es === es) {
        P.es = null;
        setTimeout(recheck, P.backoff);
        P.backoff = Math.min(15000, P.backoff * 2);
      }
    };
    ['jugador', 'feed', 'duelo', 'voto', 'fase', 'torneo', 'apuestas', 'porra', 'reset'].forEach((ev) => es.addEventListener(ev, (e) => {
      try { onEvent(ev, JSON.parse(e.data)); } catch (err) { console.error(err); }
    }));
  }
  async function recheck() {
    const r = await api('GET', '/api/clase');
    if (!r.ok) { P.backoff = Math.min(15000, P.backoff * 2); return setTimeout(recheck, P.backoff); }
    if (r.json.code !== P.code) return freshClass(r.json.code);
    connect();
  }
  function freshClass(code) {
    if (P.es) { P.es.close(); P.es = null; }
    P.code = code;
    P.players = new Map(); P.feed = []; P.duels = []; P.torneo = null; P.awards = null; P.phase = null; P.classExamples = 0; P.view = null; P.revealed = 0;
    stopTheater();
    connect();
    loadState();
  }
  function onEvent(ev, d) {
    if (ev === 'reset') { if (P.es) { P.es.close(); P.es = null; } return freshClass(d.code); }
    if (ev === 'jugador') {
      if (d.kind === 'removed') P.players.delete(d.player.id);
      else P.players.set(d.player.id, d.player);
      P.classExamples = [...P.players.values()].reduce((s, p) => s + p.nEx, 0);
    } else if (ev === 'feed') {
      P.feed.unshift(d);
      P.feed.length = Math.min(P.feed.length, 30);
      P.newFeed = d.at;
    } else if (ev === 'duelo') {
      P.duels.unshift(d);
    } else if (ev === 'voto') {
      P.players.forEach((p) => { p.votes = d.counts[p.id] || 0; });
    } else if (ev === 'fase') {
      soft(d.serverNow);
      setPhase(d.phase, d.avisoEndsAt);
      if (d.phase === 'premios' || d.phase === 'torneo') render();
    } else if (ev === 'torneo') {
      P.torneo = d;
      soft(d.serverNow);
    } else if (ev === 'apuestas') {
      const m = P.torneo && P.torneo.matches.find((x) => x.id === d.match);
      if (m) m.bets = d.bets;
      updateBets();
      return;
    } else if (ev === 'porra') {
      floatCheer(d);
      return;
    }
    render();
  }

  /* ---------- cheers floating over the stage ---------- */
  const CHEER = { vamos: ['bolt', '#FFC53D'], ole: ['horns', '#E5484D'], uh: ['uh', '#8E4EC6'], aplauso: ['clap', '#30A46C'] };
  let fn = 0;
  function floatCheer(d) {
    const box = $('#pjFloaters');
    if (box.children.length > 30) return;
    const [icon, color] = CHEER[d.kind] || CHEER.vamos;
    const el = document.createElement('div');
    el.className = 'pj-float';
    el.style.setProperty('--c', color);
    el.style.left = 4 + Math.random() * 88 + '%';
    el.style.animationDelay = (fn++ % 4) * 0.06 + 's';
    el.innerHTML = `${I.svg(icon, 64)}<span>${esc(d.robot)}</span>`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  /* ---------- confetti ---------- */
  let confetti = null;
  function burst(n) {
    const cv = $('#confetti');
    cv.width = innerWidth;
    cv.height = innerHeight;
    const cols = ['#E5484D', '#3E7BFA', '#FFC53D', '#30A46C', '#8E4EC6', '#E93D82', '#FF8A3D'];
    const parts = Array.from({ length: n || 140 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * innerWidth * 0.3, y: innerHeight * 0.45, vx: (Math.random() - 0.5) * 22, vy: -8 - Math.random() * 16,
      w: 10 + Math.random() * 10, h: 6 + Math.random() * 8, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[(Math.random() * cols.length) | 0],
    }));
    const t0 = performance.now();
    cancelAnimationFrame(confetti);
    const ctx = cv.getContext('2d');
    const step = (now) => {
      const age = (now - t0) / 1000;
      ctx.clearRect(0, 0, cv.width, cv.height);
      parts.forEach((p) => {
        p.vy += 0.55; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vx *= 0.99;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.strokeStyle = '#2A2833';
        ctx.lineWidth = 2;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (age < 4.5) confetti = requestAnimationFrame(step);
      else ctx.clearRect(0, 0, cv.width, cv.height);
    };
    if (!D.reduced()) confetti = requestAnimationFrame(step);
  }

  /* ---------- rendering ---------- */
  let raf = 0;
  function render() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; draw(); drawStrip(); });
  }
  const viewOf = () => (P.phase === 'llegada' || P.phase === 'entrenar' ? 'lobby' : P.phase === 'desafios' || P.phase === 'aviso' ? 'play' : P.phase === 'torneo' ? 'cup' : P.phase === 'premios' ? 'awards' : 'none');
  function draw() {
    const stage = $('#stage');
    const v = viewOf();
    if (P.view !== v) { P.view = v; stage.innerHTML = ''; stage.className = 'pj-' + v; stopTheater(); P.sig = {}; }
    if (v === 'lobby') drawLobby(stage);
    else if (v === 'play') drawPlay(stage);
    else if (v === 'cup') drawCup(stage);
    else if (v === 'awards') drawAwards(stage);
    const cd = $('#pjCd');
    if (cd) cd.textContent = K.fmtTime((P.avisoEndsAt || 0) - nowS());
  }
  const sorted = () => [...P.players.values()];
  const rec = (p) => `<span class="pj-rec"><i class="res w">G</i>${p.wins}<i class="res d">E</i>${p.draws}<i class="res l">P</i>${p.losses}</span>`;

  /* --- lobby: join banner, robots as they arrive, class goal --- */
  function drawLobby(stage) {
    if (!$('.pj-top', stage)) {
      stage.innerHTML = `<div class="pj-top"><div class="pj-ph"></div><div class="pj-join sticky"><span class="kicker">Entrá a</span><b>olimpiadas.becode.com.ar</b></div></div>
        <div class="pj-robots" id="pjRobots"></div><div class="pj-goal card tape" id="pjGoal"></div>`;
    }
    $('.pj-ph', stage).innerHTML = P.phase === 'llegada'
      ? `<h1>${I.svg('paint', 80)} Armá y pintá tu robot</h1>`
      : `<h1>${I.svg('brain', 80)} Enseñale jugadas a tu robot</h1>`;
    const box = $('#pjRobots');
    const list = sorted();
    box.dataset.n = list.length > 14 ? 'm' : list.length > 6 ? 'l' : 's';
    const keep = new Set(list.map((p) => p.id));
    $$('[data-pid]', box).forEach((el) => { if (!keep.has(el.dataset.pid)) el.remove(); });
    list.forEach((p) => {
      let el = $(`[data-pid="${p.id}"]`, box);
      const sig = p.robot.name + JSON.stringify(p.robot) + p.nEx;
      if (el && el._sig === sig) return;
      const fresh = document.createElement('div');
      fresh.className = 'pj-bot' + (el ? '' : ' wiggle-in');
      fresh.dataset.pid = p.id;
      fresh._sig = sig;
      fresh.innerHTML = `<canvas aria-hidden="true"></canvas><b>${esc(p.robot.name)}</b>${p.nEx ? '' : '<i class="zz">sin jugadas</i>'}`;
      if (el) el.replaceWith(fresh); else box.appendChild(fresh);
      D.portrait($('canvas', fresh), p.robot, { fit: 27, mood: 'happy' });
    });
    const goal = K.thermoHTML(P.classExamples);
    if (P.sig.goal !== goal) $('#pjGoal').innerHTML = P.sig.goal = goal;
  }

  /* --- play: ranking, feed, goal; in "aviso" a giant countdown --- */
  function drawPlay(stage) {
    if (!$('.pj-rank', stage)) {
      stage.innerHTML = `<div class="pj-head" id="pjHead"></div>
        <div class="pj-cols"><section class="pj-rank card tape"><h2>${I.svg('trophy', 52)} Los mejores</h2><ol id="pjRank"></ol></section>
        <section class="pj-side"><div class="card tape pj-feed"><h2>${I.svg('mic', 44)} Lo que pasa</h2><ul id="pjFeed"></ul></div><div class="pj-goal card tape" id="pjGoal"></div></section></div>`;
    }
    const head = P.phase === 'aviso'
      ? `<div class="pj-count"><span>Quedan</span><b id="pjCd" class="num"></b><span>para entrenar</span></div>`
      : `<h1>${I.svg('ring', 80)} ¡Desafiá a tus compañeros!</h1>`;
    if (P.sig.head !== head) $('#pjHead').innerHTML = P.sig.head = head;
    const top = sorted().filter((p) => p.nEx > 0 || p.wins + p.losses + p.draws > 0).sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.robot.name.localeCompare(b.robot.name, 'es')).slice(0, 10);
    const rsig = top.map((p) => [p.id, p.rating, p.wins, p.draws, p.losses, p.robot.name, p.votes].join(',')).join('|');
    if (P.sig.rank !== rsig) {
      P.sig.rank = rsig;
      $('#pjRank').innerHTML = top.map((p, i) => `<li class="${i < 3 ? 'podium' : ''}"><b class="pos">${i + 1}</b><canvas data-pl="${p.id}" aria-hidden="true"></canvas><span class="nm">${esc(p.robot.name)}</span>${rec(p)}${p.votes ? `<span class="hv">${I.svg('heart', 30)}${p.votes}</span>` : ''}</li>`).join('') || '<li class="muted">Todavía nadie desafió.</li>';
      $$('#pjRank canvas').forEach((cv) => D.portrait(cv, P.players.get(cv.dataset.pl).robot, { fit: 27 }));
    }
    const feed = P.feed.slice(0, 5);
    const fsig = feed.map((f) => f.at + f.text).join('|');
    if (P.sig.feed !== fsig) {
      P.sig.feed = fsig;
      $('#pjFeed').innerHTML = feed.map((f, i) => `<li class="${i === 0 ? 'new' : ''}">${esc(f.text)}</li>`).join('') || '<li class="muted">Esperando el primer duelo…</li>';
    }
    const goal = K.thermoHTML(P.classExamples);
    if (P.sig.goal !== goal) $('#pjGoal').innerHTML = P.sig.goal = goal;
  }

  /* --- cup --- */
  function stopTheater() {
    if (P.theater) { P.theater.stop(); P.theater = null; }
    P.theaterId = null;
  }
  function currentLive(view, now) {
    const lives = view.matches.filter((m) => m.live);
    for (const m of lives) {
      const st = K.liveState(m, now);
      if (st !== 'terminado') return { m, st };
    }
    return lives.length ? { m: lives[lives.length - 1], st: 'terminado' } : null;
  }
  function betsBar(view, m) {
    const b = m.bets || { a: 0, b: 0, count: 0 };
    const tot = b.a + b.b;
    const pa = tot ? Math.max(10, Math.min(90, (b.a / tot) * 100)) : 50;
    return `<div class="pj-bets" data-m="${m.id}"><span class="bn a">${esc(view.players[m.a].name)}</span>
      <div class="bar"><i class="a" style="width:${pa}%"><b class="num">${b.a}</b></i><i class="b" style="width:${100 - pa}%"><b class="num">${b.b}</b></i></div>
      <span class="bn b">${esc(view.players[m.b].name)}</span><span class="bc">${I.svg('coin', 34)} ${b.count} apuestas</span></div>`;
  }
  function updateBets() {
    const view = P.torneo, bar = $('.pj-bets');
    if (!view || !bar) return;
    const m = view.matches.find((x) => x.id === bar.dataset.m);
    if (m) bar.outerHTML = betsBar(view, m);
  }
  function revealLines(view, now) {
    const done = view.matches.filter((m) => !m.live && !m.bye && m.winner).sort((x, y) => y.round - x.round || y.idx - x.idx);
    return done.slice(0, 4).map((m) => {
      const w = view.players[m.winner], l = view.players[m.winner === m.a ? m.b : m.a];
      return `<li><b>${esc(w.name)}</b> le ganó a ${esc(l.name)}</li>`;
    }).join('');
  }
  function drawCup(stage) {
    const view = P.torneo;
    if (!$('.pj-cupbox', stage)) {
      stage.innerHTML = `<div class="pj-cupbox"><div class="pj-livecol" id="pjLive"></div><div class="pj-bkcol card tape"><div class="bk-scroll"><canvas id="pjBk"></canvas></div><ul class="pj-ticker" id="pjTicker"></ul></div></div>`;
    }
    if (!view) { $('#pjLive').innerHTML = `<div class="pj-big">${I.svg('trophy', 120)}<h1>Armando la Copa…</h1></div>`; return; }
    const now = nowS();
    const cur = currentLive(view, now);
    const live = $('#pjLive');
    const box = $('.pj-cupbox');
    const active = cur && cur.st !== 'oculto' && now >= cur.m.betOpensAt - 2500 || (cur && cur.st === 'terminado');
    box.classList.toggle('reveal', !active);
    const R = view.rounds;
    // pick the first column so every slot stays readable from the back of the room
    const availH = Math.max(300, $('.pj-bkcol', stage).clientHeight - 110);
    let from = 0;
    while (from < R - 1 && (view.size / 2 ** (from + 1)) * (2 * 26 + 16) > availH) from++;
    if (active) from = Math.max(from, Math.max(0, R - 3));
    const slotH = Math.min(active ? 40 : 56, Math.floor((availH / (view.size / 2 ** (from + 1)) - 16) / 2));
    const sig = [from, slotH, active, $('.pj-bkcol', stage).clientWidth, view.matches.map((m) => (m.live ? K.liveState(m, now) : m.state) + (m.a || '') + (m.b || '') + (m.winner || '')).join(',')].join('|');
    if (sig !== P.sig.bk) {
      P.sig.bk = sig;
      K.drawBracket($('#pjBk'), view, { fromRound: from, slotH: Math.max(20, slotH), minCw: 150, fit: true, big: true, now });
    }
    const tk = revealLines(view, now);
    if (P.sig.tk !== tk) $('#pjTicker').innerHTML = P.sig.tk = tk;
    if (!cur) return;
    const { m, st } = cur;
    const lsig = [m.id, st, m.a, m.b, m.winner].join('|');
    if (lsig === P.sig.live) {
      const cd = $('#pjNowCd');
      if (cd) cd.textContent = Math.max(0, Math.ceil(((st === 'proximo' ? m.betOpensAt : m.startsAt) - now) / 1000));
      if (st === 'jugando' && !P.theater && !P.starting) startTheater(view, m);
      return;
    }
    P.sig.live = lsig;
    if (st !== 'jugando') stopTheater();
    const label = K.roundName(R, m.round);
    const pair = () => `<div class="pj-pair"><div class="side"><canvas data-sc="${m.a}"></canvas><b>${esc(view.players[m.a].name)}</b></div><span class="vs">VS</span><div class="side"><canvas data-sc="${m.b}"></canvas><b>${esc(view.players[m.b].name)}</b></div></div>`;
    const paint = () => $$('canvas[data-sc]', live).forEach((cv) => D.portrait(cv, view.players[cv.dataset.sc].look, { fit: 24, mood: 'happy' }));
    if (st === 'oculto') {
      live.innerHTML = `<div class="pj-big">${I.svg('flag', 120)}<h1>${label}</h1><p>Enseguida se sabe quién juega…</p></div>`;
    } else if (st === 'proximo') {
      live.innerHTML = `<h1 class="pj-title">${label}</h1>${pair()}<div class="pj-cd">Apuestas en <b id="pjNowCd" class="num"></b></div>`;
      paint();
      $('#pjNowCd').textContent = Math.max(0, Math.ceil((m.betOpensAt - now) / 1000));
    } else if (st === 'apuestas') {
      live.innerHTML = `<h1 class="pj-title">${label}: ¿quién gana?</h1>${pair()}<div class="pj-cd bet">Cierran en <b id="pjNowCd" class="num"></b></div>${betsBar(view, m)}`;
      paint();
      App.Snd.pop();
      const cd = $('#pjNowCd');
      if (cd) cd.textContent = Math.max(0, Math.ceil((m.startsAt - now) / 1000));
    } else if (st === 'jugando') {
      live.innerHTML = `<h1 class="pj-title small">${label}</h1><div id="pjStage"></div>${betsBar(view, m)}`;
      startTheater(view, m);
    } else {
      const w = view.players[m.winner];
      live.innerHTML = `<h1 class="pj-title">${label}</h1><div class="pj-winner"><canvas data-sc="${m.winner}"></canvas><div><span class="kicker">Ganó</span><b>${esc(w.name)}</b></div></div>${betsBar(view, m)}`;
      paint();
      burst(m.round === R - 1 ? 220 : 90);
      App.Snd.fanfare();
    }
  }
  async function startTheater(view, m) {
    if (P.theaterId === m.id && P.theater) return;
    stopTheater();
    P.theaterId = m.id;
    P.starting = true;
    let r = P.recs.get(m.id);
    try {
      for (let i = 0; i < 5 && !r; i++) {
        const res = await api('GET', cls(`/torneo/partido/${encodeURIComponent(m.id)}`));
        if (res.ok && res.json.recording) { r = res.json.recording; P.recs.set(m.id, r); } else await sleep(600);
        if (P.theaterId !== m.id) return;
      }
    } finally {
      P.starting = false;
    }
    const stage = $('#pjStage');
    if (!r || !stage || P.theaterId !== m.id) { if (P.theaterId === m.id) P.theaterId = null; return; }
    P.theater = App.Ring.playRec(r, { me: -1, host: stage, big: true, clock: () => (nowS() - m.startsAt) / 1000 });
  }

  /* --- awards: one by one --- */
  const AW = [
    ['alentador', 'El más alentador', 'horns', '#E5484D'],
    ['graciosa', 'Jugada más graciosa', 'mic', '#FF8A3D'],
    ['estratega', 'Mejor estratega', 'brain', '#3E7BFA'],
    ['masMejoro', 'El que más mejoró', 'bolt', '#30A46C'],
    ['mejorDiseno', 'Mejor diseño', 'heart', '#E93D82'],
    ['campeon', 'CAMPEÓN', 'crown', '#FFC53D'],
  ];
  const awardList = () => AW.filter(([k]) => P.awards && P.awards[k]);
  function drawAwards(stage) {
    const list = awardList();
    const sig = P.revealed + '|' + list.length;
    if (P.sig.aw === sig && $('.pj-aw', stage)) return;
    P.sig.aw = sig;
    const shown = list.slice(0, P.revealed);
    const cur = shown[shown.length - 1];
    let html;
    if (!P.awards) html = `<div class="pj-big">${I.svg('trophy', 140)}<h1>Premios</h1></div>`;
    else if (!cur) html = `<div class="pj-big pj-aw">${I.svg('trophy', 160)}<h1>¡Los premios!</h1><p class="hint">Espacio o clic para ver el primero</p></div>`;
    else {
      const [k, title, icon, color] = cur;
      const a = P.awards[k];
      html = `<div class="pj-aw" style="--ac:${color}"><div class="pj-aw-card"><header>${I.svg(icon, 70)}<b>${title}</b></header><canvas data-aw="${k}"></canvas><h2>${esc(a.name)}</h2><p>${esc(a.text)}</p></div>
        <div class="pj-aw-mini">${shown.slice(0, -1).map(([kk, , ic, col]) => `<span style="--ac:${col}"><canvas data-aw="${kk}"></canvas></span>`).join('')}</div>
        ${P.revealed >= list.length ? '' : '<p class="hint">Espacio o clic para el siguiente</p>'}</div>`;
    }
    stage.innerHTML = html;
    $$('canvas[data-aw]', stage).forEach((cv) => D.portrait(cv, P.awards[cv.dataset.aw].robot, { fit: 24, mood: 'happy' }));
    if (cur) { burst(cur[0] === 'campeon' ? 260 : 120); App.Snd.fanfare(); }
  }
  function nextAward() {
    if (P.phase !== 'premios' || !P.awards) return;
    if (P.revealed < awardList().length) { P.revealed++; P.sig.aw = null; render(); }
  }
  document.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'ArrowRight') && P.phase === 'premios' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); nextAward(); }
    if (e.key === 'f' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) toggleFull();
  });
  $('#stage').addEventListener('click', () => nextAward());
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {});
  }

  /* ---------- teacher strip ---------- */
  let confirmFor = null;
  async function goPhase(phase) {
    const r = await api('POST', cls('/fase'), { phase }, true);
    if (!r.ok) flash((r.json && r.json.error) || 'No se pudo cambiar la fase.');
    else loadState();
  }
  function flash(msg) {
    const t = $('#strip .flash');
    if (t) { t.textContent = msg; t.hidden = false; setTimeout(() => (t.hidden = true), 4500); }
  }
  function drawStrip() {
    const strip = $('#strip');
    const i = ORDER.indexOf(P.phase);
    if (confirmFor) {
      const text = confirmFor === 'nueva' ? '¿Empezar una clase nueva? Se guarda esta y arranca vacía.' : confirmFor === 'torneo' ? '¿Empezar la Copa? Los robots quedan congelados.' : '';
      strip.innerHTML = `<div class="ask"><span>${text}</span><button class="btn small go" data-yes>Sí</button><button class="btn small" data-no>No</button></div>`;
      return;
    }
    const next = ORDER[i + 1];
    strip.innerHTML = `<div class="chips" role="group" aria-label="Fases">${ORDER.map((p, k) => `<button class="pchip ${p === P.phase ? 'on' : k < i ? 'past' : ''}" data-ph="${p}" ${P.building ? 'disabled' : ''}>${LABEL[p]}</button>`).join('')}</div>
      <div class="acts">
        ${next ? `<button class="btn go" id="pjNext" ${P.building ? 'disabled' : ''}>${NEXT_BTN[P.phase]} ${I.svg('back', 18, 'flip')}</button>` : ''}
        ${P.phase === 'premios' && P.awards && P.revealed < awardList().length ? `<button class="btn go" id="pjAw">Siguiente premio</button>` : ''}
        <button class="btn small ghost" id="pjRobotsBtn">${I.svg('people', 20)} Robots <b class="num">${P.players.size}</b></button>
        <button class="btn small ghost" id="pjNew">Clase nueva</button>
        <button class="btn small ghost" id="pjSnd" aria-label="Sonido">${I.svg(App.S.sound ? 'soundon' : 'soundoff', 20)}</button>
        <button class="btn small ghost" id="pjFull" aria-label="Pantalla completa">${I.svg('full', 20)}</button>
      </div><span class="flash" hidden></span>`;
  }
  $('#strip').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    App.Snd.click();
    if (b.dataset.ph) {
      if (b.dataset.ph === 'torneo' && P.phase !== 'torneo') { confirmFor = 'torneo'; return drawStrip(); }
      return goPhase(b.dataset.ph);
    }
    if (b.id === 'pjNext') {
      const next = ORDER[ORDER.indexOf(P.phase) + 1];
      if (next === 'torneo') { confirmFor = 'torneo'; return drawStrip(); }
      return goPhase(next);
    }
    if (b.id === 'pjAw') return nextAward();
    if (b.id === 'pjNew') { confirmFor = 'nueva'; return drawStrip(); }
    if (b.id === 'pjRobotsBtn') return toggleDrawer();
    if (b.id === 'pjSnd') { App.S.sound = !App.S.sound; App.save(); return drawStrip(); }
    if (b.id === 'pjFull') return toggleFull();
    if (b.dataset.no !== undefined) { confirmFor = null; return drawStrip(); }
    if (b.dataset.yes !== undefined) {
      const what = confirmFor;
      confirmFor = null;
      P.building = true;
      drawStrip();
      if (what === 'torneo') await goPhase('torneo');
      else if (what === 'nueva') {
        const r = await api('POST', '/api/clase/nueva', {}, true);
        if (!r.ok) flash((r.json && r.json.error) || 'No se pudo.');
      }
      P.building = false;
      drawStrip();
    }
  });

  /* ---------- moderation drawer ---------- */
  let armed = null;
  function toggleDrawer() {
    const d = $('#drawer');
    d.hidden = !d.hidden;
    if (!d.hidden) drawDrawer();
  }
  function drawDrawer() {
    const d = $('#drawer');
    if (d.hidden) return;
    const list = sorted().sort((a, b) => a.robot.name.localeCompare(b.robot.name, 'es'));
    d.innerHTML = `<div class="dr-head"><h2>Robots</h2><button class="btn small ghost" id="drClose" aria-label="Cerrar">${I.svg('x', 22)}</button></div>
      <ul>${list.map((p) => `<li data-pid="${p.id}"><canvas data-pl="${p.id}" aria-hidden="true"></canvas><input value="${esc(p.robot.name)}" maxlength="${C.NAME_MAX}" aria-label="Nombre de ${esc(p.robot.name)}">
        <button class="btn small" data-rename="${p.id}">Cambiar</button><button class="btn small ghost" data-del="${p.id}">${armed === p.id ? '¿Seguro?' : I.svg('trash', 20)}</button></li>`).join('') || '<li class="muted">Todavía no entró nadie.</li>'}</ul>`;
    $$('#drawer canvas').forEach((cv) => D.portrait(cv, P.players.get(cv.dataset.pl).robot, { fit: 27 }));
  }
  $('#drawer').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'drClose') { $('#drawer').hidden = true; return; }
    if (b.dataset.rename) {
      const li = b.closest('li');
      const r = await api('PATCH', cls(`/jugadores/${b.dataset.rename}`), { name: $('input', li).value }, true);
      if (!r.ok) App.toast((r.json && r.json.error) || 'No se pudo cambiar.', 2500);
    } else if (b.dataset.del) {
      if (armed !== b.dataset.del) { armed = b.dataset.del; return drawDrawer(); }
      armed = null;
      await api('DELETE', cls(`/jugadores/${b.dataset.del}`), undefined, true);
      drawDrawer();
    }
  });
  setInterval(() => { if (!$('#drawer').hidden && !document.activeElement.closest('#drawer')) drawDrawer(); }, 3000);

  /* ---------- boot ---------- */
  setInterval(() => {
    const v = P.view;
    if (v === 'cup' || v === 'play' || v === 'lobby') draw();
    if (P.phase === 'torneo' && !P.es) fetchTorneo();
  }, 1000);
  setInterval(() => { if (P.phase === 'torneo' && P.view === 'cup') fetchTorneo(); }, 6000);
  window.addEventListener('resize', () => { P.sig = {}; render(); });
  (async function start() {
    P.sig = {};
    for (;;) {
      const r = await api('GET', '/api/clase');
      if (r.ok) { P.code = r.json.code; break; }
      $('#stage').innerHTML = '<div class="pj-big"><h1>Sin conexión con el servidor…</h1></div>';
      await sleep(3000);
    }
    await auth();
    await syncClock();
    connect();
    await loadState();
    drawStrip();
    window.__proy = { P };
  })();
})();
