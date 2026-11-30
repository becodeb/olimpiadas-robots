(function () {
  'use strict';
  const C = window.Core, D = window.Draw;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (v) => Math.round(v * 100);
  const LOCK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true" style="vertical-align:-1px"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const RIVAL_LOOK = { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'chica', sensores: [], body: '#A9B4C8', accent: '#6E7A90', face: 'decidido', calco: 'ninguno', accesorio: 'ninguno' };

  /* ---------- state ---------- */
  const KEY = 'olimpiadas-robots-v1';
  function defaultState() {
    return {
      v: 1,
      robot: { name: 'Robotín', traccion: 'ruedas', herramienta: 'pala', bateria: 'chica', sensores: ['ultra', 'linea'], body: '#FF8A3D', accent: '#2F6FED', face: 'feliz', calco: 'ninguno', accesorio: 'ninguno' },
      examples: [], nextId: 1, league: {}, tut: 0, analyst: 100, sound: true, labMode: 'dudas', funny: [], styled: false, history: [],
    };
  }
  let S = defaultState();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && p.v === 1) S = Object.assign(defaultState(), p);
    }
  } catch (e) { /* storage unavailable: start fresh */ }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
  }
  let _model = null;
  function model() {
    if (!_model) _model = C.trainModel(S.examples, S.robot.sensores);
    return _model;
  }
  function invalidate() { _model = null; }
  function myEntry() { return { spec: S.robot, model: model(), name: S.robot.name, look: S.robot }; }

  /* ---------- sound (WebAudio, starts after the first interaction) ---------- */
  const Snd = {
    ctx: null,
    init() {
      if (this.ctx) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      } catch (e) { this.ctx = null; }
    },
    ok() { return S.sound && this.ctx && this.ctx.state !== 'closed'; },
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
  };
  document.addEventListener('pointerdown', () => { Snd.init(); if (Snd.ctx && Snd.ctx.state === 'suspended') Snd.ctx.resume(); }, { capture: true });
  document.addEventListener('keydown', () => Snd.init(), { capture: true, once: true });

  /* ---------- UI helpers ---------- */
  let toastT = null;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.hidden = true), ms || 2600);
  }
  function modal(html, wire) {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-bg"><div class="panel" role="dialog" aria-modal="true">${html}</div></div>`;
    m.hidden = false;
    const close = () => { m.hidden = true; m.innerHTML = ''; };
    $$('[data-close]', m).forEach((b) => b.addEventListener('click', close));
    if (wire) wire(m, close);
  }
  function actChip(a, tool) {
    const A = C.ACT[a];
    if (!A) return '<span class="act-chip">—</span>';
    return `<span class="act-chip" style="background:${A.color};color:${A.ink}">${D.actionIcon(a, tool, 15)}${esc(C.actionLabel(a, tool))}</span>`;
  }
  function confBar(c, color) {
    return `<span class="conf"><span class="bar"><i style="width:${pct(c)}%;background:${color || 'var(--ink)'}"></i></span><span class="num">${pct(c)} %</span></span>`;
  }
  function sensorName(id) { const s = C.SENSORS.find((x) => x.id === id); return s ? s.name : ''; }
  function featValue(i, v) {
    const F = C.FEATURES[i];
    if (F.id === 'lado' || F.id === 'fuerza') return F.word(v);
    return `${F.word(v)} · ${F.toCode(v)} ${F.unit}`;
  }
  function fitCanvas(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return null;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  /* Situation picture: ring from above with both robots. */
  function drawSituation(cv, g, f, look, o) {
    const fc = fitCanvas(cv);
    if (!fc || !g) return;
    const { ctx, w, h } = fc;
    ctx.clearRect(0, 0, w, h);
    const R = Math.min(w, h) * 0.44, cx = w / 2, cy = h / 2;
    const k = R / C.RING_R;
    D.drawRing(ctx, cx, cy, R, { noLines: true });
    const P = (p) => [cx + p.x * k, cy + p.y * k];
    const [rx, ry] = P(g.rv);
    const sp = Math.hypot(g.rv.vx || 0, g.rv.vy || 0);
    if (sp > 4) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = Math.max(2, k * 1.2);
      ctx.lineCap = 'round';
      const ux = (g.rv.vx || 0) / sp, uy = (g.rv.vy || 0) / sp;
      for (let i = -1; i <= 1; i++) {
        const ox = -uy * i * 5 * k, oy = ux * i * 5 * k;
        ctx.beginPath();
        ctx.moveTo(rx - ux * 12 * k + ox, ry - uy * 12 * k + oy);
        ctx.lineTo(rx - ux * (12 + sp * 0.45) * k + ox, ry - uy * (12 + sp * 0.45) * k + oy);
        ctx.stroke();
      }
      ctx.restore();
    }
    D.drawRobot(ctx, (o && o.rivalLook) || RIVAL_LOOK, rx, ry, g.rv.h, k * 0.9);
    const [mx, my] = P(g.me);
    D.drawRobot(ctx, look, mx, my, g.me.h, k * 0.9);
    if (f && f[C.FI.fuerza] !== 0.5) {
      ctx.save();
      ctx.fillStyle = '#FFC21A';
      ctx.strokeStyle = D.INK;
      ctx.lineWidth = 2;
      D.star(ctx, (mx + rx) / 2, (my + ry) / 2, Math.max(7, k * 4), 8, 0.45);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    const tag = (x, y, txt, bg, fg) => {
      ctx.save();
      ctx.font = `800 ${Math.max(11, R * 0.11)}px "Baloo 2", sans-serif`;
      const tw = ctx.measureText(txt).width + 12, th = Math.max(16, R * 0.15);
      const yy = Math.max(th / 2 + 2, y - 13 * k);
      D.rr(ctx, x - tw / 2, yy - th / 2, tw, th, th / 2);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, x, yy + 1);
      ctx.restore();
    };
    tag(rx, ry, (o && o.rivalName) || 'RIVAL', '#FFFFFF', D.INK);
    tag(mx, my, 'VOS', '#FFC21A', D.INK);
  }

  /* ---------- navigation ---------- */
  const VIEWS = [
    { id: 'inicio', label: 'Inicio' },
    { id: 'taller', label: 'Taller' },
    { id: 'lab', label: 'Laboratorio' },
    { id: 'sumo', label: 'Sumo' },
    { id: 'proyector', label: 'Proyector' },
    { id: 'premios', label: 'Premios' },
  ];
  let current = 'inicio';
  const renderers = {};
  const leavers = {};
  function renderNav() {
    $('#nav').innerHTML = VIEWS.map((v) => {
      let badge = '';
      if (v.id === 'lab') badge = `<span class="badge num">${S.examples.length}/${C.BUDGET}</span>`;
      return `<button data-go="${v.id}" ${current === v.id ? 'aria-current="page"' : ''}>${v.label}${badge}</button>`;
    }).join('');
    $$('#nav [data-go]').forEach((b) => b.addEventListener('click', () => { Snd.click(); go(b.dataset.go); }));
    $('#meName').textContent = S.robot.name;
    D.portrait($('#meChip'), S.robot, { fit: 26 });
  }
  function go(id, arg) {
    if (leavers[current]) leavers[current]();
    current = id;
    VIEWS.forEach((v) => ($('#v-' + v.id).hidden = v.id !== id));
    renderNav();
    renderers[id](arg);
    window.scrollTo(0, 0);
    Tut.onView(id);
  }
  $('#soundBtn').addEventListener('click', () => {
    S.sound = !S.sound;
    save();
    $('#soundWave').style.display = S.sound ? '' : 'none';
    toast(S.sound ? 'Sonido prendido' : 'Sonido apagado', 1200);
  });

  /* ---------- home ---------- */
  let homeRaf = 0;
  renderers.inicio = function () {
    const started = S.tut === -1 || S.examples.length > 0;
    const evIll = {
      sumo: '<svg viewBox="0 0 200 90"><ellipse cx="100" cy="48" rx="78" ry="36" fill="#fff" stroke="#1D1A39" stroke-width="3"/><ellipse cx="100" cy="48" rx="70" ry="30" fill="#2A2640"/><rect x="66" y="38" width="24" height="18" rx="5" fill="#FF8A3D" stroke="#1D1A39" stroke-width="3"/><rect x="112" y="38" width="24" height="18" rx="5" fill="#2F6FED" stroke="#1D1A39" stroke-width="3"/><path d="M96 40l6 8-6 8" stroke="#FFC21A" stroke-width="4" fill="none" stroke-linecap="round"/></svg>',
      latas: '<svg viewBox="0 0 200 90"><rect x="20" y="62" width="160" height="10" rx="5" fill="#CFDCF1"/><g stroke="#1D1A39" stroke-width="3"><rect x="40" y="30" width="20" height="34" rx="4" fill="#E8392B"/><rect x="90" y="24" width="20" height="40" rx="4" fill="#19A55A"/><rect x="140" y="34" width="20" height="30" rx="4" fill="#2F6FED"/></g></svg>',
      laberinto: '<svg viewBox="0 0 200 90"><g fill="none" stroke="#1D1A39" stroke-width="5" stroke-linecap="round"><path d="M30 12h140v66H30z"/><path d="M60 12v40M90 78V40h30M150 12v36h-30"/></g><circle cx="45" cy="64" r="7" fill="#FFC21A" stroke="#1D1A39" stroke-width="3"/></svg>',
      futbol: '<svg viewBox="0 0 200 90"><rect x="16" y="10" width="168" height="70" rx="8" fill="#19A55A" stroke="#1D1A39" stroke-width="3"/><path d="M100 10v70" stroke="#fff" stroke-width="3"/><circle cx="100" cy="45" r="14" fill="none" stroke="#fff" stroke-width="3"/><circle cx="122" cy="52" r="6" fill="#fff" stroke="#1D1A39" stroke-width="2.5"/><rect x="16" y="30" width="8" height="30" fill="#fff" stroke="#1D1A39" stroke-width="2"/><rect x="176" y="30" width="8" height="30" fill="#fff" stroke="#1D1A39" stroke-width="2"/></svg>',
    };
    const EVENTS = [
      { id: 'sumo', name: 'Sumo', ready: true, text: 'Sacá al otro robot del ring. Importan el empuje, el agarre y saber dónde está el borde.' },
      { id: 'latas', name: 'Recolección de latas', ready: false, text: 'Juntar latas y llevarlas a la base. Ahí sirve el brazo con servo y el ultrasonido.' },
      { id: 'laberinto', name: 'Rescate en laberinto', ready: false, text: 'Encontrar la salida sin chocar. Ahí mandan los sensores laterales y de línea.' },
      { id: 'futbol', name: 'Fútbol 2 contra 2', ready: false, text: 'Por equipos. Cada uno entrena un robot con un rol distinto: arquero o delantero.' },
    ];
    $('#v-inicio').innerHTML = `
      <div class="hero">
        <div class="stack">
          <span class="kicker">6to grado · Programación y robótica</span>
          <h1>Olimpíadas <span>de Robots</span></h1>
          <p class="lead">Armá tu robot, enseñale a pensar con ejemplos y mandalo al ring. Nadie lo maneja: decide solo con lo que aprendió de vos.</p>
          <div class="row" style="margin-top:8px">
            <button class="btn primary big" id="homeGo">${started ? 'Seguir' : 'Empezar'}</button>
            ${started ? '<button class="btn" id="homeTut">Ver el tutorial de nuevo</button>' : ''}
          </div>
        </div>
        <canvas id="heroCv" aria-label="Tu robot y los rivales en el ring"></canvas>
      </div>
      <div class="loop panel">
        ${[
          ['Taller', 'Elegí piezas. No entra todo: hay límite de peso y de pines del Arduino.'],
          ['Laboratorio', 'Tu robot te muestra situaciones y vos le decís qué hacer. Cada respuesta es un ejemplo.'],
          ['Ring', 'Tu robot pelea solo, decidiendo con tus ejemplos. Se gana sacando al otro del ring.'],
          ['Repetición', 'Mirá por qué hizo cada cosa y corregilo con un ejemplo nuevo.'],
        ].map((s, i) => `<div class="step"><span class="n">${i + 1}</span><div><h3 style="font-size:19px">${s[0]}</h3><p class="small muted">${s[1]}</p></div></div>`).join('')}
      </div>
      <h2 style="margin-top:26px;font-size:30px">Pruebas</h2>
      <p class="muted">El mismo robot no tiene que ganar todo. En las escuderías (equipos mixtos de 4) cada uno entrena el robot de una prueba y se suman los puntos.</p>
      <div class="events">
        ${EVENTS.map((e) => `<div class="panel event ${e.ready ? '' : 'soon'}">
          <span class="chip tag" style="background:${e.ready ? 'var(--c-centro)' : 'var(--paper)'};color:${e.ready ? '#fff' : 'var(--ink-2)'}">${e.ready ? 'Disponible' : 'Próximamente'}</span>
          ${evIll[e.id]}
          <h3>${e.name}</h3>
          <p class="small muted">${e.text}</p>
          ${e.ready ? '<button class="btn small dark" data-go2="sumo">Ir al sumo</button>' : ''}
        </div>`).join('')}
      </div>
      <p class="tiny muted" style="margin-top:22px"><button class="btn small" id="resetAll">Borrar todo y empezar de cero</button></p>`;
    $('#homeGo').addEventListener('click', () => {
      if (S.tut === 0) Tut.start();
      else go(S.examples.length ? 'sumo' : 'taller');
    });
    const ht = $('#homeTut');
    if (ht) ht.addEventListener('click', () => Tut.start());
    $$('[data-go2]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go2)));
    $('#resetAll').addEventListener('click', () => modal(
      `<h3>¿Borrar todo?</h3><p>Se borran tu robot, tus ejemplos y los resultados de la liga.</p><div class="row"><button class="btn dark" id="yesReset">Sí, borrar</button><button class="btn" data-close>Cancelar</button></div>`,
      (m, close) => $('#yesReset', m).addEventListener('click', () => { S = defaultState(); save(); invalidate(); close(); go('inicio'); })
    ));
    const cv = $('#heroCv');
    const bots = [S.robot, ...C.RIVALS.map((r) => Object.assign({}, r.look, r.spec))];
    const t0 = performance.now();
    cancelAnimationFrame(homeRaf);
    const frame = (now) => {
      const fc = fitCanvas(cv);
      if (fc) {
        const { ctx, w, h } = fc;
        ctx.clearRect(0, 0, w, h);
        const R = Math.min(w, h) * 0.46;
        D.drawRing(ctx, w / 2, h / 2, R);
        const t = (now - t0) / 1000;
        bots.forEach((b, i) => {
          if (i === 0) {
            D.drawRobot(ctx, b, w / 2, h / 2 + Math.sin(t * 2) * 3, -Math.PI / 2 + Math.sin(t * 1.3) * 0.15, R / 26);
          } else {
            const a = t * 0.25 + (i / 4) * Math.PI * 2;
            const x = w / 2 + Math.cos(a) * R * 0.68, y = h / 2 + Math.sin(a) * R * 0.68;
            D.drawRobot(ctx, b, x, y, a + Math.PI, R / 40);
          }
        });
      }
      if (current === 'inicio') homeRaf = requestAnimationFrame(frame);
    };
    homeRaf = requestAnimationFrame(frame);
  };
  leavers.inicio = () => cancelAnimationFrame(homeRaf);

  /* ---------- workshop ---------- */
  const COLORS = ['#FF8A3D', '#E8392B', '#F0509A', '#8257E6', '#2F6FED', '#19A55A', '#FFC21A', '#F4F6FB', '#3A3552'];
  const FACES = [['feliz', 'Feliz'], ['decidido', 'Decidido'], ['dormilon', 'Dormilón'], ['picaro', 'Pícaro'], ['visor', 'Visor'], ['ciclope', 'Cíclope']];
  const CALCOS = [['ninguno', 'Nada'], ['rayo', 'Rayo'], ['estrella', 'Estrella'], ['llama', 'Llama'], ['corazon', 'Corazón'], ['flor', 'Flor'], ['numero', 'Número 7']];
  const ACCS = [['ninguno', 'Nada'], ['antena', 'Antena'], ['cuernos', 'Cuernos'], ['corona', 'Corona'], ['monio', 'Moño'], ['casco', 'Casco'], ['bandera', 'Bandera']];
  let tallerTab = 'piezas';
  function trySpec(change) {
    const cand = Object.assign({}, S.robot, change);
    const st = C.specStats(cand);
    if (!st.okW) return `No entra: pesaría ${st.weight} g y el máximo es ${C.LIMITS.weight} g. Sacá otra pieza primero.`;
    if (!st.okP) return `No entra: necesitaría ${st.pins} pines y tu Arduino tiene ${C.LIMITS.pins} libres. Sacá otro sensor primero.`;
    return null;
  }
  function applySpec(change) {
    const err = trySpec(change);
    if (err) {
      Snd.nope();
      toast(err, 3400);
      return false;
    }
    const before = C.visibleMask(S.robot.sensores);
    Object.assign(S.robot, change);
    const after = C.visibleMask(S.robot.sensores);
    const lost = C.FEATURES.filter((f, i) => before[i] && !after[i]).map((f) => f.label);
    if (lost.length) toast(`Ahora tu robot no ve: ${lost.join(', ')}. Tus ejemplos guardan ese dato, pero el cerebro ya no lo puede usar.`, 4200);
    invalidate();
    save();
    Snd.click();
    return true;
  }
  renderers.taller = function () {
    const R = S.robot;
    const st = C.specStats(R);
    const vis = C.visibleMask(R.sensores);
    const partCard = (group, p, pressed) => {
      const err = pressed ? null : trySpec({ [group]: p.id });
      return `<button class="part ${err ? 'nofit' : ''}" aria-pressed="${pressed}" data-part="${group}:${p.id}">
        <canvas data-look="${group}:${p.id}"></canvas>
        <div><h4>${p.name}</h4><div class="pro">+ ${p.pro}</div><div class="con">− ${p.con}</div>
        <div class="spec">${p.weight} g · ${p.pins ? p.pins + ' pin' : 'sin pines'} · ${p.real}</div></div></button>`;
    };
    const sensorCard = (s) => {
      const on = R.sensores.includes(s.id);
      const err = on ? null : trySpec({ sensores: [...R.sensores, s.id] });
      return `<button class="part ${err ? 'nofit' : ''}" aria-pressed="${on}" data-sensor="${s.id}">
        <canvas data-look="sensor:${s.id}"></canvas>
        <div><h4>${s.name}</h4><div class="small">${s.desc}</div>
        <div class="sees">${s.sees.map((id) => `<span class="chip">ve: ${C.FEATURES[C.FI[id]].label}</span>`).join('')}</div>
        <div class="spec">${s.weight} g · ${s.pins} ${s.pins > 1 ? 'pines' : 'pin'} · ${s.real}</div></div></button>`;
    };
    const lookOpts = (key, list) => `<div class="looks">${list.map(([id, name]) => `<button class="look-opt" aria-pressed="${R[key] === id}" data-lookopt="${key}:${id}"><canvas data-look="${key}:${id}"></canvas>${name}</button>`).join('')}</div>`;
    const swatches = (key) => `<div class="swatches">${COLORS.map((c) => `<button class="swatch" style="background:${c}" aria-label="Color ${c}" aria-pressed="${R[key] === c}" data-color="${key}:${c}"></button>`).join('')}</div>`;
    $('#v-taller').innerHTML = `
      <div class="taller">
        <div class="panel bot-card stack">
          <span class="kicker">Tu robot</span>
          <canvas class="big" id="bigBot" aria-label="Tu robot visto desde arriba"></canvas>
          <input class="name" id="botName" maxlength="16" value="${esc(R.name)}" aria-label="Nombre del robot">
          <div class="meter"><span>Peso</span><span class="bar"><i class="${st.weight > C.LIMITS.weight * 0.9 ? 'warn' : ''}" style="width:${Math.min(100, (st.weight / C.LIMITS.weight) * 100)}%"></i></span><span class="num">${st.weight} / ${C.LIMITS.weight} g</span></div>
          <div class="meter"><span>Pines</span><span class="bar"><i class="${st.pins >= C.LIMITS.pins ? 'warn' : ''}" style="width:${(st.pins / C.LIMITS.pins) * 100}%"></i></span><span class="num">${st.pins} / ${C.LIMITS.pins} libres</span></div>
          <div>
            <div class="small" style="font-weight:700;margin-bottom:4px">Lo que puede ver su cerebro</div>
            <div class="row" style="gap:5px">${C.FEATURES.map((f, i) => `<span class="chip ${vis[i] ? '' : 'lock'}">${vis[i] ? '' : LOCK + ' '}${f.label}</span>`).join('')}</div>
          </div>
        </div>
        <div class="panel stack">
          <div class="tabs" role="tablist">
            <button role="tab" aria-selected="${tallerTab === 'piezas'}" data-ttab="piezas">Piezas</button>
            <button role="tab" aria-selected="${tallerTab === 'estilo'}" data-ttab="estilo">Estilo</button>
            <span class="grow"></span><button class="btn primary" id="toLab">Listo: al laboratorio</button>
          </div>
          ${tallerTab === 'piezas' ? `
            <div class="part-group"><h3>Tracción</h3><div class="parts">${C.PARTS.traccion.map((p) => partCard('traccion', p, R.traccion === p.id)).join('')}</div></div>
            <div class="part-group"><h3>Herramienta</h3><div class="parts">${C.PARTS.herramienta.map((p) => partCard('herramienta', p, R.herramienta === p.id)).join('')}</div></div>
            <div class="part-group"><h3>Batería</h3><div class="parts">${C.PARTS.bateria.map((p) => partCard('bateria', p, R.bateria === p.id)).join('')}</div></div>
            <div class="part-group"><h3>Sensores</h3>
              <p class="small muted">Cada sensor le deja ver variables a la IA. Sin el sensor, el cerebro no ve esa variable aunque esté bien entrenado.</p>
              <div class="parts">${C.SENSORS.map(sensorCard).join('')}</div></div>` : `
            <div class="part-group"><h3>Color del cuerpo</h3>${swatches('body')}</div>
            <div class="part-group"><h3>Color de detalles</h3>${swatches('accent')}</div>
            <div class="part-group"><h3>Cara</h3>${lookOpts('face', FACES)}</div>
            <div class="part-group"><h3>Calco</h3>${lookOpts('calco', CALCOS)}</div>
            <div class="part-group"><h3>Accesorio</h3>${lookOpts('accesorio', ACCS)}</div>`}
        </div>
      </div>`;
    D.portrait($('#bigBot'), R, { fit: 27 });
    $$('#v-taller canvas[data-look]').forEach((cv) => {
      const [k, v] = cv.dataset.look.split(':');
      let look = Object.assign({}, R);
      if (k === 'sensor') look.sensores = [v];
      else look[k] = v;
      D.portrait(cv, look, { fit: 27 });
    });
    $('#botName').addEventListener('input', (e) => {
      S.robot.name = e.target.value.trim() || 'Sin nombre';
      S.styled = true;
      save();
      $('#meName').textContent = S.robot.name;
    });
    $$('[data-ttab]').forEach((b) => b.addEventListener('click', () => { tallerTab = b.dataset.ttab; Snd.click(); renderers.taller(); }));
    $$('[data-part]').forEach((b) => b.addEventListener('click', () => {
      const [g, id] = b.dataset.part.split(':');
      if (S.robot[g] === id) return;
      if (applySpec({ [g]: id })) { renderers.taller(); renderNav(); }
    }));
    $$('[data-sensor]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.sensor;
      const on = S.robot.sensores.includes(id);
      const list = on ? S.robot.sensores.filter((x) => x !== id) : [...S.robot.sensores, id];
      if (applySpec({ sensores: list })) renderers.taller();
    }));
    $$('[data-color]').forEach((b) => b.addEventListener('click', () => {
      const [k, c] = b.dataset.color.split(':');
      S.robot[k] = c;
      S.styled = true;
      save();
      Snd.click();
      renderers.taller();
      renderNav();
    }));
    $$('[data-lookopt]').forEach((b) => b.addEventListener('click', () => {
      const [k, v] = b.dataset.lookopt.split(':');
      S.robot[k] = v;
      S.styled = true;
      save();
      Snd.click();
      renderers.taller();
      renderNav();
    }));
    $('#toLab').addEventListener('click', () => { Tut.emit('taller-done'); go('lab'); });
  };

  /* ---------- lab ---------- */
  const L = { sit: null, pending: null, tab: 'mapa', mood: 'neutral', say: null, anim: null, pulse: null, seed: 1 };
  const TUTO_SITS = [
    { me: { x: -18, y: 0, h: 0 }, rv: { x: 22, y: 4, h: Math.PI, vx: 0, vy: 0 }, fuerza: 0.5, bat: 0.95, tl: 22 },
    { me: { x: -36, y: 6, h: 0 }, rv: { x: -6, y: 4, h: Math.PI, vx: -30, vy: 0 }, fuerza: 0.5, bat: 0.8, tl: 15 },
    { me: { x: 6, y: -4, h: 0 }, rv: { x: 8, y: 16, h: -Math.PI / 2, vx: 0, vy: -20 }, fuerza: 0.5, bat: 0.7, tl: 9 },
  ];
  function sitFrom(g, fuerza, bat, tl) {
    return { me: g.me, rv: g.rv, f: C.sense(g.me, g.rv, { fuerza, bat, timeLeft: tl }) };
  }
  function newSituation() {
    L.pending = null;
    const m = model();
    const n = S.examples.length;
    if (S.tut > 0 && n < TUTO_SITS.length) {
      const t = TUTO_SITS[n];
      L.sit = sitFrom(t, t.fuerza, t.bat, t.tl);
      return;
    }
    const rng = C.rngFrom(Date.now() % 100000 + L.seed++ * 7919);
    if (S.labMode === 'azar' || !n) {
      L.sit = C.makeSituation(rng);
      return;
    }
    let best = null;
    for (let i = 0; i < 48; i++) {
      const s = C.makeSituation(rng);
      const p = m.predict(s.f);
      if (p.neighbors.length && p.neighbors[0].d < 0.05) continue;
      const score = p.conf + rng() * 0.05;
      if (!best || score < best.score) best = { s, score };
    }
    L.sit = best ? best.s : C.makeSituation(rng);
  }
  function sayFor(p) {
    if (!S.examples.length) return 'Todavía no sé nada. ¿Qué hago acá?';
    if (p.conf < 0.35) return 'Acá no tengo idea… ¿qué hago?';
    if (p.conf < 0.55) return 'Mmm, no estoy seguro. ¿Qué hago?';
    return 'Creo que sé, pero confirmame.';
  }
  function exSummary(e, m) {
    const order = m.vis.slice().sort((a, b) => m.influence[b] - m.influence[a]).filter((i) => C.FEATURES[i].sensor || m.influence[i] > 0.15);
    return order.slice(0, 3).map((i) => `${C.FEATURES[i].label.toLowerCase()}: ${C.FEATURES[i].word(e.f[i])}`).join(' · ') || 'sin datos visibles';
  }
  function clashes(m) {
    const out = {};
    S.examples.forEach((a, i) => S.examples.forEach((b, j) => {
      if (j <= i || a.a === b.a) return;
      if (m.dist(a.f, b.f) < 0.07) { (out[a.id] = out[a.id] || []).push(b.id); (out[b.id] = out[b.id] || []).push(a.id); }
    }));
    return out;
  }
  function personaBar(per) {
    if (!per) return '<div class="persona"></div><div class="persona-legend muted">Sin ejemplos todavía</div>';
    const keys = ['embestidor', 'rodeador', 'torero', 'muralla'];
    return `<div class="persona">${keys.map((k) => `<i style="width:${per[k] * 100}%;background:${C.STYLES[k].color}" title="${C.STYLES[k].name}"></i>`).join('')}</div>
      <div class="persona-legend">${keys.map((k) => `<span style="--c:${C.STYLES[k].color}">${pct(per[k])} % ${C.STYLES[k].name.toLowerCase()}</span>`).join('')}</div>`;
  }
  function topStyle(per) {
    if (!per) return null;
    let b = null;
    for (const k in per) if (!b || per[k] > per[b]) b = k;
    return b;
  }
  function codeHTML(m, tool) {
    const rt = C.rulesTree(m);
    if (!rt) return '<p class="muted">Enseñale algunos ejemplos y acá vas a ver su cerebro escrito como un programa de Arduino.</p>';
    const lines = [];
    const k = (s) => `<span class="k">${s}</span>`;
    const fn = (a) => `<span class="f">${C.actionCode(a, tool)}</span>`;
    const walk = (t, ind) => {
      const pad = '  '.repeat(ind);
      if (t.leaf) {
        lines.push(`${pad}${fn(t.leaf)} <span class="c">// ${t.ok} de ${t.n} situaciones</span>`);
        return;
      }
      const F = C.FEATURES[t.i];
      lines.push(`${pad}${k('if')} (${F.code} &lt; <span class="n">${F.toCode(t.th)}</span>) {  <span class="c">// ${esc(F.label.toLowerCase())}: ${esc(F.word(t.th - 0.001))}</span>`);
      walk(t.l, ind + 1);
      lines.push(`${pad}} ${k('else')} {`);
      walk(t.r, ind + 1);
      lines.push(`${pad}}`);
    };
    walk(rt.tree, 1);
    return `<p class="small muted">Así se vería el cerebro de tu robot escrito como reglas. Es un resumen: el cerebro de verdad compara cada situación con tus ejemplos. Este programa decide igual que tu robot en <b>${pct(rt.fidelity)} de cada 100</b> situaciones de prueba.</p>
      <pre class="code"><span class="c">// Cerebro de ${esc(S.robot.name)} (${S.examples.length} ejemplos)</span>
${k('void')} <span class="f">loop</span>() {
  <span class="f">leerSensores</span>();
${lines.join('\n')}
}</pre>`;
  }
  function drawMap(cv, m) {
    const fc = fitCanvas(cv);
    if (!fc) return;
    const { ctx, w, h } = fc;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#F3F6FC';
    ctx.fillRect(0, 0, w, h);
    const vis = m.vis.slice().sort((a, b) => m.influence[b] - m.influence[a]);
    let ax = vis.includes(C.FI.dist) ? C.FI.dist : vis[0];
    let ay = vis.find((i) => i !== ax);
    if (m.influence[vis[0]] > 0) { ax = vis[0]; ay = vis[1]; }
    if (ay === undefined) ay = ax;
    const pad = 34, W = w - pad - 10, H = h - pad - 10;
    const X = (v) => pad + v * W, Y = (v) => 10 + (1 - v) * H;
    const base = L.sit ? L.sit.f : C.PROBES[0];
    if (m.n) {
      const nx = 30, ny = 26;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const f = base.slice();
        f[ax] = (i + 0.5) / nx;
        f[ay] = (j + 0.5) / ny;
        const p = m.predict(f);
        ctx.globalAlpha = 0.12 + 0.3 * p.conf;
        ctx.fillStyle = C.ACT[p.action].color;
        ctx.fillRect(X(i / nx), Y((j + 1) / ny), W / nx + 0.6, H / ny + 0.6);
      }
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = D.INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, 10, W, H);
    ctx.fillStyle = D.INK;
    ctx.font = '700 12px "Atkinson Hyperlegible", sans-serif';
    ctx.textAlign = 'center';
    const FX = C.FEATURES[ax], FY = C.FEATURES[ay];
    ctx.fillText(`${FX.label} →`, pad + W / 2, h - 6);
    ctx.save();
    ctx.translate(13, 10 + H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(`${FY.label} →`, 0, 0);
    ctx.restore();
    // neighbors lines
    const p = L.sit && m.n ? m.predict(L.sit.f) : null;
    if (p) {
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      p.neighbors.forEach((nb) => {
        ctx.beginPath();
        ctx.moveTo(X(L.sit.f[ax]), Y(L.sit.f[ay]));
        ctx.lineTo(X(nb.e.f[ax]), Y(nb.e.f[ay]));
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }
    S.examples.forEach((e) => {
      const x = X(e.f[ax]), y = Y(e.f[ay]);
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = C.ACT[e.a].color;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
      ctx.fillStyle = C.ACT[e.a].ink;
      ctx.font = '800 10px "Baloo 2", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(e.id), x, y + 1);
    });
    if (L.sit) {
      ctx.fillStyle = '#FFC21A';
      ctx.strokeStyle = D.INK;
      ctx.lineWidth = 2.5;
      D.star(ctx, X(L.sit.f[ax]), Y(L.sit.f[ay]), 12, 5, 0.45);
      ctx.fill();
      ctx.stroke();
    }
    if (L.pulse) {
      const e = S.examples.find((x) => x.id === L.pulse.id);
      const k = (performance.now() - L.pulse.t) / 800;
      if (e && k < 1) {
        ctx.beginPath();
        ctx.arc(X(e.f[ax]), Y(e.f[ay]), 9 + k * 34, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,194,26,${1 - k})`;
        ctx.lineWidth = 6;
        ctx.stroke();
        requestAnimationFrame(() => current === 'lab' && L.tab === 'mapa' && drawMap(cv, m));
      } else L.pulse = null;
    }
  }
  renderers.lab = function () {
    if (!L.sit) newSituation();
    const m = model();
    const R = S.robot;
    const tool = R.herramienta;
    const p = m.predict(L.sit.f);
    const per = C.personality(m, tool);
    const ds = C.doubtStats(m);
    const clash = clashes(m);
    const hot = m.vis.slice().sort((a, b) => m.influence[b] - m.influence[a]).filter((i) => m.influence[i] > 0.12).slice(0, 2);
    const say = L.say || sayFor(p);
    const mood = L.mood !== 'neutral' ? L.mood : p.conf < 0.5 ? 'doubt' : 'neutral';
    const full = S.examples.length >= C.BUDGET;
    const ts = topStyle(per);
    const varsHTML = C.FEATURES.map((F, i) => {
      if (!m.mask[i]) return `<div class="var locked"><span class="lbl">${F.label}</span><span class="val">${LOCK} Sin sensor: necesita ${sensorName(F.sensor)}</span></div>`;
      const v = L.sit.f[i];
      return `<div class="var ${hot.includes(i) ? 'hot' : ''}"><span class="lbl">${F.label}</span><span class="val">${esc(featValue(i, v))}</span><span class="gauge"><i style="width:${pct(F.id === 'fuerza' ? Math.abs(v - 0.5) * 2 : v)}%"></i></span></div>`;
    }).join('');
    const basis = p.neighbors.length ? p.neighbors.map((nb) => `<div class="ex-card">
        <div class="top"><span>Ejemplo #${nb.e.id}</span><span class="num">${C.similarity(nb.d)} % parecido</span></div>
        <canvas data-ex="${nb.e.id}"></canvas>${actChip(nb.e.a, tool)}</div>`).join('') : '<p class="small muted" style="grid-column:1/-1">Todavía no tiene ejemplos para comparar. Cuando le enseñes, acá vas a ver los 3 más parecidos que usa para decidir.</p>';
    const exRows = S.examples.slice().reverse().map((e) => `<div class="ex-row ${clash[e.id] ? 'clash' : ''} ${L.pulse && L.pulse.id === e.id ? 'new' : ''}">
        <span class="id">#${e.id}</span>${actChip(e.a, tool)}
        <span class="sum">${esc(exSummary(e, m))}${clash[e.id] ? `<br><b style="color:var(--bad)">¡Ojo! Se contradice con ${clash[e.id].map((x) => '#' + x).join(', ')}</b>` : ''}</span>
        <button class="btn small" data-del="${e.id}" aria-label="Borrar ejemplo ${e.id}">✕</button></div>`).join('') || '<p class="muted">Sin ejemplos todavía.</p>';
    const inflHTML = `<p class="small muted">Tu robot presta más atención a lo que más cambia tus decisiones. Si elegís distinto según la distancia, la distancia pesa más.</p>
      <div class="infl">${C.FEATURES.map((F, i) => m.mask[i]
        ? `<div class="r"><span>${F.label}</span><span class="bar"><i style="width:${pct(m.influence[i])}%"></i></span><span class="num">${m.n >= 4 && m.influence.some((x) => x > 0) ? pct(m.influence[i]) + ' %' : '—'}</span></div>`
        : `<div class="r locked"><span>${F.label}</span><span class="bar"></span><span>${LOCK}</span></div>`).join('')}</div>
      ${m.n < 4 || !m.influence.some((x) => x > 0) ? '<p class="small" style="margin-top:8px"><b>Enseñale al menos 4 ejemplos con decisiones distintas</b> para ver qué variables mira.</p>' : ''}`;
    $('#v-lab').innerHTML = `
      <div class="lab">
        <div class="panel" id="labSit">
          <div class="ask">
            <canvas id="labBot" class="${L.anim ? 'bounce' : ''}"></canvas>
            <div class="bubble">
              <div class="say">${esc(say)}</div>
              <div class="guess">${S.examples.length ? `<span class="small muted">Mi idea:</span> ${actChip(p.action, tool)} <span id="confWrap">${confBar(L.anim ? L.anim.from : p.conf, C.ACT[p.action].color)}</span>` : '<span class="small muted">No tengo ningún ejemplo todavía.</span>'}</div>
            </div>
          </div>
          <div class="situ">
            <canvas id="situCv" aria-label="La situación vista desde arriba"></canvas>
            <div><div class="small" style="font-weight:700;margin-bottom:4px">Lo que ve tu robot</div><div class="vars">${varsHTML}</div></div>
          </div>
          ${L.pending ? `<div class="warn-box" style="margin-top:12px">
              <b>¡Ojo! Esto es casi igual a ${L.pending.conflicts.map((e) => `el ejemplo #${e.id}, donde le dijiste «${esc(C.actionLabel(e.a, tool))}»`).join(' y ')}.</b>
              <span class="small">Si le enseñás las dos cosas en la misma situación, se va a confundir.</span>
              <div class="row"><button class="btn small dark" id="pReplace">Reemplazar el viejo</button><button class="btn small" id="pKeep">Guardar los dos</button><button class="btn small" id="pCancel">Cancelar</button></div>
            </div>` : ''}
          <div class="actions" role="group" aria-label="¿Qué tiene que hacer?">
            ${C.ACTIONS.map((A) => `<button class="act ${S.examples.length && p.action === A.id ? 'guessed' : ''}" data-act="${A.id}" style="background:${A.color};color:${A.ink}" ${full || L.pending || L.anim ? 'disabled' : ''}>
              ${D.actionIcon(A.id, tool, 30)}<b>${esc(C.actionLabel(A.id, tool))}</b><span>${esc(C.actionDesc(A.id, tool))}</span></button>`).join('')}
          </div>
          ${full ? `<div class="warn-box" style="margin-top:10px;border-color:var(--ink);background:var(--gold-soft)"><b>Llegaste a ${C.BUDGET} ejemplos.</b><span class="small">Para enseñarle algo nuevo, borrá uno que no sirva (pestaña «Ejemplos»).</span></div>` : ''}
          <div class="lab-foot">
            <button class="btn small" id="otherSit" ${L.anim ? 'disabled' : ''}>Otra situación</button>
            <div class="toggle" role="group" aria-label="Qué situaciones mostrar">
              <button aria-pressed="${S.labMode === 'dudas'}" data-mode="dudas">Donde duda</button>
              <button aria-pressed="${S.labMode === 'azar'}" data-mode="azar">Al azar</button>
            </div>
            <div class="budget grow"><span class="num">${S.examples.length}/${C.BUDGET}</span><span class="dots">${Array.from({ length: C.BUDGET }, (_, i) => `<i class="${i < S.examples.length ? 'on' : ''}"></i>`).join('')}</span></div>
            <button class="btn small dark" id="labToRing" ${S.examples.length ? '' : 'disabled'}>Probar en el ring</button>
          </div>
          <h3 style="margin-top:16px">En qué se basó</h3>
          <p class="small muted" style="margin-bottom:8px">Para decidir, busca los 3 ejemplos tuyos más parecidos a esta situación y hace lo que dicen.</p>
          <div class="basis">${basis}</div>
        </div>
        <div class="panel stack" id="brain">
          <div class="row"><h2 class="grow">Cerebro de ${esc(R.name)}</h2></div>
          <div class="brain-head">
            <div class="stat"><div class="tiny muted">Seguridad del cerebro</div><div class="big num">${pct(ds.avg)} %</div><div class="tiny">Duda en ${ds.doubts} de ${ds.total} situaciones de prueba</div></div>
            <div class="stat"><div class="tiny muted">Personalidad</div><div class="big" style="font-size:22px">${ts ? `${pct(per[ts])} % ${C.STYLES[ts].name.toLowerCase()}` : '—'}</div><div class="tiny">${ts ? C.STYLES[ts].desc : 'Calculada con lo que le enseñes'}</div></div>
          </div>
          ${personaBar(per)}
          <div class="tabs" role="tablist">
            ${[['mapa', 'Mapa'], ['mira', 'Qué mira'], ['ejemplos', `Ejemplos (${S.examples.length})`], ['codigo', 'Código Arduino']].map(([id, lb]) => `<button role="tab" aria-selected="${L.tab === id}" data-ltab="${id}">${lb}</button>`).join('')}
          </div>
          <div id="brainBody">
            ${L.tab === 'mapa' ? `<div class="map-wrap"><canvas id="mapCv" aria-label="Mapa del cerebro"></canvas></div><p class="small muted" style="margin-top:6px">Cada círculo es un ejemplo tuyo. La estrella es la situación de ahora y las líneas la unen con los 3 ejemplos que usa. El color de fondo muestra qué haría en cada lugar del mapa.</p>` : ''}
            ${L.tab === 'mira' ? inflHTML : ''}
            ${L.tab === 'ejemplos' ? `<div class="ex-list">${exRows}</div>` : ''}
            ${L.tab === 'codigo' ? codeHTML(m, tool) : ''}
          </div>
        </div>
      </div>`;
    D.portrait($('#labBot'), R, { fit: 24, mood });
    drawSituation($('#situCv'), L.sit, L.sit.f, R);
    $$('canvas[data-ex]').forEach((cv) => {
      const e = S.examples.find((x) => x.id === +cv.dataset.ex);
      if (e && e.g) drawSituation(cv, e.g, e.f, R);
    });
    if (L.tab === 'mapa') drawMap($('#mapCv'), m);
    if (L.anim) {
      const to = p.conf;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const i = $('#confWrap .bar i'), n = $('#confWrap .num');
        if (i) i.style.width = pct(to) + '%';
        if (n) n.textContent = pct(to) + ' %';
      }));
      $('#brain').classList.add('glow');
    }
    $$('[data-act]').forEach((b) => b.addEventListener('click', () => teach(b.dataset.act)));
    $('#otherSit').addEventListener('click', () => { Snd.click(); L.say = null; L.mood = 'neutral'; newSituation(); renderers.lab(); });
    $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { S.labMode = b.dataset.mode; save(); L.say = null; newSituation(); renderers.lab(); }));
    $$('[data-ltab]').forEach((b) => b.addEventListener('click', () => { L.tab = b.dataset.ltab; Snd.click(); renderers.lab(); }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => {
      const id = +b.dataset.del;
      S.examples = S.examples.filter((e) => e.id !== id);
      invalidate();
      save();
      Snd.click();
      toast(`Ejemplo #${id} borrado`, 1400);
      renderers.lab();
      renderNav();
    }));
    $('#labToRing').addEventListener('click', () => go('sumo'));
    if (L.pending) {
      $('#pReplace').addEventListener('click', () => {
        const ids = L.pending.conflicts.map((e) => e.id);
        S.examples = S.examples.filter((e) => !ids.includes(e.id));
        const a = L.pending.a;
        L.pending = null;
        teach(a, true);
      });
      $('#pKeep').addEventListener('click', () => { const a = L.pending.a; L.pending = null; teach(a, true); });
      $('#pCancel').addEventListener('click', () => { L.pending = null; renderers.lab(); });
    }
    if (!S.examples.length || p.conf < 0.5) { if (!L.anim && !L.doubtPlayed) { Snd.doubt(); L.doubtPlayed = true; } }
  };
  function teach(a, force) {
    if (S.examples.length >= C.BUDGET) return;
    const m = model();
    if (!force) {
      const cf = m.conflicts(L.sit.f, a);
      if (cf.length) {
        L.pending = { a, conflicts: cf };
        Snd.doubt();
        renderers.lab();
        $('#labSit').classList.add('shake');
        return;
      }
    }
    const before = m.n ? m.predict(L.sit.f).conf : 0;
    const dBefore = C.doubtStats(m).doubts;
    const e = { id: S.nextId++, f: L.sit.f.slice(), a, g: { me: L.sit.me, rv: L.sit.rv }, src: 'lab' };
    S.examples.push(e);
    invalidate();
    save();
    Snd.ding();
    const dAfter = C.doubtStats(model()).doubts;
    L.anim = { from: before };
    L.pulse = { id: e.id, t: performance.now() };
    L.mood = 'happy';
    const lines = ['¡Ahhh, entendí!', '¡Anotado!', '¡Listo, ya sé!', '¡Eso me sirve!', '¡Ding! Aprendido.'];
    L.say = `${lines[e.id % lines.length]} Acá: ${C.actionLabel(a, S.robot.herramienta)}.`;
    if (dAfter < dBefore) toast(`Ahora duda en ${dAfter} situaciones (antes ${dBefore})`, 1800);
    renderers.lab();
    renderNav();
    Tut.emit('example-added');
    setTimeout(() => {
      L.anim = null;
      L.mood = 'neutral';
      L.say = null;
      L.doubtPlayed = false;
      if (current === 'lab') { newSituation(); renderers.lab(); }
      else newSituation();
    }, 1500);
  }
