/* core.js — game data, k-NN model and sumo simulation. No DOM access. */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const angDiff = (a, b) => {
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  };
  function rngFrom(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const RING_R = 50; // cm
  const BOT_R = 9; // cm (collision radius)
  const ROUND_TIME = 15; // s
  const SUDDEN_T = 7; // s: the ring shrinks during the last SUDDEN_T seconds of a round
  const RING_MIN_R = 32; // cm
  /* Deterministic ring radius at round time t: full size, then a smooth shrink in the last SUDDEN_T seconds. */
  function ringRadius(t) {
    const k = (t - (ROUND_TIME - SUDDEN_T)) / SUDDEN_T;
    if (!(k > 0)) return RING_R;
    const e = Math.min(1, k);
    return RING_R - (RING_R - RING_MIN_R) * e * e * (3 - 2 * e);
  }
  const DECIDE_EVERY = 0.3; // s
  const BUDGET = 40;
  const LIMITS = { weight: 800, pins: 5 };

  /* ---------- Parts ---------- */
  const PARTS = {
    traccion: [
      { id: 'ruedas', name: 'Ruedas', weight: 120, pins: 0, pro: 'Rápidas y ágiles', con: 'Poco agarre: te empujan fácil', real: '2 motores con ruedas de goma' },
      { id: 'orugas', name: 'Orugas', weight: 320, pins: 0, pro: 'Casi imposibles de empujar', con: 'Lentas y pesadas', real: '2 motores con orugas, como un tanque' },
    ],
    herramienta: [
      { id: 'pala', name: 'Pala', weight: 180, pins: 1, pro: 'Levanta al rival y le saca el agarre', con: 'Solo sirve si lo agarrás de frente', real: 'Rampa de metal movida por un servo' },
      { id: 'brazo', name: 'Brazo con servo', weight: 160, pins: 1, pro: 'Agarra al rival: no se puede escapar', con: 'Tenés que estar pegado', real: 'Pinza movida por un servo' },
      { id: 'paragolpes', name: 'Paragolpes', weight: 240, pins: 0, pro: 'Embestida muy fuerte', con: 'Es pesado', real: 'Barra de aluminio con resortes' },
    ],
    bateria: [
      { id: 'chica', name: 'Batería chica', weight: 90, pins: 0, pro: 'Liviana', con: 'Se gasta rápido: al final empujás menos', real: '4 pilas AA' },
      { id: 'grande', name: 'Batería grande', weight: 280, pins: 0, pro: 'Dura todo el duelo', con: 'Pesa mucho', real: 'Batería recargable de litio' },
    ],
  };

  const SENSORS = [
    { id: 'ultra', name: 'Ultrasonido', weight: 35, pins: 2, sees: ['dist', 'ang', 'ataca'], real: 'HC-SR04 (usa 2 pines: trig y echo)', desc: 'Manda un sonido y escucha el eco, como un murciélago. Sabe dónde está el rival.' },
    { id: 'linea', name: 'Infrarrojo de línea', weight: 20, pins: 2, sees: ['borde'], real: '2 sensores TCRT5000 mirando el piso', desc: 'Mira el piso y ve la línea blanca del borde del ring.' },
    { id: 'lateral', name: 'Sensor lateral', weight: 25, pins: 1, sees: ['lado'], real: 'Sensor infrarrojo a cada costado', desc: 'Avisa si algo se le acerca de costado.' },
    { id: 'corriente', name: 'Sensor de corriente', weight: 15, pins: 1, sees: ['fuerza'], real: 'ACS712 (mide la corriente de los motores)', desc: 'Mide cuánta fuerza hacen los motores: sabe si empuja o si lo empujan.' },
  ];

  const TRACTION = {
    ruedas: { speed: 34, accel: 70, turn: 4.2, grip: 0.5, thrust: 1.0 },
    orugas: { speed: 21, accel: 55, turn: 1.7, grip: 1.6, thrust: 1.15 },
  };

  /* ---------- Variables the AI can see ---------- */
  const FEATURES = [
    { id: 'dist', label: 'Distancia al rival', sensor: 'ultra', code: 'distancia', unit: 'cm', toCode: (v) => Math.round(v * 100),
      word: (v) => (v < 0.04 ? 'pegado' : v < 0.2 ? 'cerca' : v < 0.5 ? 'a media distancia' : 'lejos') },
    { id: 'ang', label: 'Dónde está el rival', sensor: 'ultra', code: 'angulo', unit: '°', toCode: (v) => Math.round(v * 180),
      word: (v) => (v < 0.1 ? 'justo adelante' : v < 0.3 ? 'adelante, medio de costado' : v < 0.7 ? 'al costado' : 'atrás') },
    { id: 'ataca', label: 'El rival viene atacando', sensor: 'ultra', code: 'velRival', unit: 'cm/s', toCode: (v) => Math.round(v * 30),
      word: (v) => (v < 0.2 ? 'no, está quieto' : v < 0.6 ? 'se acerca' : '¡viene a toda velocidad!') },
    { id: 'borde', label: 'Distancia al borde', sensor: 'linea', code: 'borde', unit: 'cm', toCode: (v) => Math.round(v * 50),
      word: (v) => (v < 0.12 ? '¡al filo!' : v < 0.3 ? 'cerca' : v < 0.6 ? 'a media distancia' : 'lejos (en el centro)') },
    { id: 'lado', label: 'Ataque de costado', sensor: 'lateral', code: 'costado', unit: '%', toCode: (v) => Math.round(v * 100),
      word: (v) => (v < 0.2 ? 'nada' : v < 0.6 ? 'algo se acerca de costado' : '¡me atacan de costado!') },
    { id: 'fuerza', label: 'Empujo o me empujan', sensor: 'corriente', code: 'corriente', unit: '%', toCode: (v) => Math.round((v - 0.5) * 200),
      word: (v) => (v < 0.2 ? '¡me están empujando!' : v < 0.42 ? 'me tocan' : v <= 0.6 ? 'nada' : v < 0.9 ? 'estoy empujando' : 'empujo con todo') },
    { id: 'bat', label: 'Mi batería', sensor: null, code: 'bateria', unit: '%', toCode: (v) => Math.round(v * 100),
      word: (v) => (v < 0.35 ? 'casi vacía' : v < 0.7 ? 'por la mitad' : 'llena') },
    { id: 'tiempo', label: 'Tiempo que queda', sensor: null, code: 'tiempo', unit: 's', toCode: (v) => Math.round(v * ROUND_TIME),
      word: (v) => (v < 0.2 ? '¡se termina!' : v < 0.5 ? 'poco' : 'mucho') },
  ];
  const FI = {};
  FEATURES.forEach((f, i) => (FI[f.id] = i));

  const ACTIONS = [
    { id: 'empujar', label: 'Empujar', color: '#E8392B', ink: '#fff', desc: 'Ir de frente con todo.', code: 'empujar();' },
    { id: 'rodear', label: 'Rodear', color: '#2F6FED', ink: '#fff', desc: 'Dar la vuelta y atacarlo de costado.', code: 'rodear();' },
    { id: 'esquivar', label: 'Esquivar', color: '#FFC21A', ink: '#1D1A39', desc: 'Saltar al costado para que pase de largo.', code: 'esquivar();' },
    { id: 'centro', label: 'Al centro', color: '#19A55A', ink: '#fff', desc: 'Volver al medio del ring, lejos del borde.', code: 'irAlCentro();' },
    { id: 'esperar', label: 'Esperar firme', color: '#8257E6', ink: '#fff', desc: 'Quedarse quieto mirando al rival, bien plantado.', code: 'esperar();' },
    { id: 'herramienta', label: 'Herramienta', color: '#F0509A', ink: '#fff', desc: 'Usar la herramienta.', code: 'usarHerramienta();' },
  ];
  const ACT = {};
  ACTIONS.forEach((a) => (ACT[a.id] = a));
  const TOOL_ACTION = {
    pala: { label: '¡Pala!', desc: 'Meter la pala abajo del rival y levantarlo.', code: 'levantarConPala();' },
    brazo: { label: 'Agarrar', desc: 'Agarrarlo con la pinza para que no escape.', code: 'agarrar();' },
    paragolpes: { label: 'Embestida', desc: 'Embestida con el paragolpes: un golpe muy fuerte.', code: 'embestir();' },
  };
  function actionLabel(id, tool) {
    if (id === 'herramienta' && tool) return TOOL_ACTION[tool].label;
    return ACT[id] ? ACT[id].label : id;
  }
  function actionDesc(id, tool) {
    if (id === 'herramienta' && tool) return TOOL_ACTION[tool].desc;
    return ACT[id].desc;
  }
  function actionCode(id, tool) {
    if (id === 'herramienta' && tool) return TOOL_ACTION[tool].code;
    return ACT[id].code;
  }

  const STYLES = {
    embestidor: { name: 'Embestidor', color: '#E8392B', desc: 'Va de frente y empuja con todo.' },
    rodeador: { name: 'Rodeador', color: '#2F6FED', desc: 'Da la vuelta y ataca de costado.' },
    torero: { name: 'Torero', color: '#FFC21A', desc: 'Esquiva cerca del borde para que el otro se caiga solo.' },
    muralla: { name: 'Muralla', color: '#19A55A', desc: 'Se planta en el centro y no hay quién lo mueva.' },
  };
  function actionStyle(a, tool) {
    if (a === 'empujar') return 'embestidor';
    if (a === 'rodear') return 'rodeador';
    if (a === 'esquivar') return 'torero';
    if (a === 'centro' || a === 'esperar') return 'muralla';
    if (a === 'herramienta') return tool === 'brazo' ? 'rodeador' : tool === 'pala' ? 'muralla' : 'embestidor';
    return 'muralla';
  }

  /* ---------- Spec helpers ---------- */
  function findPart(group, id) {
    return PARTS[group].find((p) => p.id === id);
  }
  function specStats(spec) {
    let weight = 0, pins = 0;
    ['traccion', 'herramienta', 'bateria'].forEach((g) => {
      const p = findPart(g, spec[g]);
      weight += p.weight;
      pins += p.pins;
    });
    spec.sensores.forEach((id) => {
      const s = SENSORS.find((x) => x.id === id);
      weight += s.weight;
      pins += s.pins;
    });
    return { weight, pins, mass: weight / 1000, okW: weight <= LIMITS.weight, okP: pins <= LIMITS.pins };
  }
  function visibleMask(sensores) {
    return FEATURES.map((f) => !f.sensor || sensores.includes(f.sensor));
  }

  /* ---------- k-NN model ---------- */
  function trainModel(examples, sensores) {
    const mask = visibleMask(sensores);
    const vis = [];
    mask.forEach((m, i) => m && vis.push(i));
    const n = examples.length;
    const labels = [...new Set(examples.map((e) => e.a))];
    const eps = new Array(FEATURES.length).fill(0);
    if (n >= 4 && labels.length >= 2) {
      for (const i of vis) {
        let mean = 0;
        for (const e of examples) mean += e.f[i];
        mean /= n;
        let sst = 0;
        for (const e of examples) sst += (e.f[i] - mean) ** 2;
        let ssb = 0;
        for (const l of labels) {
          const g = examples.filter((e) => e.a === l);
          let m = 0;
          for (const e of g) m += e.f[i];
          m /= g.length;
          ssb += g.length * (m - mean) ** 2;
        }
        const ssw = sst - ssb;
        const dfw = Math.max(1, n - labels.length);
        // epsilon-squared: between-group effect, corrected for small samples
        eps[i] = sst > 1e-6 ? Math.max(0, (ssb - (labels.length - 1) * (ssw / dfw)) / sst) : 0;
      }
    }
    const maxEps = Math.max(0, ...eps);
    const w = FEATURES.map((f, i) => (!mask[i] ? 0 : maxEps > 0.04 ? 0.3 + 0.7 * (eps[i] / maxEps) : 1));
    const wsum = vis.reduce((s, i) => s + w[i], 0) || 1;
    const epsSum = vis.reduce((s, i) => s + eps[i], 0);
    const influence = FEATURES.map((f, i) => (mask[i] && epsSum > 0.04 ? eps[i] / epsSum : 0));

    function dist(a, b) {
      let s = 0;
      for (const i of vis) {
        const d = a[i] - b[i];
        s += w[i] * d * d;
      }
      return Math.sqrt(s / wsum);
    }
    function neighbors(x, k) {
      const arr = examples.map((e) => ({ e, d: dist(x, e.f) }));
      arr.sort((p, q) => p.d - q.d);
      return arr.slice(0, k);
    }
    function predict(x) {
      if (!n) return { action: null, conf: 0, neighbors: [], votes: {} };
      const nb = neighbors(x, Math.min(3, n));
      const votes = {};
      let tot = 0;
      for (const o of nb) {
        const v = 1 / (o.d + 0.08);
        votes[o.e.a] = (votes[o.e.a] || 0) + v;
        tot += v;
      }
      let best = null;
      for (const a in votes) if (!best || votes[a] > votes[best]) best = a;
      const share = votes[best] / tot;
      const conf = share * (0.4 + 0.6 * Math.exp(-nb[0].d * 3));
      return { action: best, conf, neighbors: nb, votes };
    }
    function conflicts(x, a) {
      return examples.filter((e) => e.a !== a && dist(x, e.f) < 0.07);
    }
    return { examples, mask, vis, w, eps, influence, dist, predict, neighbors, conflicts, n };
  }
  function similarity(d) {
    return Math.round(100 * Math.exp(-d * 3));
  }

  /* ---------- Sensing (shared by lab situations and the ring) ---------- */
  function sense(me, rv, st) {
    const dx = rv.x - me.x, dy = rv.y - me.y;
    const cd = Math.hypot(dx, dy) || 0.001;
    const gap = Math.max(0, cd - 2 * BOT_R);
    const toR = Math.atan2(dy, dx);
    const ang = Math.abs(angDiff(toR, me.h)) / Math.PI;
    const closing = -((rv.vx || 0) * dx + (rv.vy || 0) * dy) / cd;
    const ataca = clamp(closing / 30, 0, 1);
    const borde = clamp(((st.ringR || RING_R) - Math.hypot(me.x, me.y)) / 50, 0, 1);
    const deg = ang * 180;
    const lado = gap < 26 && deg > 40 && deg < 140 ? 0.3 + 0.7 * clamp(1 - gap / 26, 0, 1) : 0;
    return [clamp(gap / 100, 0, 1), ang, ataca, borde, lado, st.fuerza, st.bat, clamp(st.timeLeft / ROUND_TIME, 0, 1)];
  }

  /* A random but physically consistent situation for the lab. */
  function makeSituation(rng) {
    const maxR = RING_R - 2;
    let me, rv, tries = 0;
    do {
      const r1 = Math.sqrt(rng()) * maxR, a1 = rng() * TAU;
      me = { x: r1 * Math.cos(a1), y: r1 * Math.sin(a1) };
      const r2 = Math.sqrt(rng()) * maxR, a2 = rng() * TAU;
      rv = { x: r2 * Math.cos(a2), y: r2 * Math.sin(a2) };
      if (rng() < 0.3) {
        // often put them close together: that is where sumo decisions matter
        const a = rng() * TAU, d = 2 * BOT_R + rng() * 14;
        rv = { x: me.x + Math.cos(a) * d, y: me.y + Math.sin(a) * d };
      }
      tries++;
    } while ((Math.hypot(rv.x - me.x, rv.y - me.y) < 2 * BOT_R || Math.hypot(rv.x, rv.y) > maxR) && tries < 60);
    const toR = Math.atan2(rv.y - me.y, rv.x - me.x);
    const pick = rng();
    me.h = toR + (pick < 0.5 ? (rng() - 0.5) * 0.9 : pick < 0.8 ? (rng() - 0.5) * 3.2 : rng() * TAU);
    const toMe = toR + Math.PI;
    rv.h = toMe + (rng() < 0.55 ? (rng() - 0.5) * 0.8 : (rng() - 0.5) * 4);
    const spd = rng() < 0.5 ? 8 + rng() * 26 : 0;
    rv.vx = Math.cos(rv.h) * spd;
    rv.vy = Math.sin(rv.h) * spd;
    const gap = Math.hypot(rv.x - me.x, rv.y - me.y) - 2 * BOT_R;
    let fuerza = 0.5;
    if (gap < 1.2) {
      const meFacing = Math.abs(angDiff(toR, me.h)) < 0.8;
      const rvFacing = Math.abs(angDiff(toMe, rv.h)) < 0.8;
      fuerza = meFacing && rvFacing ? 0.97 : rvFacing ? 0.08 : meFacing ? 0.82 : 0.35;
    }
    const bat = 0.2 + 0.8 * rng();
    const tl = rng() * ROUND_TIME;
    const f = sense(me, rv, { fuerza, bat, timeLeft: tl });
    return { me, rv, f };
  }

  /* Themed lab situations: each theme is a different kind of moment, so the kid meets variety. Same physical
     rules as makeSituation (positions inside the ring, robots apart, features computed by sense). */
  const LAB_THEMES = ['rival_borde', 'yo_borde', 'pila_baja', 'poco_tiempo', 'empujado', 'ataque_lado', 'rival_lejos', 'cara_a_cara'];
  function makeLabSituation(rng, theme) {
    if (!LAB_THEMES.includes(theme)) theme = LAB_THEMES[Math.floor(rng() * LAB_THEMES.length)];
    if (theme === 'pila_baja' || theme === 'poco_tiempo') {
      const s = makeSituation(rng);
      const bat = theme === 'pila_baja' ? 0.04 + 0.2 * rng() : s.f[FI.bat];
      const tl = theme === 'poco_tiempo' ? 0.4 + rng() * 3.2 : s.f[FI.tiempo] * ROUND_TIME;
      return { me: s.me, rv: s.rv, f: sense(s.me, s.rv, { fuerza: s.f[FI.fuerza], bat, timeLeft: tl }), theme };
    }
    const maxR = RING_R - 2, pol = (r, a) => ({ x: r * Math.cos(a), y: r * Math.sin(a) });
    const wob = (w) => (rng() - 0.5) * w;
    for (let tries = 0; tries < 80; tries++) {
      const a0 = rng() * TAU;
      let me, rv, mh = null, rh = null, spd = 0, fuerza = 0.5;
      if (theme === 'rival_borde') {
        rv = pol(39 + rng() * 9, a0);
        me = pol(rng() * 28, a0 + wob(2.6));
      } else if (theme === 'yo_borde') {
        me = pol(39 + rng() * 9, a0);
        rv = pol(rng() * 30, a0 + wob(2.6));
      } else if (theme === 'rival_lejos') {
        me = pol(18 + rng() * 22, a0);
        rv = pol(18 + rng() * 22, a0 + Math.PI + wob(0.8));
      } else {
        // empujado, ataque_lado, cara_a_cara: close together somewhere in the ring
        me = pol(Math.sqrt(rng()) * 34, a0);
        const d = 2 * BOT_R + (theme === 'empujado' ? rng() * 1.0 : 2 + rng() * (theme === 'ataque_lado' ? 16 : 22)), a = rng() * TAU;
        rv = { x: me.x + Math.cos(a) * d, y: me.y + Math.sin(a) * d };
      }
      const dx = rv.x - me.x, dy = rv.y - me.y, cd = Math.hypot(dx, dy);
      if (cd < 2 * BOT_R || Math.hypot(me.x, me.y) > maxR || Math.hypot(rv.x, rv.y) > maxR) continue;
      const toR = Math.atan2(dy, dx), toMe = toR + Math.PI;
      if (theme === 'rival_borde') { mh = toR + wob(1.2); rh = rng() < 0.5 ? toMe + wob(1) : rng() * TAU; }
      else if (theme === 'yo_borde') { mh = rng() < 0.5 ? toR + wob(1.4) : rng() * TAU; rh = toMe + wob(0.7); spd = rng() < 0.6 ? 8 + rng() * 22 : 0; }
      else if (theme === 'rival_lejos') { mh = toR + wob(2); rh = rng() * TAU; spd = rng() < 0.35 ? 8 + rng() * 14 : 0; }
      else if (theme === 'empujado') {
        mh = toR + Math.PI + wob(1.6) + (rng() < 0.4 ? Math.PI / 2 : 0);
        rh = toMe + wob(0.3); spd = 12 + rng() * 18; fuerza = 0.08;
      } else if (theme === 'ataque_lado') {
        const side = rng() < 0.5 ? 1 : -1;
        mh = toR - side * (Math.PI / 2 + wob(0.7));
        rh = toMe + wob(0.35); spd = 14 + rng() * 18;
      } else { // cara_a_cara
        mh = toR + wob(0.4); rh = toMe + wob(0.4); spd = rng() < 0.6 ? 6 + rng() * 22 : 0;
        if (cd - 2 * BOT_R < 1.2) fuerza = 0.97;
      }
      me.h = mh;
      rv.h = rh;
      rv.vx = Math.cos(rh) * spd;
      rv.vy = Math.sin(rh) * spd;
      const bat = 0.35 + 0.65 * rng(), tl = 3 + rng() * (ROUND_TIME - 3);
      return { me, rv, f: sense(me, rv, { fuerza, bat, timeLeft: tl }), theme };
    }
    return makeSituation(rng);
  }

  function probeSet(seed, count) {
    const rng = rngFrom(seed);
    const out = [];
    for (let i = 0; i < count; i++) out.push(makeSituation(rng).f);
    return out;
  }
  const PROBES = probeSet(20261130, 160);

  function personality(model, tool) {
    const res = { embestidor: 0, rodeador: 0, torero: 0, muralla: 0 };
    if (!model.n) return null;
    for (const f of PROBES) {
      const p = model.predict(f);
      res[actionStyle(p.action, tool)]++;
    }
    for (const k in res) res[k] = res[k] / PROBES.length;
    return res;
  }
  function doubtStats(model) {
    if (!model.n) return { avg: 0, doubts: PROBES.length, total: PROBES.length };
    let s = 0, d = 0;
    for (const f of PROBES) {
      const c = model.predict(f).conf;
      s += c;
      if (c < 0.5) d++;
    }
    return { avg: s / PROBES.length, doubts: d, total: PROBES.length };
  }
  function tendencies(model, tool) {
    // "Scouting" facts: what does this brain do in a few typical moments?
    const groups = [
      { id: 'ataca', test: (f) => f[FI.ataca] > 0.55 && f[FI.dist] < 0.3, text: 'cuando lo atacan' },
      { id: 'lejos', test: (f) => f[FI.dist] > 0.45, text: 'con el rival lejos' },
      { id: 'borde', test: (f) => f[FI.borde] < 0.15, text: 'al borde del ring' },
      { id: 'pegado', test: (f) => f[FI.dist] < 0.04, text: 'pegado al rival' },
    ];
    const rng = rngFrom(77);
    const pool = [];
    for (let i = 0; i < 900; i++) pool.push(makeSituation(rng).f);
    return groups.map((g) => {
      const sel = pool.filter(g.test);
      const c = {};
      sel.forEach((f) => {
        const a = model.predict(f).action;
        c[a] = (c[a] || 0) + 1;
      });
      let best = null;
      for (const a in c) if (!best || c[a] > c[best]) best = a;
      return { text: g.text, action: best, share: sel.length ? c[best] / sel.length : 0, label: actionLabel(best, tool) };
    });
  }

  /* ---------- Rules view (decision tree that imitates the k-NN) ---------- */
  function rulesTree(model) {
    const rows = PROBES.map((f) => ({ f, a: model.predict(f).action })).filter((r) => r.a);
    if (!rows.length) return null;
    const TH = [0.04, 0.12, 0.2, 0.3, 0.5, 0.7];
    const gini = (rs) => {
      const c = {};
      rs.forEach((r) => (c[r.a] = (c[r.a] || 0) + 1));
      let g = 1;
      for (const a in c) g -= (c[a] / rs.length) ** 2;
      return g;
    };
    const major = (rs) => {
      const c = {};
      rs.forEach((r) => (c[r.a] = (c[r.a] || 0) + 1));
      let b = null;
      for (const a in c) if (!b || c[a] > c[b]) b = a;
      return { a: b, ok: c[b], n: rs.length };
    };
    function build(rs, depth) {
      const m = major(rs);
      if (depth >= 3 || m.ok / m.n > 0.92 || rs.length < 10) return { leaf: m.a, ok: m.ok, n: m.n };
      let best = null;
      const base = gini(rs) * rs.length;
      for (const i of model.vis) {
        for (const th of TH) {
          const L = rs.filter((r) => r.f[i] < th), R = rs.filter((r) => r.f[i] >= th);
          if (L.length < 5 || R.length < 5) continue;
          const g = gini(L) * L.length + gini(R) * R.length;
          if (!best || g < best.g) best = { i, th, L, R, g };
        }
      }
      if (!best || best.g > base - 1) return { leaf: m.a, ok: m.ok, n: m.n };
      const l = build(best.L, depth + 1), r = build(best.R, depth + 1);
      if (l.leaf && r.leaf && l.leaf === r.leaf) return { leaf: l.leaf, ok: l.ok + r.ok, n: l.n + r.n };
      return { i: best.i, th: best.th, l, r };
    }
    const tree = build(rows, 0);
    const run = (t, f) => (t.leaf ? t.leaf : f[t.i] < t.th ? run(t.l, f) : run(t.r, f));
    let agree = 0;
    rows.forEach((r) => run(tree, r.f) === r.a && agree++);
    return { tree, fidelity: agree / rows.length };
  }

  /* ---------- Simulation ---------- */
  const LAYOUTS = [
    { name: 'Frente a frente', a: { x: -24, y: 0, h: 0 } },
    { name: 'De costado', a: { x: -18, y: -12, h: Math.PI / 2 } },
    { name: 'De espaldas', a: { x: -16, y: 0, h: Math.PI } },
  ];
  /* Battery rationing. Everything is per second (or per use) for the small battery, in fractions of a full charge;
     the big battery has 1.67x the capacity, so every cost is scaled by 0.6. Every round starts with a full battery
     (except the third one, see ROUND3_BAT), so it is tuned for a 15 s round: pushing against the rival in contact is a
     motor stall, and nonstop it empties a small battery in ~8.5 s and a big one in ~14.2 s
     (0.016 driving + 0.09 stalling + 0.011 idle = 0.117/s). */
  const BATTERY = {
    cap: { chica: 1, grande: 0.6 },
    idle: 0.011, drive: 0.016, push: 0.09,
    tool: { pala: 0.224, brazo: 0.252, paragolpes: 0.392 }, // one use of the tool; the charge (embestida) costs the most
    dodge: 0.025, // one sidestep (Chispa dodges every second: it has to stay cheap)
    low: 0.2, // below this the robot is clearly slow and weak
  };
  const ROUND3_BAT = 0.5; // the third round of a duel starts with half a charge: "¡media pila!"
  /* Charge both robots start round number `round` (0, 1, 2) with. */
  function roundStartBat(round) {
    return round === 2 ? ROUND3_BAT : 1;
  }
  /* How much of its power a robot has left: ~1 when full, 0.85 at 20 %, 0.45 at 10 %, 0.05 when empty. */
  function batPower(bat) {
    return bat >= BATTERY.low ? 0.85 + (0.15 * (bat - BATTERY.low)) / (1 - BATTERY.low) : 0.05 + 0.8 * (Math.max(0, bat) / BATTERY.low);
  }
  const PUSHK = 34;
  /* How many small bolts (0-3) an action costs, from the real drain model above: what it takes out of a SMALL battery
     in about 3 seconds of doing it (<4 %: 0, <14 %: 1, <30 %: 2, more: 3). Waiting ~0, walking 1, a sidestep 1,
     pushing in contact 3 (0.117/s), the pala 2, the pinza 2, the embestida 3. */
  function actionCost(action, tool) {
    const B = BATTERY, three = {
      esperar: 3 * B.idle, centro: 3 * (B.idle + B.drive * 0.9), rodear: 3 * (B.idle + B.drive * 0.95),
      esquivar: 2 * B.dodge + 3 * B.idle, empujar: 3 * (B.idle + B.drive + B.push),
    };
    const v = action === 'herramienta' ? B.tool[tool || 'pala'] + 3 * B.idle : three[action] || 0;
    return v < 0.04 ? 0 : v < 0.14 ? 1 : v < 0.3 ? 2 : 3;
  }
  const COST_WORD = ['no gasta pila', 'gasta poca pila', 'gasta bastante pila', 'gasta mucha pila'];

  function makeBot(entry, pos, bat) {
    const spec = entry.spec;
    return {
      entry, spec, model: entry.model, T: TRACTION[spec.traccion], mass: specStats(spec).mass,
      x: pos.x, y: pos.y, h: pos.h, vx: 0, vy: 0, tgt: pos.h, throttle: 0,
      action: 'esperar', conf: 0, decideT: 0, dodgeT: 0, dodgeDir: 0, lastDodge: -9, orbitDir: 1,
      burstT: 0, liftT: 0, grabT: 0, toolCD: 0, fuerza: 0.5, bat, out: false, fallT: 0, feats: null, nb: [],
      lastPushedBy: -99, edgeWarn: -9, lowSaid: bat < BATTERY.low, emptySaid: bat < 0.02,
    };
  }

  function Match(entryA, entryB, opts) {
    this.entries = [entryA, entryB];
    this.opts = opts || {};
    this.round = 0;
    this.wins = [0, 0];
    this.rounds = [];
    this.bat = [1, 1]; // charge each robot starts the current round with
    this.over = false;
    this.startRound();
  }
  Match.prototype.startRound = function () {
    this.bat = [roundStartBat(this.round), roundStartBat(this.round)];
    const L = LAYOUTS[this.round % LAYOUTS.length];
    const sc = (e) => e.spawn || 1; // some rivals (Chispa) wait further out, with the edge behind them
    const pa = { x: L.a.x * sc(this.entries[0]), y: L.a.y * sc(this.entries[0]), h: L.a.h };
    const pb = { x: -L.a.x * sc(this.entries[1]), y: -L.a.y * sc(this.entries[1]), h: L.a.h + Math.PI };
    this.bots = [makeBot(this.entries[0], pa, this.bat[0]), makeBot(this.entries[1], pb, this.bat[1])];
    this.bots[1].decideT = DECIDE_EVERY / 2;
    this.layout = L;
    this.t = 0;
    const st = this.opts.start;
    if (st && this.round === 0) {
      // custom start (used by previewAction): exact positions, velocities, batteries and clock
      st.bots.forEach((s, i) => {
        const b = this.bots[i];
        b.x = s.x; b.y = s.y; b.h = s.h; b.tgt = s.h;
        b.vx = s.vx || 0; b.vy = s.vy || 0;
        if (s.bat !== undefined) b.bat = s.bat;
      });
      this.t = st.t || 0;
    }
    this.frames = [];
    this.decisions = [];
    this.events = [];
    this.roundOver = false;
    this.endT = 0;
    this.wasContact = false;
    this.contactT = 0;
    this.stepN = 0;
    this.result = null;
  };
  Match.prototype.emit = function (type, who, data) {
    const ev = Object.assign({ t: this.t, type, who }, data || {});
    this.events.push(ev);
    return ev;
  };
  /* Takes `amount` (small-battery units) from robot i's charge and announces the low / empty moments once. */
  Match.prototype.spend = function (i, amount) {
    const b = this.bots[i];
    b.bat = Math.max(0, b.bat - amount * BATTERY.cap[b.spec.bateria]);
    if (!b.lowSaid && b.bat < BATTERY.low) {
      b.lowSaid = true;
      this.emit('lowbat', i);
    }
    if (!b.emptySaid && b.bat < 0.02) {
      b.emptySaid = true;
      this.emit('nobat', i);
    }
  };
  /* Current ring radius (previews and lab situations use the full ring). */
  Match.prototype.R = function () {
    return this.opts.fullRing ? RING_R : ringRadius(this.t);
  };
  Match.prototype.decide = function (i) {
    const b = this.bots[i], o = this.bots[1 - i];
    const f = sense(b, o, { fuerza: b.fuerza, bat: b.bat, timeLeft: ROUND_TIME - this.t, ringR: this.R() });
    const p = b.model.predict(f);
    const action = p.action || 'esperar';
    const prev = b.action;
    b.action = action;
    b.conf = p.conf;
    b.feats = f;
    b.nb = p.neighbors.map((n) => ({ id: n.e.id, d: n.d, a: n.e.a }));
    if (action === 'esquivar') {
      const dx = o.x - b.x, dy = o.y - b.y;
      const toR = Math.atan2(dy, dx);
      const approaching = f[FI.ataca] > 0.25 || f[FI.dist] < 0.08;
      if ((prev !== 'esquivar' || approaching) && this.t - b.lastDodge > 0.9) {
        const c1 = toR + Math.PI / 2, c2 = toR - Math.PI / 2;
        const score = (a) => -(Math.cos(a) * b.x + Math.sin(a) * b.y);
        b.dodgeDir = score(c1) > score(c2) ? c1 : c2;
        b.dodgeT = 0.32;
        b.vx = Math.cos(b.dodgeDir) * 55;
        b.vy = Math.sin(b.dodgeDir) * 55;
        b.lastDodge = this.t;
        b.dodgedAt = this.t;
        this.spend(i, BATTERY.dodge);
      }
    }
    if (action === 'rodear' && prev !== 'rodear') {
      const rel = angDiff(Math.atan2(b.y - o.y, b.x - o.x), o.h);
      b.orbitDir = rel >= 0 ? 1 : -1;
    }
    this.decisions.push({ t: this.t, who: i, action, conf: p.conf, f, nb: b.nb, g: { me: { x: b.x, y: b.y, h: b.h }, rv: { x: o.x, y: o.y, h: o.h, vx: o.vx, vy: o.vy } } });
  };
  Match.prototype.control = function (b, o) {
    const dx = o.x - b.x, dy = o.y - b.y;
    const cd = Math.hypot(dx, dy);
    const gap = cd - 2 * BOT_R;
    const toR = Math.atan2(dy, dx);
    let tgt = toR, thr = 0;
    switch (b.action) {
      case 'empujar':
        thr = 1;
        break;
      case 'rodear': {
        const rel = angDiff(Math.atan2(b.y - o.y, b.x - o.x), o.h);
        if (gap < 22 && Math.abs(rel) > 1.0) {
          thr = 1;
        } else {
          const ang = o.h + b.orbitDir * 1.9;
          let px = o.x + Math.cos(ang) * 30, py = o.y + Math.sin(ang) * 30;
          const pr = Math.hypot(px, py), lim = this.R() - 13;
          if (pr > lim) {
            px *= lim / pr;
            py *= lim / pr;
          }
          if (Math.hypot(px - b.x, py - b.y) < 7) tgt = toR;
          else tgt = Math.atan2(py - b.y, px - b.x);
          thr = 0.95;
        }
        break;
      }
      case 'esquivar':
        if (b.dodgeT > 0) {
          tgt = b.h; // a sidestep: the body slides, it does not turn
          thr = 0;
        } else thr = 0;
        break;
      case 'centro': {
        const r = Math.hypot(b.x, b.y);
        if (r > 6) {
          tgt = Math.atan2(-b.y, -b.x);
          thr = 0.9;
        } else thr = 0;
        break;
      }
      case 'esperar':
        thr = 0;
        break;
      case 'herramienta': {
        const tool = b.spec.herramienta;
        thr = tool === 'brazo' ? 0.75 : tool === 'pala' ? 0.85 : 1;
        const front = Math.abs(angDiff(toR, b.h)) < 0.45;
        if (tool === 'paragolpes' && gap < 26 && front && b.toolCD <= 0) {
          b.burstT = 0.6;
          b.toolCD = 2.4;
          this.emit('burst', this.bots.indexOf(b));
          this.spend(this.bots.indexOf(b), BATTERY.tool.paragolpes);
        }
        break;
      }
    }
    if (b.burstT > 0) {
      // a charge is committed: no steering, no brakes
      tgt = b.h;
      thr = 1;
    }
    const err = angDiff(tgt, b.h);
    if (Math.abs(err) > 1.2) thr *= b.action === 'esquivar' ? 0.6 : 0.25;
    b.tgt = tgt;
    b.throttle = thr;
  };
  Match.prototype.step = function (dt) {
    if (this.roundOver || this.over) return;
    const bots = this.bots;
    this.t += dt;
    this.stepN++;
    const anyOut = bots[0].out || bots[1].out;
    if (anyOut) {
      for (const b of bots) {
        if (b.out) {
          b.fallT += dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.vx *= 0.96;
          b.vy *= 0.96;
        }
      }
      this.endT += dt;
      if (this.stepN % 2 === 0) this.record();
      if (this.endT > 1.1) this.finishRound();
      return;
    }
    for (const b of bots) {
      b.dodgeT = Math.max(0, b.dodgeT - dt);
      b.burstT = Math.max(0, b.burstT - dt);
      b.liftT = Math.max(0, b.liftT - dt);
      b.grabT = Math.max(0, b.grabT - dt);
      b.toolCD = Math.max(0, b.toolCD - dt);
    }
    for (let i = 0; i < 2; i++) {
      const b = bots[i];
      b.decideT -= dt;
      if (b.decideT <= 0 && b.dodgeT <= 0) {
        this.decide(i);
        b.decideT = DECIDE_EVERY;
      }
    }
    this.control(bots[0], bots[1]);
    this.control(bots[1], bots[0]);
    for (const b of bots) {
      const T = b.T;
      const batF = batPower(b.bat);
      let turn = T.turn;
      if (b.liftT > 0 || b.grabT > 0) turn *= 0.3;
      if (b.action === 'esperar') turn *= 0.6;
      // at full speed wheels cannot turn sharply: charges overshoot
      const spdNow = Math.hypot(b.vx, b.vy);
      turn *= 1 - 0.65 * clamp(spdNow / 40, 0, 1);
      const err = angDiff(b.tgt, b.h);
      b.h += clamp(err, -turn * dt, turn * dt);
      let sp = T.speed * batF * b.throttle;
      if (b.burstT > 0) sp *= 1.5;
      if (b.liftT > 0 || b.grabT > 0) sp *= 0.3;
      const mdir = b.dodgeT > 0 ? b.dodgeDir : b.h;
      if (b.dodgeT > 0) sp = 55 * (0.3 + 0.7 * batF);
      const dvx = Math.cos(mdir) * sp - b.vx, dvy = Math.sin(mdir) * sp - b.vy;
      const dv = Math.hypot(dvx, dvy);
      const maxDv = T.accel * (b.dodgeT > 0 || b.action === 'esquivar' ? 3 : 1) * dt;
      const k = dv > maxDv ? maxDv / dv : 1;
      b.vx += dvx * k;
      b.vy += dvy * k;
    }
    for (let i = 0; i < 2; i++) this.spend(i, dt * (BATTERY.idle + BATTERY.drive * bots[i].throttle));
    // contact and pushing
    const A = bots[0], B = bots[1];
    const dx = B.x - A.x, dy = B.y - A.y;
    const d = Math.hypot(dx, dy) || 0.001;
    const nx = dx / d, ny = dy / d;
    const contact = d < 2 * BOT_R + 0.6;
    A.fuerza = 0.5;
    B.fuerza = 0.5;
    if (contact) {
      const pf = (b, sx, sy) => {
        const dot = Math.cos(b.h) * sx + Math.sin(b.h) * sy;
        if (dot <= 0 || b.throttle <= 0) return 0;
        let f = b.T.thrust * (0.5 + b.mass) * b.throttle * batPower(b.bat) * dot;
        if (b.burstT > 0) f *= 2.4;
        if (b.liftT > 0) f *= 0.3;
        if (b.grabT > 0) f *= 0.2;
        return f;
      };
      const res = (b, sx, sy) => {
        let r = b.T.grip * (0.5 + b.mass) * 0.6;
        const side = Math.abs(Math.cos(b.h) * sy - Math.sin(b.h) * sx);
        r *= 1 - 0.55 * side;
        if (b.action === 'esperar') r *= 1.5;
        if (b.liftT > 0) r *= 0.2;
        if (b.grabT > 0) r *= 0.45;
        if (b.dodgeT > 0) r *= 3; // slipping away sideways
        return r * (0.5 + 0.5 * batPower(b.bat)); // a dead robot offers little resistance
      };
      const Fa = pf(A, nx, ny), Fb = pf(B, -nx, -ny);
      // motors stalling against the rival: the most expensive thing a battery can do
      if (Fa > 0) this.spend(0, dt * BATTERY.push);
      if (Fb > 0) this.spend(1, dt * BATTERY.push);
      const net = Fa - Fb;
      let u = 0, pusher = -1;
      if (Fa > 0 && Fb > 0) {
        // head to head: the stronger motor wins, slowly
        u = (net * PUSHK * 1.4) / (A.mass + B.mass);
        if (Math.abs(net) > 0.03) pusher = net > 0 ? 0 : 1;
      } else if (net > 0) {
        const r = res(B, nx, ny);
        if (net > r) {
          u = ((net - r) * PUSHK) / (A.mass + B.mass);
          pusher = 0;
        }
      } else if (net < 0) {
        const r = res(A, -nx, -ny);
        if (-net > r) {
          u = -((-net - r) * PUSHK) / (A.mass + B.mass);
          pusher = 1;
        }
      }
      const van = A.vx * nx + A.vy * ny, vbn = B.vx * nx + B.vy * ny;
      const closing = van - vbn;
      if (!this.wasContact) {
        this.contactT = this.t;
        if (closing > 12) {
          const um = (A.mass * van + B.mass * vbn) / (A.mass + B.mass);
          const kick = Math.min(30, closing * 0.5);
          const fa = A.burstT > 0 ? 1.6 : 1, fb = B.burstT > 0 ? 1.6 : 1;
          const ua = um - (kick * B.mass * fb) / (A.mass + B.mass) * 0.6;
          const ub = um + (kick * A.mass * fa) / (A.mass + B.mass) * 0.6;
          A.vx += nx * (ua - van);
          A.vy += ny * (ua - van);
          B.vx += nx * (ub - vbn);
          B.vy += ny * (ub - vbn);
          const sideA = Math.abs(Math.cos(B.h) * ny - Math.sin(B.h) * nx) > 0.7 && van > vbn;
          this.emit('impact', closing > 0 ? 0 : 1, { power: closing, x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, side: sideA });
        } else {
          this.emit('touch', -1, { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 });
        }
      } else {
        A.vx += nx * (u - van);
        A.vy += ny * (u - van);
        B.vx += nx * (u - vbn);
        B.vy += ny * (u - vbn);
      }
      if (pusher === 0) {
        A.fuerza = 0.82;
        B.fuerza = 0.08;
        B.lastPushedBy = this.t;
      } else if (pusher === 1) {
        B.fuerza = 0.82;
        A.fuerza = 0.08;
        A.lastPushedBy = this.t;
      } else {
        A.fuerza = Fa > 0 ? 0.97 : 0.35;
        B.fuerza = Fb > 0 ? 0.97 : 0.35;
        if (Fa > 0 && Fb > 0 && this.stepN % 20 === 0) this.emit('grind', -1, { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 });
      }
      // tools on contact
      for (let i = 0; i < 2; i++) {
        const b = bots[i], o = bots[1 - i];
        if (b.action !== 'herramienta' || b.toolCD > 0) continue;
        const sx = i === 0 ? nx : -nx, sy = i === 0 ? ny : -ny;
        const front = Math.cos(b.h) * sx + Math.sin(b.h) * sy > 0.7;
        if (!front) continue;
        if (b.spec.herramienta === 'pala') {
          o.liftT = 0.9;
          b.toolCD = 2.2;
          this.emit('lift', i);
          this.spend(i, BATTERY.tool.pala);
        } else if (b.spec.herramienta === 'brazo') {
          o.grabT = 1.3;
          b.toolCD = 2.6;
          this.emit('grab', i);
          this.spend(i, BATTERY.tool.brazo);
        }
      }
      // separate
      const overlap = 2 * BOT_R - d;
      if (overlap > 0) {
        const ma = A.mass, mb = B.mass;
        A.x -= (nx * overlap * mb) / (ma + mb);
        A.y -= (ny * overlap * mb) / (ma + mb);
        B.x += (nx * overlap * ma) / (ma + mb);
        B.y += (ny * overlap * ma) / (ma + mb);
      }
    }
    this.wasContact = contact;
    for (let i = 0; i < 2; i++) {
      const b = bots[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const r = Math.hypot(b.x, b.y);
      const outV = (b.vx * b.x + b.vy * b.y) / (r || 1);
      const RR = this.R();
      if (r > RR - 7 && outV > 6 && this.t - b.edgeWarn > 2.5) {
        b.edgeWarn = this.t;
        this.emit('edge', i);
      }
      if (r > RR) {
        b.out = true;
        const o = bots[1 - i];
        const pushed = this.t - b.lastPushedBy < 0.8 || (this.contactT && this.t - this.contactT < 0.8 && contact);
        const ole = !pushed && o.dodgedAt !== undefined && this.t - o.dodgedAt < 1.6;
        this.emit('fall', i, { cause: pushed ? 'empujado' : ole ? 'ole' : 'solo' });
      }
    }
    if (bots[0].out || bots[1].out) {
      this.record();
      return;
    }
    if (this.stepN % 2 === 0) this.record();
    if (this.t >= ROUND_TIME) {
      const ra = Math.hypot(A.x, A.y), rb = Math.hypot(B.x, B.y);
      const w = Math.abs(ra - rb) < 3 ? -1 : ra < rb ? 0 : 1;
      this.emit('timeout', w);
      this.finishRound(w, 'tiempo');
    }
  };
  Match.prototype.record = function () {
    const [A, B] = this.bots;
    const fl = (b) => (b.liftT > 0 ? 1 : 0) | (b.grabT > 0 ? 2 : 0) | (b.burstT > 0 ? 4 : 0) | (b.out ? 8 : 0) | (b.dodgeT > 0 ? 16 : 0);
    this.frames.push([this.t, A.x, A.y, A.h, B.x, B.y, B.h, fl(A), fl(B), A.fallT, B.fallT, A.action, B.action, A.conf, B.conf]);
  };
  Match.prototype.finishRound = function (w, cause) {
    if (this.roundOver) return;
    const [A, B] = this.bots;
    if (w === undefined) {
      w = A.out && B.out ? -1 : A.out ? 1 : 0;
      const fallEv = this.events.find((e) => e.type === 'fall');
      cause = fallEv ? fallEv.cause : 'afuera';
    }
    this.roundOver = true;
    this.result = { winner: w, cause, t: this.t };
    if (w >= 0) this.wins[w]++;
    this.rounds.push({ layout: this.layout.name, winner: w, cause, t: this.t, frames: this.frames, decisions: this.decisions, events: this.events });
    const played = this.rounds.length;
    if (this.wins[0] >= 2 || this.wins[1] >= 2 || played >= 3) {
      this.over = true;
      this.winner = this.wins[0] > this.wins[1] ? 0 : this.wins[1] > this.wins[0] ? 1 : -1;
    }
  };
  Match.prototype.nextRound = function () {
    if (this.over) return false;
    this.round++;
    this.startRound();
    return true;
  };

  /* Preview of one action: YOUR robot keeps `action` for about 1.6 s starting from the exact geometry of a training
     situation, simulated with the real Match physics. The rival keeps its motion (pushes if it was coming, else waits).
     situation: { me:{x,y,h}, rv:{x,y,h,vx,vy}, f }. Returns frames at 30 Hz:
     [{ t, me:{x,y,h,out}, rv:{x,y,h,out}, bat, events:[{type,who,t}] }]. Deterministic. */
  const PREVIEW_RIVAL = { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'chica', sensores: [] };
  function forcedEntry(action, spec, name) {
    return { spec, name, look: spec, model: { predict: () => ({ action, conf: 1, neighbors: [], votes: {} }) } };
  }
  function previewAction(situation, action, robot, opts) {
    opts = opts || {};
    const dur = opts.duration || 1.6;
    const f = situation.f || sense(situation.me, situation.rv, { fuerza: 0.5, bat: 1, timeLeft: ROUND_TIME });
    const bat = f[FI.bat], timeLeft = f[FI.tiempo] * ROUND_TIME;
    const rvAction = f[FI.ataca] > 0.3 ? 'empujar' : 'esperar';
    const t0 = clamp(ROUND_TIME - timeLeft, 0, ROUND_TIME - dur - 0.2);
    const me = situation.me, rv = situation.rv;
    const m = new Match(forcedEntry(action, robot, 'preview'), forcedEntry(rvAction, PREVIEW_RIVAL, 'rival'), {
      fullRing: true,
      start: {
        t: t0,
        bots: [
          { x: me.x, y: me.y, h: me.h, bat },
          { x: rv.x, y: rv.y, h: rv.h, vx: rv.vx || 0, vy: rv.vy || 0, bat: 0.85 },
        ],
      },
    });
    const frames = [];
    let seen = 0;
    const snap = (n) => {
      const [A, B] = m.bots;
      const fl = (b) => (b.liftT > 0 ? 1 : 0) | (b.grabT > 0 ? 2 : 0) | (b.burstT > 0 ? 4 : 0) | (b.out ? 8 : 0) | (b.dodgeT > 0 ? 16 : 0);
      const evs = m.events.slice(seen).map((e) => ({ type: e.type, who: e.who, t: r2(e.t - t0) }));
      seen = m.events.length;
      frames.push({
        t: r3(n / 60),
        me: { x: r2(A.x), y: r2(A.y), h: r3(A.h), out: A.out, fl: fl(A) },
        rv: { x: r2(B.x), y: r2(B.y), h: r3(B.h), out: B.out, fl: fl(B) },
        bat: r3(A.bat),
        events: evs,
      });
    };
    snap(0);
    for (let n = 1; n <= Math.round(dur * 60) && !m.roundOver; n++) {
      m.step(1 / 60);
      if (n % 2 === 0) snap(n);
    }
    return frames;
  }

  function runDuel(entryA, entryB) {
    const m = new Match(entryA, entryB);
    let guard = 0;
    while (!m.over && guard++ < 20000) {
      m.step(1 / 60);
      if (m.roundOver && !m.over) m.nextRound();
    }
    return m;
  }

  /* ---------- Machine rivals ---------- */
  let exId = 1000;
  function ex(o, a) {
    const f = [
      o.dist ?? 0.4, o.ang ?? 0.08, o.ataca ?? 0.15, o.borde ?? 0.6,
      o.lado ?? 0, o.fuerza ?? 0.5, o.bat ?? 0.7, o.tiempo ?? 0.5,
    ];
    return { id: exId++, f, a };
  }
  const RIVALS = [
    {
      id: 'tornado', name: 'Tornado', style: 'embestidor',
      intro: 'Sale disparado apenas te ve. No frena nunca.',
      spec: { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'grande', sensores: ['ultra', 'linea'] },
      look: { body: '#E8392B', accent: '#FFC21A', face: 'decidido', calco: 'rayo', accesorio: 'cuernos' },
      examples: [
        ex({ dist: 0.8, ang: 0.05 }, 'empujar'), ex({ dist: 0.5, ang: 0.05 }, 'empujar'), ex({ dist: 0.2, ang: 0.04 }, 'herramienta'),
        ex({ dist: 0.02, ang: 0.05, fuerza: 0.97 }, 'empujar'), ex({ dist: 0.6, ang: 0.5 }, 'empujar'), ex({ dist: 0.3, ang: 0.85 }, 'empujar'),
        ex({ dist: 0.1, ang: 0.35 }, 'herramienta'), ex({ dist: 0.7, borde: 0.04 }, 'centro'), ex({ dist: 0.9, borde: 0.1, ang: 0.6 }, 'centro'),
        ex({ dist: 0.02, fuerza: 0.08 }, 'empujar'),
      ],
    },
    {
      id: 'rulo', name: 'Rulo', style: 'rodeador',
      intro: 'Te da la vuelta y te ataca de costado con su pinza.',
      spec: { traccion: 'ruedas', herramienta: 'brazo', bateria: 'grande', sensores: ['ultra', 'lateral', 'corriente'] },
      look: { body: '#2F6FED', accent: '#7FE3FF', face: 'picaro', calco: 'estrella', accesorio: 'antena' },
      examples: [
        ex({ dist: 0.8, ang: 0.05 }, 'rodear'), ex({ dist: 0.5, ang: 0.1 }, 'rodear'), ex({ dist: 0.25, ang: 0.3 }, 'rodear'),
        ex({ dist: 0.03, ang: 0.05, fuerza: 0.5 }, 'herramienta'), ex({ dist: 0.02, ang: 0.05, fuerza: 0.97 }, 'rodear'),
        ex({ dist: 0.05, ang: 0.5, lado: 0.9 }, 'empujar'), ex({ dist: 0.0, fuerza: 0.08, ang: 0.1 }, 'esquivar'),
        ex({ dist: 0.02, ang: 0.05, fuerza: 0.82 }, 'empujar'), ex({ dist: 0.1, ang: 0.6, lado: 0.7 }, 'empujar'),
      ],
    },
    {
      id: 'tita', name: 'Tita', style: 'muralla',
      intro: 'Una tortuga con orugas. Se planta en el medio y te espera con la pala.',
      spec: { traccion: 'orugas', herramienta: 'pala', bateria: 'chica', sensores: ['ultra', 'linea'] },
      look: { body: '#19A55A', accent: '#FFE066', face: 'dormilon', calco: 'flor', accesorio: 'casco' },
      examples: [
        ex({ dist: 0.8, borde: 0.4 }, 'centro'), ex({ dist: 0.5, borde: 0.9 }, 'esperar'), ex({ dist: 0.5, borde: 0.3 }, 'centro'),
        ex({ dist: 0.06, ang: 0.05 }, 'herramienta'), ex({ dist: 0.01, ang: 0.05, fuerza: 0.97 }, 'empujar'),
        ex({ dist: 0.01, fuerza: 0.08, ang: 0.4 }, 'esperar'), ex({ dist: 0.15, ang: 0.5, borde: 0.8 }, 'esperar'),
        ex({ dist: 0.3, borde: 0.1 }, 'centro'), ex({ dist: 0.2, ang: 0.05, borde: 0.85 }, 'esperar'),
        // out of patience: in the last seconds the tortoise finally walks forward
        ex({ dist: 0.7, tiempo: 0.12, borde: 0.8 }, 'empujar'), ex({ dist: 0.3, tiempo: 0.12, borde: 0.8 }, 'empujar'),
        ex({ dist: 0.03, tiempo: 0.12, fuerza: 0.5 }, 'empujar'),
      ],
    },
    {
      id: 'ole', name: 'Olé', style: 'torero',
      intro: 'Te espera cerca del borde y esquiva en el último segundo.',
      spec: { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'grande', sensores: ['ultra', 'linea', 'lateral'] },
      look: { body: '#FFC21A', accent: '#E8392B', face: 'feliz', calco: 'llama', accesorio: 'monio' },
      examples: [
        ex({ dist: 0.8, ataca: 0.1 }, 'esperar'), ex({ dist: 0.5, ataca: 0.8 }, 'esperar'), ex({ dist: 0.28, ataca: 0.8 }, 'esperar'), ex({ dist: 0.1, ataca: 0.8 }, 'esquivar'),
        ex({ dist: 0.22, ataca: 0.9, borde: 0.15 }, 'esquivar'), ex({ dist: 0.06, ataca: 0.05, ang: 0.08 }, 'herramienta'),
        ex({ dist: 0.03, lado: 0.9, ang: 0.5 }, 'esquivar'), ex({ dist: 0.01, fuerza: 0.08 }, 'esquivar'),
        ex({ dist: 0.6, ataca: 0.05, borde: 0.04 }, 'centro'), ex({ dist: 0.35, ataca: 0.05, ang: 0.1 }, 'esperar'),
        ex({ dist: 0.05, ataca: 0.5 }, 'esquivar'), ex({ dist: 0.12, ataca: 0.6, borde: 0.2 }, 'esquivar'),
        ex({ dist: 0.08, lado: 0.7, ang: 0.6 }, 'esquivar'), ex({ dist: 0.15, ataca: 0.4, ang: 0.5 }, 'esquivar'),
        // when the clock runs out the bullfighter stops waiting and charges
        ex({ dist: 0.7, ataca: 0.05, tiempo: 0.12, borde: 0.7 }, 'empujar'), ex({ dist: 0.3, ataca: 0.05, tiempo: 0.12, borde: 0.7 }, 'empujar'),
        ex({ dist: 0.04, ataca: 0.05, tiempo: 0.12 }, 'empujar'),
      ],
    },
  ];
  /* ---------- Liga 2: "Liga de campeones" ----------
     Four tougher machine rivals for whoever beat the first four: the same four styles, but they also read the clock
     (they stop waiting when time is short) and the sidestep/push they do near the edge is safer. Furia and the rest
     are as heavy as the 800 g limit lets them be. Every one of them can be beaten (the tests check it): they are
     hard, not unfair. */
  const RIVALS2 = [
    {
      id: 'furia', name: 'Furia', style: 'embestidor', league: 2,
      intro: 'La campeona de las embestidas. Carga con todo y siente cuando la atacan de costado.',
      spec: { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'grande', sensores: ['ultra', 'linea', 'lateral'] },
      look: { body: '#C2261B', accent: '#FFC21A', face: 'decidido', calco: 'llama', accesorio: 'corona' },
      examples: [
        ex({ dist: 0.8, ang: 0.05 }, 'empujar'), ex({ dist: 0.5, ang: 0.05 }, 'empujar'), ex({ dist: 0.2, ang: 0.04 }, 'herramienta'),
        ex({ dist: 0.02, ang: 0.05, fuerza: 0.97 }, 'empujar'), ex({ dist: 0.6, ang: 0.5 }, 'empujar'), ex({ dist: 0.3, ang: 0.85 }, 'empujar'),
        ex({ dist: 0.1, ang: 0.35 }, 'herramienta'), ex({ dist: 0.7, borde: 0.04 }, 'centro'), ex({ dist: 0.9, borde: 0.1, ang: 0.6 }, 'centro'),
        ex({ dist: 0.02, fuerza: 0.08 }, 'empujar'),
        // new: it also senses attacks from the side, and goes hunting with a third of the round left
        ex({ dist: 0.5, ataca: 0.05, tiempo: 0.3, borde: 0.7 }, 'empujar'), ex({ dist: 0.3, ataca: 0.4, tiempo: 0.3 }, 'empujar'),
      ],
    },
    {
      id: 'remolino', name: 'Remolino', style: 'rodeador', league: 2,
      intro: 'Da vueltas hasta marearte y te agarra por el costado. Tiene la pinza más rápida.',
      spec: { traccion: 'ruedas', herramienta: 'brazo', bateria: 'grande', sensores: ['ultra', 'lateral', 'corriente'] },
      look: { body: '#1F4FD1', accent: '#7FE3FF', face: 'picaro', calco: 'estrella', accesorio: 'corona' },
      examples: [
        ex({ dist: 0.8, ang: 0.05, bat: 0.9 }, 'rodear'), ex({ dist: 0.5, ang: 0.1, bat: 0.9 }, 'rodear'), ex({ dist: 0.25, ang: 0.3, bat: 0.8 }, 'rodear'),
        ex({ dist: 0.1, ang: 0.6, lado: 0.5, bat: 0.8 }, 'rodear'), ex({ dist: 0.04, ang: 0.5, lado: 0.8, bat: 0.8 }, 'herramienta'),
        ex({ dist: 0.03, ang: 0.05, fuerza: 0.5, bat: 0.8 }, 'herramienta'), ex({ dist: 0.02, ang: 0.05, fuerza: 0.97, bat: 0.8 }, 'rodear'),
        ex({ dist: 0.02, ang: 0.05, fuerza: 0.82, bat: 0.7 }, 'empujar'), ex({ dist: 0.02, ang: 0.4, fuerza: 0.6, bat: 0.7, lado: 0.8 }, 'empujar'),
        ex({ dist: 0.0, fuerza: 0.08, ang: 0.1, bat: 0.7 }, 'esquivar'), ex({ dist: 0.1, ataca: 0.9, ang: 0.05, bat: 0.7 }, 'esquivar'),
        ex({ dist: 0.1, ang: 0.6, lado: 0.7, ataca: 0.1, bat: 0.2 }, 'esperar'), ex({ dist: 0.5, bat: 0.12 }, 'esperar'),
        ex({ dist: 0.3, tiempo: 0.1, bat: 0.5 }, 'empujar'), ex({ dist: 0.05, tiempo: 0.08, bat: 0.5 }, 'empujar'),
      ],
    },
    {
      id: 'titan', name: 'Titán', style: 'muralla', league: 2,
      intro: 'Una fortaleza sobre orugas. Se planta en el centro, aguanta todo y empuja cuando puede.',
      spec: { traccion: 'orugas', herramienta: 'pala', bateria: 'chica', sensores: ['ultra', 'linea'] },
      look: { body: '#0F7B3F', accent: '#FFE066', face: 'visor', calco: 'numero', accesorio: 'casco' },
      examples: [
        ex({ dist: 0.8, borde: 0.4 }, 'centro'), ex({ dist: 0.5, borde: 0.9 }, 'esperar'), ex({ dist: 0.5, borde: 0.3 }, 'centro'),
        ex({ dist: 0.06, ang: 0.05 }, 'herramienta'), ex({ dist: 0.01, ang: 0.05, fuerza: 0.97 }, 'empujar'),
        ex({ dist: 0.01, fuerza: 0.08, ang: 0.4 }, 'esperar'), ex({ dist: 0.15, ang: 0.5, borde: 0.8 }, 'esperar'),
        ex({ dist: 0.3, borde: 0.1 }, 'centro'), ex({ dist: 0.2, ang: 0.05, borde: 0.85 }, 'esperar'),
        ex({ dist: 0.7, tiempo: 0.12, borde: 0.8 }, 'empujar'), ex({ dist: 0.3, tiempo: 0.12, borde: 0.8 }, 'empujar'),
        ex({ dist: 0.03, tiempo: 0.12, fuerza: 0.5 }, 'empujar'),
        // new: does not run out of battery waiting, and pushes back when it is the one ahead
        ex({ dist: 0.5, bat: 0.12, borde: 0.8 }, 'esperar'), ex({ dist: 0.3, ataca: 0.9, borde: 0.85 }, 'esperar'), ex({ dist: 0.02, ang: 0.05, fuerza: 0.82, borde: 0.9 }, 'empujar'),
      ],
    },
    {
      id: 'matador', name: 'Matador', style: 'torero', league: 2,
      intro: 'Te hace pasar de largo con un olé, y cuando se acaba el tiempo ya no espera más.',
      spec: { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'grande', sensores: ['ultra', 'linea', 'lateral'] },
      look: { body: '#E0A800', accent: '#2A2833', face: 'ciclope', calco: 'corazon', accesorio: 'corona' },
      examples: [
        ex({ dist: 0.8, ataca: 0.1 }, 'esperar'), ex({ dist: 0.5, ataca: 0.8 }, 'esperar'), ex({ dist: 0.28, ataca: 0.8 }, 'esperar'), ex({ dist: 0.1, ataca: 0.8 }, 'esquivar'),
        ex({ dist: 0.22, ataca: 0.9, borde: 0.15 }, 'esquivar'), ex({ dist: 0.06, ataca: 0.05, ang: 0.08 }, 'herramienta'),
        ex({ dist: 0.03, lado: 0.9, ang: 0.5 }, 'esquivar'), ex({ dist: 0.01, fuerza: 0.08 }, 'esquivar'),
        ex({ dist: 0.6, ataca: 0.05, borde: 0.04 }, 'centro'), ex({ dist: 0.35, ataca: 0.05, ang: 0.1 }, 'esperar'),
        ex({ dist: 0.05, ataca: 0.5 }, 'esquivar'), ex({ dist: 0.12, ataca: 0.6, borde: 0.2 }, 'esquivar'),
        ex({ dist: 0.08, lado: 0.7, ang: 0.6 }, 'esquivar'), ex({ dist: 0.15, ataca: 0.4, ang: 0.5 }, 'esquivar'),
        ex({ dist: 0.7, ataca: 0.05, tiempo: 0.12, borde: 0.7 }, 'empujar'), ex({ dist: 0.3, ataca: 0.05, tiempo: 0.12 }, 'empujar'),
        ex({ dist: 0.04, ataca: 0.05, tiempo: 0.12 }, 'empujar'),
        // new: starts hunting earlier, with a third of the round still left
        ex({ dist: 0.5, ataca: 0.05, tiempo: 0.3, borde: 0.7 }, 'empujar'), ex({ dist: 0.3, ataca: 0.4, tiempo: 0.3 }, 'empujar'),
      ],
    },
  ];
  /* Chispa, the first opponent: a little bullfighter. She waits near the edge, sidesteps at the last moment when
     somebody charges (a robot that only knows "Empujar" runs into thin air and loses), walks to the middle when she
     is about to fall, and only pushes when the rival is close, in front of her and NOT attacking. A robot that waits
     or knows "al borde: al centro" beats her. Her moves are a fixed little policy, not learned examples. */
  function chispaPolicy(f) {
    const dist = f[FI.dist], ang = f[FI.ang], ataca = f[FI.ataca], borde = f[FI.borde];
    if (borde < 0.06) return 'centro';
    if (ataca > 0.25 && dist < 0.1) return 'esquivar';
    if (dist < 0.07 && ataca < 0.25 && ang < 0.25) return 'empujar';
    return 'esperar';
  }
  const SPARRING = {
    id: 'chispa', name: 'Chispa', style: 'torero', intro: 'Tu primera rival. Espera, esquiva… ¡y no se deja empujar!',
    spec: { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'chica', sensores: ['ultra', 'linea'] },
    look: { body: '#FF8A3D', accent: '#FFFFFF', face: 'feliz', calco: 'numero', accesorio: 'antena' },
    spawn: 1.4, // waits further out, close to the edge
    examples: [],
    policy: chispaPolicy,
  };
  function rivalEntry(r) {
    const model = r.policy
      ? { n: 0, predict: (f) => ({ action: r.policy(f), conf: 0.9, neighbors: [], votes: {} }) }
      : trainModel(r.examples, r.spec.sensores);
    return { spec: r.spec, model, name: r.name, look: r.look, spawn: r.spawn };
  }

  /* ---------- Class mode: validation, brains and compact recordings ---------- */
  const FACES = ['feliz', 'decidido', 'dormilon', 'picaro', 'visor', 'ciclope'];
  const CALCOS = ['ninguno', 'rayo', 'estrella', 'llama', 'corazon', 'flor', 'numero'];
  const ACCESORIOS = ['ninguno', 'antena', 'cuernos', 'corona', 'monio', 'casco', 'bandera'];
  const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
  const NAME_MAX = 16;

  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function cleanName(name) {
    return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  }
  function validateName(name) {
    if (typeof name !== 'string') return { ok: false, error: 'El robot necesita un nombre.' };
    if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) return { ok: false, error: 'El nombre tiene caracteres raros.' };
    const n = name.trim();
    if (n.length < 1) return { ok: false, error: 'El robot necesita un nombre.' };
    if (n.length > NAME_MAX) return { ok: false, error: 'El nombre puede tener hasta ' + NAME_MAX + ' letras.' };
    return { ok: true };
  }
  function validateRobot(robot) {
    const bad = (error) => ({ ok: false, error });
    if (!isPlainObject(robot)) return bad('Falta el robot.');
    const nm = validateName(robot.name);
    if (!nm.ok) return nm;
    for (const g of ['traccion', 'herramienta', 'bateria']) {
      if (typeof robot[g] !== 'string' || !PARTS[g].some((p) => p.id === robot[g])) return bad('Pieza desconocida: ' + g + '.');
    }
    if (!Array.isArray(robot.sensores) || robot.sensores.length > SENSORS.length) return bad('Sensores inválidos.');
    const seen = new Set();
    for (const s of robot.sensores) {
      if (typeof s !== 'string' || !SENSORS.some((x) => x.id === s) || seen.has(s)) return bad('Sensor desconocido o repetido.');
      seen.add(s);
    }
    for (const c of ['body', 'accent']) {
      if (typeof robot[c] !== 'string' || !COLOR_RE.test(robot[c])) return bad('Color inválido.');
    }
    if (!FACES.includes(robot.face)) return bad('Cara inválida.');
    if (!CALCOS.includes(robot.calco)) return bad('Calco inválido.');
    if (!ACCESORIOS.includes(robot.accesorio)) return bad('Accesorio inválido.');
    const st = specStats(robot);
    if (!st.okW) return bad('El robot pesa demasiado.');
    if (!st.okP) return bad('El robot usa demasiados pines.');
    return { ok: true };
  }
  /* Copy of a valid robot with only the whitelisted fields and a tidy name. */
  function cleanRobot(robot) {
    return {
      name: cleanName(robot.name), traccion: robot.traccion, herramienta: robot.herramienta, bateria: robot.bateria,
      sensores: robot.sensores.slice(), body: robot.body, accent: robot.accent, face: robot.face, calco: robot.calco,
      accesorio: robot.accesorio,
    };
  }
  function validateExamples(examples) {
    const bad = (error) => ({ ok: false, error });
    if (!Array.isArray(examples)) return bad('Faltan los ejemplos.');
    if (examples.length > BUDGET) return bad('Máximo ' + BUDGET + ' ejemplos.');
    for (const e of examples) {
      if (!isPlainObject(e)) return bad('Ejemplo inválido.');
      if (!Number.isInteger(e.id)) return bad('Ejemplo sin número.');
      if (!Array.isArray(e.f) || e.f.length !== FEATURES.length || !e.f.every((v) => isNum(v) && v >= 0 && v <= 1)) return bad('Ejemplo con datos inválidos.');
      if (typeof e.a !== 'string' || !Object.prototype.hasOwnProperty.call(ACT, e.a)) return bad('Acción desconocida.');
      if (e.g !== undefined) {
        const g = e.g;
        if (!isPlainObject(g) || !isPlainObject(g.me) || !isPlainObject(g.rv)) return bad('Ejemplo con geometría inválida.');
        if (!['x', 'y', 'h'].every((k) => isNum(g.me[k])) || !['x', 'y', 'h', 'vx', 'vy'].every((k) => isNum(g.rv[k]))) return bad('Ejemplo con geometría inválida.');
      }
    }
    return { ok: true };
  }
  /* Keeps only the known fields of examples, so storage and recordings stay small. */
  function cleanExamples(examples) {
    return examples.map((e) => {
      const o = { id: e.id, f: e.f.slice(), a: e.a };
      if (e.g !== undefined) {
        o.g = {
          me: { x: e.g.me.x, y: e.g.me.y, h: e.g.me.h },
          rv: { x: e.g.rv.x, y: e.g.rv.y, h: e.g.rv.h, vx: e.g.rv.vx, vy: e.g.rv.vy },
        };
      }
      return o;
    });
  }
  function brainEntry(robot, examples) {
    return { spec: robot, model: trainModel(examples, robot.sensores), name: robot.name, look: robot };
  }

  const FRAME_DT = 1 / 15;
  const r1 = (v) => Math.round(v * 10) / 10 + 0;
  const r2 = (v) => Math.round(v * 100) / 100 + 0;
  const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
  function compactEvent(ev) {
    const o = {};
    for (const k in ev) {
      const v = ev[k];
      o[k] = typeof v === 'number' ? (k === 't' ? r2(v) : r1(v)) : v;
    }
    return o;
  }
  function compactRound(r) {
    // 15 Hz: the sim records at 30 Hz, so keep every other frame plus the last one
    const frames = [];
    let last = -Infinity;
    r.frames.forEach((f, i) => {
      const isLast = i === r.frames.length - 1;
      if (f[0] - last >= FRAME_DT - 1e-6 || isLast) {
        frames.push([r2(f[0]), r1(f[1]), r1(f[2]), r2(f[3]), r1(f[4]), r1(f[5]), r2(f[6]), f[7], f[8], r2(f[9]), r2(f[10])]);
        last = f[0];
      }
    });
    const decisions = r.decisions.map((d) => ({
      t: r2(d.t), who: d.who, action: d.action, conf: r2(d.conf), f: d.f.map(r3),
      nb: d.nb.map((n) => ({ id: n.id, d: r3(n.d), a: n.a })),
      g: { me: { x: r1(d.g.me.x), y: r1(d.g.me.y), h: r2(d.g.me.h) }, rv: { x: r1(d.g.rv.x), y: r1(d.g.rv.y), h: r2(d.g.rv.h), vx: r1(d.g.rv.vx), vy: r1(d.g.rv.vy) } },
    }));
    return { layout: r.layout, winner: r.winner, cause: r.cause, t: r2(r.t), frames, decisions, events: r.events.map(compactEvent) };
  }
  function recordDuel(entryA, entryB) {
    const m = runDuel(entryA, entryB);
    return {
      v: 1,
      names: [entryA.name, entryB.name],
      looks: [entryA.look, entryB.look],
      wins: m.wins.slice(),
      winner: m.winner === undefined ? -1 : m.winner,
      rounds: m.rounds.map(compactRound),
    };
  }
  /* Seconds a client needs to replay a recording, including the intro/outro banners of each round. */
  function recordingDuration(rec) {
    return rec.rounds.reduce((s, r) => s + r.t + 3.2, 0);
  }

  const API = {
    FACES, CALCOS, ACCESORIOS, NAME_MAX, validateName, validateRobot, cleanRobot, validateExamples, cleanExamples, brainEntry,
    recordDuel, recordingDuration, cleanName,
    TAU, clamp, angDiff, rngFrom, BATTERY, ROUND3_BAT, roundStartBat, batPower, actionCost, COST_WORD, RING_R, RING_MIN_R, SUDDEN_T, ringRadius, BOT_R, ROUND_TIME, BUDGET, LIMITS, PARTS, SENSORS, TRACTION,
    FEATURES, FI, ACTIONS, ACT, TOOL_ACTION, STYLES, LAYOUTS, RIVALS, RIVALS2, SPARRING, PROBES,
    actionLabel, actionDesc, actionCode, actionStyle, findPart, specStats, visibleMask, trainModel, similarity,
    sense, previewAction, makeSituation, makeLabSituation, LAB_THEMES, personality, doubtStats, tendencies, rulesTree, Match, runDuel, rivalEntry, ex,
  };
  root.Core = API;
  if (typeof module !== 'undefined') module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
