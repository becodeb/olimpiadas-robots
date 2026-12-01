/* state.js — shared app object: saved state, sound, helpers, navigation. Other scripts plug into window.App. */
(function () {
  'use strict';
  const C = window.Core, D = window.Draw;
  /* "/?muestra": a demo for the teacher. It never joins the class, never syncs and keeps its own saved robot. */
  const DEMO = /[?&]muestra(?:[=&#]|$)/.test(location.search);
  const App = (window.App = {
    C, D, demo: DEMO,
    mode: 'solo', // 'solo' | 'clase' (class module flips this and adds missions / the hidden "Clase" tab)
    Net: null, // class module plugs in here
    view: 'taller',
    views: {}, // id -> { render(arg), leave() }
    tabs: [
      { id: 'taller', label: 'Taller', icon: 'taller' },
      { id: 'entrenar', label: 'Entrenar', icon: 'entrenar' },
      { id: 'ring', label: 'Ring', icon: 'ring' },
      { id: 'album', label: 'Figuritas', icon: 'sticker' },
      { id: 'clase', label: 'Clase', icon: 'people', hidden: true }, // unused in solo mode
    ],
    missions: [], // filled by missions.js (and extended by the class module)
    changeHooks: [],
  });

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (v) => Math.round(v * 100);
  Object.assign(App, { $, $$, esc, pct });

  /* ---------- state ---------- */
  const KEY = DEMO ? 'olimpiadas-v2-muestra' : 'olimpiadas-v2';
  const DEFAULT_NAME = 'Robotín';
  function defaultState() {
    return {
      v: 2,
      robot: { name: DEFAULT_NAME, traccion: 'ruedas', herramienta: 'pala', bateria: 'chica', sensores: ['ultra', 'linea'], body: '#FF8A3D', accent: '#3E7BFA', face: 'feliz', calco: 'ninguno', accesorio: 'ninguno' },
      examples: [], nextId: 1, league: {}, history: [], funny: [], sound: true, introSeen: false,
      flags: {}, stats: { taught: 0, corrections: 0, actions: {} }, stickers: {},
    };
  }
  let S = defaultState();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && p.v === 2) S = Object.assign(defaultState(), p);
    }
  } catch (e) { /* storage unavailable: start fresh */ }
  App.S = S;
  App.DEFAULT_NAME = DEFAULT_NAME;
  App.STORE_KEY = KEY;
  App.freshState = defaultState;
  App.save = function () {
    try { localStorage.setItem(KEY, JSON.stringify(App.S)); } catch (e) { /* ignore */ }
  };
  App.reset = function () {
    App.S = defaultState();
    App.invalidate();
    App.save();
  };

  let _model = null;
  App.model = () => (_model = _model || C.trainModel(App.S.examples, App.S.robot.sensores));
  App.invalidate = () => { _model = null; };
  /* Never block teaching at the budget: when full, drop the most redundant example (the one closest to
     another example with the same action; the oldest if none repeat). Returns a short note or ''. */
  App.makeRoom = function () {
    const ex = App.S.examples;
    if (ex.length < C.BUDGET) return '';
    const m = App.model();
    let drop = 0, best = Infinity;
    for (let i = 0; i < ex.length; i++) {
      for (let j = 0; j < ex.length; j++) {
        if (i === j || ex[i].a !== ex[j].a) continue;
        const d = m.dist(ex[i].f, ex[j].f);
        if (d < best) { best = d; drop = i; }
      }
    }
    const gone = ex.splice(drop, 1)[0];
    App.invalidate();
    return `Ya tenía ${C.BUDGET}: saqué la jugada #${gone.id}, que se repetía.`;
  };
  App.myEntry = () => C.brainEntry(JSON.parse(JSON.stringify(App.S.robot)), App.S.examples.slice());
  App.lookOf = (entry) => Object.assign({}, entry.look, entry.spec);
  App.sig = () => JSON.stringify([App.S.robot.traccion, App.S.robot.herramienta, App.S.robot.bateria, App.S.robot.sensores, App.S.examples.map((e) => [e.id, e.a])]);
  App.LIGA1 = C.RIVALS.map((r) => r.id);
  App.LIGA2 = C.RIVALS2.map((r) => r.id);
  App.OPPONENTS = [C.SPARRING, ...C.RIVALS, ...C.RIVALS2];
  App.opp = (id) => App.OPPONENTS.find((o) => o.id === id);
  App.bestResult = function (id) {
    const r = App.S.league[id];
    if (!r || !r.attempts.length) return null;
    return Math.max(...r.attempts.map((a) => a.w));
  };
  App.won = (id) => App.bestResult(id) === 1;
  App.liga1Done = () => App.LIGA1.every(App.won);
  App.liga2Done = () => App.LIGA2.every(App.won);
  App.sensorName = (id) => { const s = C.SENSORS.find((x) => x.id === id); return s ? s.name : ''; };

  /* ---------- progress that travels with the robot (home code) ---------- */
  /* Everything but the robot and its examples (those have their own endpoint): flags, stats, stickers, league results.
     Small on purpose: the server keeps at most 32 KB of it. */
  App.progressOut = function (slim) {
    const S = App.S, keep = slim ? 4 : 12;
    const league = {};
    Object.keys(S.league).forEach((id) => { league[id] = { attempts: S.league[id].attempts.slice(-keep) }; });
    return {
      v: 1, nextId: S.nextId, league, history: S.history.slice(slim ? -20 : -80), funny: S.funny.slice(-20),
      flags: S.flags, stats: S.stats, stickers: S.stickers, introSeen: !!S.introSeen, lastSeenAt: S.lastSeenAt || 0,
    };
  };
  App.progressBlob = function () {
    let p = App.progressOut();
    if (JSON.stringify(p).length > 30000) p = App.progressOut(true);
    return p;
  };
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  /* how 'take': a fresh browser adopts the server's copy. 'merge': an existing browser keeps whatever is richer. */
  App.progressIn = function (p, how) {
    if (!isObj(p)) return;
    const S = App.S;
    if (how === 'take') {
      ['league', 'flags', 'stats', 'stickers'].forEach((k) => { if (isObj(p[k])) S[k] = p[k]; });
      ['history', 'funny'].forEach((k) => { if (Array.isArray(p[k])) S[k] = p[k]; });
      if (Number.isFinite(p.nextId)) S.nextId = Math.max(S.nextId, p.nextId);
      if (Number.isFinite(p.lastSeenAt)) S.lastSeenAt = p.lastSeenAt;
      S.stats = Object.assign({ taught: 0, corrections: 0, actions: {} }, S.stats);
      return;
    }
    if (isObj(p.stickers)) Object.keys(p.stickers).forEach((id) => { if (!S.stickers[id] || p.stickers[id] < S.stickers[id]) S.stickers[id] = p.stickers[id]; });
    if (isObj(p.stats)) {
      Object.keys(p.stats).forEach((k) => {
        const v = p.stats[k];
        if (typeof v === 'number') S.stats[k] = Math.max(S.stats[k] || 0, v);
        else if (isObj(v)) { const o = (S.stats[k] = isObj(S.stats[k]) ? S.stats[k] : {}); Object.keys(v).forEach((a) => { o[a] = Math.max(o[a] || 0, v[a] || 0); }); }
        else if (S.stats[k] === undefined) S.stats[k] = v;
      });
    }
    if (isObj(p.flags)) Object.keys(p.flags).forEach((k) => { if (S.flags[k] === undefined || (p.flags[k] === true && S.flags[k] === false)) S.flags[k] = p.flags[k]; });
    if (isObj(p.league)) Object.keys(p.league).forEach((id) => { const a = p.league[id] && p.league[id].attempts; if (Array.isArray(a) && (!S.league[id] || S.league[id].attempts.length < a.length)) S.league[id] = { attempts: a }; });
    ['history', 'funny'].forEach((k) => { if (Array.isArray(p[k]) && p[k].length > S[k].length) S[k] = p[k]; });
    if (Number.isFinite(p.nextId)) S.nextId = Math.max(S.nextId, p.nextId);
  };
  /* A restored robot that has no saved flags (it never synced any) still has to skip the beginner steps. */
  App.inferFlags = function () {
    const S = App.S;
    S.flags.listo = true;
    if (S.robot.name !== DEFAULT_NAME) { S.flags.named = true; S.flags.pintado = true; }
    if (S.examples.length >= 5) S.flags.ex5 = true;
    S.stats.taught = Math.max(S.stats.taught || 0, S.examples.length);
    S.nextId = Math.max(S.nextId, 1 + Math.max(0, ...S.examples.map((e) => e.id)));
    S.introSeen = true;
  };

  /* Anything that changes the game calls this: missions, album and badges re-check themselves. */
  App.onChange = (fn) => App.changeHooks.push(fn);
  App.changed = function () {
    App.save();
    App.changeHooks.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  };

  if (DEMO) {
    document.title = 'Muestra · ' + document.title;
    const tag = document.createElement('div');
    tag.id = 'demoTag';
    tag.className = 'demo-tag';
    tag.setAttribute('role', 'note');
    tag.innerHTML = window.Icons.svg('bulb', 22) + '<b>Modo muestra</b><span>no entra a la clase</span>';
    document.body.appendChild(tag);
  }

  /* ---------- sound (WebAudio, starts after the first interaction) ---------- */
  const Snd = (App.Snd = {
    ctx: null,
    init() {
      if (this.ctx) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      } catch (e) { this.ctx = null; }
    },
    ok() { return App.S.sound && this.ctx && this.ctx.state !== 'closed'; },
    tone(f, dur, type, vol, f2, delay) {
      if (!this.ok()) return;
      const c = this.ctx, t = c.currentTime + (delay || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + dur + 0.05);
    },
    noise(dur, vol, freq, q, freq2, delay) {
      if (!this.ok()) return;
      const c = this.ctx, t = c.currentTime + (delay || 0);
      const len = Math.max(1, Math.floor(c.sampleRate * dur));
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource();
      src.buffer = buf;
      const flt = c.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(freq || 1000, t);
      if (freq2) flt.frequency.exponentialRampToValueAtTime(freq2, t + dur);
      flt.Q.value = q || 1;
      const g = c.createGain();
      g.gain.setValueAtTime(vol || 0.2, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt).connect(g).connect(c.destination);
      src.start(t);
    },
    click() { this.tone(660, 0.06, 'triangle', 0.08); },
    pop() { this.tone(520, 0.09, 'sine', 0.12, 880); },
    ding() { this.tone(988, 0.5, 'sine', 0.22); this.tone(1480, 0.45, 'sine', 0.12, null, 0.07); this.tone(1976, 0.35, 'triangle', 0.05, null, 0.12); },
    doubt() { this.tone(440, 0.18, 'triangle', 0.1, 470); this.tone(392, 0.28, 'triangle', 0.1, 330, 0.16); },
    nope() { this.tone(220, 0.25, 'square', 0.06, 160); },
    thud(p) { this.tone(130, 0.22, 'sine', Math.min(0.5, 0.18 + p * 0.01), 45); this.noise(0.12, 0.25, 400, 0.8); },
    spark() { this.noise(0.08, 0.12, 3500, 2, 6000); },
    grind() { this.noise(0.18, 0.06, 1800, 3, 900); },
    fall() { this.noise(0.7, 0.25, 1600, 1.2, 200); this.tone(300, 0.7, 'sawtooth', 0.06, 60); this.tone(70, 0.4, 'sine', 0.4, 40, 0.55); },
    whistle() { this.tone(2100, 0.12, 'sine', 0.12, 2300); this.tone(2100, 0.35, 'sine', 0.12, 2250, 0.16); },
    fanfare() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.32, 'square', 0.06, null, i * 0.12)); this.tone(1047, 0.7, 'triangle', 0.1, null, 0.5); },
    sad() { [392, 349, 311].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.1, null, i * 0.2)); },
    ole() { this.noise(0.9, 0.18, 700, 0.7, 1100); this.tone(523, 0.3, 'triangle', 0.08, 659, 0.1); },
    lift() { this.tone(200, 0.25, 'square', 0.06, 600); },
    grab() { this.tone(900, 0.06, 'square', 0.08); this.tone(700, 0.06, 'square', 0.08, null, 0.06); },
    sticker() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.1, null, i * 0.09)); },
  });
  document.addEventListener('pointerdown', () => { Snd.init(); if (Snd.ctx && Snd.ctx.state === 'suspended') Snd.ctx.resume(); }, { capture: true });
  document.addEventListener('keydown', () => Snd.init(), { capture: true, once: true });

  /* ---------- small UI helpers ---------- */
  let toastT = null;
  App.toast = function (msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.hidden = true), ms || 2800);
  };

  let lastFocus = null;
  App.modal = function (html, wire, cls) {
    const m = $('#modal');
    lastFocus = document.activeElement;
    m.innerHTML = `<div class="modal-bg"><div class="card modal-card ${cls || ''}" role="dialog" aria-modal="true">${html}</div></div>`;
    m.hidden = false;
    const close = () => {
      m.hidden = true;
      m.innerHTML = '';
      if (lastFocus && lastFocus.focus && lastFocus.isConnected) lastFocus.focus();
    };
    $$('[data-close]', m).forEach((b) => b.addEventListener('click', close));
    $('.modal-bg', m).addEventListener('pointerdown', (e) => { if (e.target.classList.contains('modal-bg')) close(); });
    if (wire) wire(m, close);
    const first = $('button, [href], input', m);
    if (first) first.focus();
    return close;
  };
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const m = $('#modal');
    if (!m.hidden) { m.hidden = true; m.innerHTML = ''; }
    else if (App.closeSheet) App.closeSheet();
  });

  App.actChip = function (a, tool) {
    const A = C.ACT[a];
    if (!A) return '<span class="act-chip">—</span>';
    return `<span class="act-chip" style="background:${A.color};color:${A.ink}">${window.Icons.act(a, tool, 18)}${esc(C.actionLabel(a, tool))}</span>`;
  };
  App.ACT_COLORS = { empujar: '#E5484D', rodear: '#3E7BFA', esquivar: '#FFC53D', centro: '#30A46C', esperar: '#8E4EC6', herramienta: '#E93D82' };
  App.ACT_INK = { empujar: '#fff', rodear: '#fff', esquivar: '#2A2833', centro: '#fff', esperar: '#fff', herramienta: '#fff' };
  C.ACTIONS.forEach((a) => { a.color = App.ACT_COLORS[a.id]; a.ink = App.ACT_INK[a.id]; });
  C.ACT.esperar.label = 'Esperar';
  Object.keys(C.STYLES).forEach((k) => { C.STYLES[k].color = { embestidor: '#E5484D', rodeador: '#3E7BFA', torero: '#FFC53D', muralla: '#30A46C' }[k]; });

  App.topStyle = function (per) {
    if (!per) return null;
    let b = null;
    for (const k in per) if (!b || per[k] > per[b]) b = k;
    return b;
  };
  App.personaBar = function (per) {
    if (!per) return '<div class="persona"></div>';
    const keys = ['embestidor', 'rodeador', 'torero', 'muralla'];
    return `<div class="persona" role="img" aria-label="Personalidad: ${keys.map((k) => pct(per[k]) + ' % ' + C.STYLES[k].name).join(', ')}">${keys.map((k) => `<i style="width:${per[k] * 100}%;background:${C.STYLES[k].color}" title="${C.STYLES[k].name}"></i>`).join('')}</div>
      <div class="persona-legend">${keys.map((k) => `<span style="--c:${C.STYLES[k].color}">${C.STYLES[k].name}</span>`).join('')}</div>`;
  };
  App.styleChip = function (per) {
    const ts = App.topStyle(per);
    if (!ts) return '';
    return `<span class="style-chip" style="background:${C.STYLES[ts].color};color:${ts === 'torero' ? '#2A2833' : '#fff'}">${C.STYLES[ts].name} ${pct(per[ts])} %</span>`;
  };

  /* Short words for what the robot sees: icon + 1-2 words. */
  App.SEE = [
    { icon: 'dist', word: (v) => (v < 0.04 ? 'pegado' : v < 0.2 ? 'cerca' : v < 0.5 ? 'a medias' : 'lejos') },
    { icon: 'ang', word: (v) => (v < 0.3 ? 'de frente' : v < 0.7 ? 'al costado' : 'atrás') },
    { icon: 'ataca', word: (v) => (v < 0.2 ? 'quieto' : v < 0.6 ? 'se acerca' : 'viene rápido') },
    { icon: 'borde', word: (v) => (v < 0.12 ? '¡al filo!' : v < 0.3 ? 'borde cerca' : v < 0.6 ? 'a medias' : 'en el centro') },
    { icon: 'lado', word: (v) => (v < 0.2 ? 'costado libre' : v < 0.6 ? 'algo viene' : '¡de costado!') },
    { icon: 'fuerza', word: (v) => (v < 0.2 ? 'me empujan' : v < 0.42 ? 'me tocan' : v <= 0.6 ? 'sin empuje' : v < 0.9 ? 'empujo' : 'empujo fuerte') },
    { icon: 'bat', word: (v) => (v < 0.35 ? 'casi vacía' : v < 0.7 ? 'a medias' : 'llena') },
    { icon: 'clock', word: (v) => (v < 0.2 ? '¡se acaba!' : v < 0.5 ? 'poco tiempo' : 'mucho tiempo') },
  ];
  /* Chips for the 8 things the robot can see. Sensors it lacks show a lock. */
  App.seeChips = function (f, mask, o) {
    o = o || {};
    return C.FEATURES.map((F, i) => {
      if (o.skip && o.skip.includes(i)) return '';
      const E = App.SEE[i];
      const ico = E.icon === 'bat' ? window.Icons.battery(f ? f[i] : 1, 22) : window.Icons.svg(E.icon, 22);
      if (!mask[i]) {
        if (o.hideLocked) return '';
        return `<button class="see locked" data-lock="${i}" aria-label="${F.label}: sin sensor. Tocá para saber cuál pieza lo da">${window.Icons.svg('lock', 16, 'lk')}${ico}<span>sin sensor</span></button>`;
      }
      const hot = o.hot && o.hot.includes(i) ? ' hot' : '';
      return `<span class="see${hot}" title="${esc(F.label)}">${ico}<span>${E.word(f[i])}</span></span>`;
    }).join('');
  };
  /* Big battery + pie clock: the two variables that matter most, each with a tiny "why it matters" line. */
  App.scoreboard = function (f, o) {
    o = o || {};
    const bat = f[6], sec = Math.ceil(f[7] * C.ROUND_TIME - 1e-6), sz = o.small ? 34 : 46, I = window.Icons;
    return `<div class="scoreboard ${o.small ? 'small' : ''}" role="group" aria-label="Batería y tiempo">
      <div class="sc"><span class="sc-ic" data-sz="${sz}">${I.bigBattery(bat, sz)}</span><div class="sc-t"><b class="num">${pct(bat)} %</b><span>Pila baja: empuja más flojo</span></div></div>
      <div class="sc"><span class="sc-ic">${I.pie(f[7], sz)}</span><div class="sc-t"><b class="num">${sec} s</b><span>Si se acaba, gana el del centro</span></div></div>
    </div>`;
  };
  /* The scoreboard's battery follows the simulated drain while an action preview plays. */
  App.setScoreBat = function (root, bat) {
    const sc = App.$('.scoreboard .sc', root);
    if (!sc) return;
    const ic = App.$('.sc-ic', sc), n = App.$('.sc-t b', sc), v = pct(bat);
    if (sc.dataset.v === String(v)) return;
    sc.dataset.v = String(v);
    ic.innerHTML = window.Icons.bigBattery(bat, +ic.dataset.sz || 46);
    n.textContent = v + ' %';
  };
  App.wireLocks = function (root) {
    App.$$('[data-lock]', root).forEach((b) => b.addEventListener('click', () => {
      const F = C.FEATURES[+b.dataset.lock];
      const s = C.SENSORS.find((x) => x.id === F.sensor);
      App.Snd.nope();
      App.toast(F.sensor ? `Esto lo ve el sensor «${s.name}». Se pone en el Taller.` : '', 3200);
    }));
  };

  /* ---------- navigation ---------- */
  App.renderNav = function () {
    const nav = $('#nav');
    nav.innerHTML = App.tabs.map((t) => `<button class="tab" data-go="${t.id}" ${t.hidden ? 'hidden' : ''} ${App.view === t.id ? 'aria-current="page"' : ''}>${window.Icons.svg(t.icon, 28)}<span>${t.label}</span></button>`).join('');
    $$('#nav [data-go]').forEach((b) => b.addEventListener('click', () => { Snd.click(); App.go(b.dataset.go); }));
    $('#meName').textContent = App.S.robot.name;
    D.portrait($('#meChip'), App.S.robot, { fit: 26 });
    $('#soundBtn').innerHTML = window.Icons.svg(App.S.sound ? 'soundon' : 'soundoff', 26);
  };
  App.go = function (id, arg) {
    const prev = App.views[App.view];
    if (prev && prev.leave) prev.leave();
    App.view = id;
    $$('.view').forEach((v) => (v.hidden = v.id !== 'v-' + id));
    App.closeSheet && App.closeSheet();
    App.renderNav();
    App.views[id].render(arg);
    window.scrollTo(0, 0);
    App.changed();
  };
  $('#soundBtn').addEventListener('click', () => {
    App.S.sound = !App.S.sound;
    App.save();
    $('#soundBtn').innerHTML = window.Icons.svg(App.S.sound ? 'soundon' : 'soundoff', 26);
  });

  /* "Wiggle" a node once (happy reaction). */
  App.wiggle = function (el, cls) {
    if (!el) return;
    const c = cls || 'wiggle-once';
    el.classList.remove(c);
    void el.offsetWidth;
    el.classList.add(c);
  };
})();
