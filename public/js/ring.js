/* ring.js — the Ring tab: league of figuritas, recording-based theater, result stamp and replay. */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons, Snd = App.Snd;
  const { $, $$, esc, pct } = App;
  const R = { mode: 'liga', theater: null, rep: null, raf: 0 };

  /* ---------- commentator ---------- */
  const COMMENTS = {
    start: ['¡Arranca el combate! {A} contra {B}.', '¡Suena el silbato! Que gane el cerebro más pillo.', '¡A pelear! Acá nadie maneja: deciden solos.'],
    impact: ['¡Choque de frente! Saltan chispas.', '¡Pum! Qué golpe se dieron.', '¡Encontronazo en el medio del ring!'],
    side: ['¡{X} lo agarró de costado! Eso duele.', '¡Ataque por el costado de {X}!'],
    grind: ['¡Forcejeo! Los motores al máximo.', 'Están trabados… ¿quién tiene más fuerza?'],
    lift: ['¡{X} lo levantó con la pala! Sin agarre no hay chances.', '¡Palazo de {X}! Lo dejó con las ruedas en el aire.'],
    grab: ['¡{X} lo agarró con la pinza! No lo suelta.', '¡Pinzazo! {X} lo tiene atrapado.'],
    burst: ['¡Embestida de {X}!', '¡{X} sale disparado como un cohete!'],
    edge: ['¡{X} está al borde! Se tambalea…', '¡Cuidado, {X}! Mirá dónde pisás.'],
    fall_empujado: ['¡Afuera! {Y} sacó a {X} del ring.', '¡Y se fue! {X} vuela fuera del ring.'],
    fall_ole: ['¡OLÉ! {Y} esquivó y {X} pasó de largo.', '¡Olé, olé! {X} se tiró de cabeza y {Y} ni lo tocó.'],
    fall_solo_nosensor: ['¡{X} se cayó solo! Sin sensor de borde no ve el precipicio.'],
    fall_solo: ['¡{X} se cayó solito! Nadie le enseñó qué hacer en el borde.', '¡Ups! {X} se fue del ring sin que lo toquen.'],
    timeout: ['¡Tiempo! Gana el que quedó más cerca del centro.'],
    lowbat: ['¡A {X} se le está acabando la pila!', '¡Cuidado! {X} casi no tiene pila.', '¡{X} se está quedando sin pila!'],
    nobat: ['¡{X} se quedó sin pila!', '¡Sin pila! {X} casi no se mueve.'],
    doubt: ['{X} duda… se nota que nadie le enseñó esto.', 'A {X} le tiembla el cerebro: no sabe qué hacer acá.'],
  };
  const pickLine = (key, seed) => COMMENTS[key][Math.abs(seed) % COMMENTS[key].length];

  /* ---------- recording sampling ---------- */
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpAng = (a, b, t) => a + C.angDiff(b, a) * t;
  function sample(r, t) {
    const fr = r.frames;
    let lo = 0, hi = fr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (fr[mid][0] <= t) lo = mid; else hi = mid - 1;
    }
    const f0 = fr[lo], f1 = fr[Math.min(fr.length - 1, lo + 1)];
    const a = f1[0] > f0[0] ? Math.max(0, Math.min(1, (t - f0[0]) / (f1[0] - f0[0]))) : 0;
    return {
      a: { x: lerp(f0[1], f1[1], a), y: lerp(f0[2], f1[2], a), h: lerpAng(f0[3], f1[3], a), fl: f0[7], fall: lerp(f0[9], f1[9], a) },
      b: { x: lerp(f0[4], f1[4], a), y: lerp(f0[5], f1[5], a), h: lerpAng(f0[6], f1[6], a), fl: f0[8], fall: lerp(f0[10], f1[10], a) },
    };
  }
  function lastDecision(r, who, t) {
    let d = null;
    for (const x of r.decisions) { if (x.who === who && x.t <= t) d = x; else if (x.t > t) break; }
    return d;
  }
  /* Battery of robot `who` at time t, read from its decisions (they already carry it as feature 6, every 0.3 s) and
     eased linearly toward the next one so the bars drain smoothly. */
  function batAt(r, who, t) {
    let d = null, nx = null;
    for (const x of r.decisions) { if (x.who !== who) continue; if (x.t <= t) d = x; else { nx = x; break; } }
    if (!d) d = nx;
    if (!d) return 1;
    const v = d.f[C.FI.bat];
    if (!nx || nx === d) return v;
    return v + (nx.f[C.FI.bat] - v) * Math.max(0, Math.min(1, (t - d.t) / (nx.t - d.t)));
  }
  const LOW = C.BATTERY.low;
  const batColor = (v) => (v < LOW ? '#E5484D' : v < 0.45 ? '#FFC53D' : '#30A46C');
  function botsAt(rec, r, t, meIdx) {
    const s = sample(r, t);
    return [0, 1].map((i) => {
      const b = i ? s.b : s.a, o = i ? s.a : s.b, d = lastDecision(r, i, t), bat = batAt(r, i, t);
      const action = d ? d.action : null, conf = d ? d.conf : 0;
      return {
        look: rec.looks[i], x: b.x, y: b.y, h: b.h, fallT: b.fall, lift: b.fl & 1, grab: o.fl & 2,
        action, conf, tool: rec.looks[i].herramienta, name: rec.names[i], me: i === meIdx,
        cost: action ? C.actionCost(action, rec.looks[i].herramienta) : 0,
        bat, tired: bat < LOW,
        mood: b.fall > 0 ? 'ko' : bat < LOW ? 'tired' : action && conf < 0.4 ? 'doubt' : action === 'empujar' || action === 'herramienta' ? 'angry' : 'neutral',
      };
    });
  }

  /* ---------- arena drawing ---------- */
  const BOLT = typeof Path2D === 'function' ? new Path2D('M13.4 2.8 5.4 13.2h5.6l-1.2 8 8-10.6h-5.6z') : null;
  /* A little yellow bolt (the energy cost), drawn like the notebook icon; (x, y) is its top-left corner. */
  function drawBolt(ctx, x, y, size) {
    if (!BOLT) return;
    ctx.save();
    ctx.translate(x - size * 0.2, y - size * 0.12);
    ctx.scale((size * 1.15) / 24, (size * 1.15) / 24);
    ctx.fillStyle = '#FFE14D';
    ctx.strokeStyle = D.INK;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.fill(BOLT);
    ctx.stroke(BOLT);
    ctx.restore();
  }
  function drawArena(cv, bots, fx) {
    const fc = D.fit(cv);
    if (!fc) return;
    const { ctx, w, h } = fc;
    fx = fx || {};
    ctx.clearRect(0, 0, w, h);
    const Rr = Math.min(w, h) * (fx.big ? 0.46 : 0.44), k = Rr / C.RING_R;
    const cx = w / 2, cy = h / 2;
    ctx.save();
    if (fx.shake > 0.3) ctx.translate((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake);
    let danger = 0;
    const RC = C.ringRadius(fx.t || 0);
    bots.forEach((b) => {
      const r = Math.hypot(b.x, b.y);
      if (r > RC - 8 && !b.fallT) danger = Math.max(danger, Math.min(0.7, ((r - (RC - 8)) / 8) * 0.7));
    });
    D.drawRing(ctx, cx, cy, Rr, { danger, edge: RC / C.RING_R });
    bots.forEach((b) => {
      const fall = Math.min(1, (b.fallT || 0) / 0.9);
      D.drawRobot(ctx, b.look, cx + b.x * k, cy + b.y * k, b.h + fall * 2.4, k * 0.9, {
        scale: 1 - fall * 0.65, alpha: 1 - fall * 0.85, lift: b.lift, grab: b.grab, mood: b.mood, noShadow: fall > 0.15,
      });
    });
    (fx.sparks || []).forEach((s) => {
      ctx.strokeStyle = s.life > 0.3 ? '#FFFFFF' : '#FFC53D';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + s.x * k, cy + s.y * k);
      ctx.lineTo(cx + (s.x - s.vx * 0.04) * k, cy + (s.y - s.vy * 0.04) * k);
      ctx.stroke();
    });
    const fs = Math.max(16, Math.min(fx.big ? 34 : 26, Rr * 0.1));
    const placed = [];
    bots.forEach((b) => {
      if (b.fallT) return;
      const x = cx + b.x * k;
      // a small battery floats above each robot: red and blinking when it is nearly empty
      const bw = Math.max(26, k * 9), bh = bw * 0.42, by0 = cy + b.y * k - 12.5 * k - bh;
      const blink = b.bat < LOW && Math.floor(performance.now() / 280) % 2 === 0;
      if (!(b.bat < LOW) || !blink) {
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = b.bat < LOW ? '#E5484D' : D.INK;
        ctx.fillStyle = '#FFFFFF';
        D.rr(ctx, x - bw / 2, by0, bw, bh, bh * 0.3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = batColor(b.bat);
        const iw = Math.max(0, (bw - 5) * Math.max(0.04, b.bat));
        D.rr(ctx, x - bw / 2 + 2.5, by0 + 2.5, iw, bh - 5, Math.max(1, (bh - 5) * 0.3));
        ctx.fill();
        ctx.fillStyle = D.INK;
        ctx.fillRect(x + bw / 2, by0 + bh * 0.3, 2.6, bh * 0.4);
      }
      if (b.action) {
        const A = C.ACT[b.action], q = b.conf < 0.4;
        // "¡Empujar! −⚡⚡⚡": what it does and how much battery it takes (drawn bolts, no emoji); a doubt also shows its %
        const lab = `${q ? '¿' : '¡'}${C.actionLabel(b.action, b.tool)}${q ? '?' : '!'}${q ? ' ' + pct(b.conf) + ' %' : ''}`;
        const cost = b.cost || 0, bolt = fs * 0.8, gapW = fs * 0.12;
        ctx.font = `${fs}px ${D.FONT_D}`;
        const minus = cost ? ' −' : '';
        const lw = ctx.measureText(lab + minus).width;
        const tw = lw + (cost ? cost * (bolt + gapW) : 0) + fs * 0.9, th = fs * 1.35;
        const y = cy + b.y * k - 15 * k - th / 2 - bh - 4;
        const bx = Math.min(w - tw - 4, Math.max(4, x - tw / 2));
        let by = Math.max(4, y - th / 2);
        placed.forEach((p) => { if (bx < p.x + p.w && bx + tw > p.x && by < p.y + p.h && by + th > p.y) by = p.y - th - 6; });
        if (by < 4) by = Math.max(by, placed.length ? placed[0].y + placed[0].h + 6 : 4);
        placed.push({ x: bx, y: by, w: tw, h: th });
        D.rr(ctx, bx, by, tw, th, th * 0.4);
        ctx.fillStyle = A.color;
        ctx.fill();
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = D.INK;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - 7, by + th - 1);
        ctx.lineTo(x, Math.max(by + th + 9, Math.min(by + th + 9, cy + b.y * k - 9 * k)));
        ctx.lineTo(x + 7, by + th - 1);
        ctx.fillStyle = A.color;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = A.ink;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const x0 = bx + fs * 0.45;
        ctx.fillText(lab + minus, x0, by + th / 2 + 1);
        for (let n = 0; n < cost; n++) drawBolt(ctx, x0 + lw + n * (bolt + gapW), by + th / 2 - bolt * 0.5, bolt);
      }
      const nt = b.me ? 'VOS' : b.name;
      ctx.font = `${fs * 0.85}px ${D.FONT_D}`;
      const nw = ctx.measureText(nt).width + 14, nh = fs * 1.05;
      const ny = cy + b.y * k + 13 * k;
      D.rr(ctx, x - nw / 2, ny, nw, nh, nh * 0.35);
      ctx.fillStyle = b.me ? '#FFE66B' : '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
      ctx.fillStyle = D.INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(nt, x, ny + nh / 2 + 1);
    });
    ctx.restore();
    if (fx.shrinkNote > 0 && !fx.banner) {
      const sf = Math.max(20, Math.min(46, w * 0.05));
      ctx.save();
      ctx.font = `${sf}px ${D.FONT_D}`;
      const txt = '¡El ring se achica!', tw = ctx.measureText(txt).width + sf, th = sf * 1.4;
      ctx.translate(w / 2, Math.max(th, h * 0.07));
      ctx.rotate(-0.03);
      D.rr(ctx, -tw / 2, -th / 2, tw, th, th * 0.35);
      ctx.fillStyle = '#E5484D';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 0, 2);
      ctx.restore();
    }
    if (fx.banner) {
      const bf = Math.max(34, Math.min(80, w * 0.09));
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-0.04);
      ctx.font = `${bf}px ${D.FONT_D}`;
      const tw = ctx.measureText(fx.banner.text).width + bf * 1.2;
      const th = fx.banner.sub ? bf * 1.9 : bf * 1.4;
      D.rr(ctx, -tw / 2, -th / 2, tw, th, 22);
      ctx.fillStyle = '#FFE66B';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
      ctx.fillStyle = D.INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fx.banner.text, 0, fx.banner.sub ? -bf * 0.28 : 2);
      if (fx.banner.sub) {
        ctx.font = `${bf * 0.42}px ${D.FONT_B}`;
        ctx.fillText(fx.banner.sub, 0, bf * 0.55);
      }
      ctx.restore();
    }
  }

  /* ---------- batteries: a tall one on each side of the ring (a bar under the name on narrow screens) ---------- */
  function sideBatHTML(side, name) {
    return `<div class="sidebat ${side}" id="sbat${side}" role="img" aria-label="Pila de ${esc(name)}">
      <b class="sb-pct num" id="sbp${side}">100 %</b>
      <svg class="sb-svg" viewBox="0 0 52 210" aria-hidden="true">
        <path class="sb-bg" d="M6.5 28.4 Q26 27 45.5 28.2 Q46.6 114 45.6 201.6 Q26 203 6.4 201.8 Q5.4 115 6.5 28.4 Z"/>
        <clipPath id="sbc${side}"><path d="M8.5 29.5 L44 28.5 L44.5 200 L8 201 Z"/></clipPath>
        <g clip-path="url(#sbc${side})"><rect class="sb-fill" id="sbf${side}" x="2" y="24" width="48" height="180"/></g>
        <path class="sb-ticks" d="M9 78 L43 77.4 M8.6 127 L43.4 127.6 M9 165 L43 164.6"/>
        <path class="sb-shell" d="M6.5 28.4 Q26 27 45.5 28.2 Q46.6 114 45.6 201.6 Q26 203 6.4 201.8 Q5.4 115 6.5 28.4 Z"/>
        <path class="sb-cap" d="M18 28 L18.4 16.6 Q26 15.2 33.6 16.6 L34 28"/>
      </svg>
      <span class="sb-bolt" id="sbb${side}" style="visibility:hidden">${I.svg('boltx', 38)}</span>
    </div>`;
  }
  function hBarHTML(side) {
    return `<div class="hbat" id="hbat${side}" aria-hidden="true"><i class="hb-fill" id="hbf${side}"></i><b class="num" id="hbp${side}">100 %</b></div>`;
  }
  function paintBat(host, side, v) {
    const low = v < LOW, empty = v < 0.02, col = batColor(v), pct = Math.round(v * 100);
    const q = (id) => host.querySelector(id);
    const box = q('#sbat' + side), hb = q('#hbat' + side);
    if (box) {
      box.classList.toggle('low', low);
      box.classList.toggle('empty', empty);
      const f = q('#sbf' + side);
      f.style.transform = `scaleY(${Math.max(0.0001, v)})`;
      f.style.fill = col;
      q('#sbp' + side).textContent = pct + ' %';
      q('#sbb' + side).style.visibility = low ? 'visible' : 'hidden';
    }
    if (hb) {
      hb.classList.toggle('low', low);
      const f = q('#hbf' + side);
      f.style.width = pct + '%';
      f.style.background = col;
      q('#hbp' + side).textContent = pct + ' %';
    }
  }

  /* ---------- Theater: plays a recording at 60 fps from 15 Hz frames ---------- */
  function Theater(cv, rec, o) {
    this.cv = cv;
    this.rec = rec;
    this.o = o || {};
    this.me = this.o.me === undefined ? 0 : this.o.me;
    this.speed = 1;
    this.ri = 0;
    this.phase = 'intro';
    this.pt = 0;
    this.rt = 0;
    this.evIdx = 0;
    this.hitstop = 0;
    this.slowT = 0;
    this.shake = 0;
    this.sparks = [];
    this.lastComment = -9;
    this.doubtSaid = [-9, -9];
    this.seed = 1;
    this.running = false;
    this.done = false;
    this.clockNow = performance.now() / 1000;
  }
  Theater.prototype.fill = function (s, x) {
    const n = this.rec.names;
    return s.replace('{A}', n[0]).replace('{B}', n[1]).replace('{X}', n[x] || '').replace('{Y}', n[1 - x] || '');
  };
  Theater.prototype.say = function (txt, force) {
    const now = performance.now() / 1000;
    if (!force && now - this.lastComment < 1.4) return;
    this.lastComment = now;
    if (this.o.onComment) this.o.onComment(txt);
  };
  Theater.prototype.start = function () {
    this.running = true;
    this.last = performance.now();
    this.enterIntro();
    const f = (now) => {
      if (!this.running) return;
      D.perf(now);
      if (D.isLight() && now - (this.lastDraw || 0) < 30) { this.raf = requestAnimationFrame(f); return; }
      this.lastDraw = now;
      this.tick(now);
      this.raf = requestAnimationFrame(f);
    };
    this.raf = requestAnimationFrame(f);
  };
  Theater.prototype.stop = function () {
    this.running = false;
    cancelAnimationFrame(this.raf);
  };
  Theater.prototype.round = function () { return this.rec.rounds[this.ri]; };
  Theater.prototype.enterIntro = function () {
    this.phase = 'intro';
    this.pt = 0;
    this.rt = 0;
    this.evIdx = 0;
    this.whistled = false;
    this.doubtSaid = [-9, -9];
  };
  Theater.prototype.spawn = function (x, y, n, power) {
    if (D.isLight()) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (8 + Math.random() * 30) * (power || 1);
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.3 });
    }
  };
  Theater.prototype.fireEvents = function () {
    const r = this.round(), calm = D.reduced();
    if (this.rt >= C.ROUND_TIME - C.SUDDEN_T && this.suddenRound !== this.ri && this.phase === 'play') {
      this.suddenRound = this.ri;
      if (!(this.o.clock && this.rt - (C.ROUND_TIME - C.SUDDEN_T) > 1)) this.say('¡El ring se achica!', true);
    }
    while (this.evIdx < r.events.length && r.events[this.evIdx].t <= this.rt) {
      const e = r.events[this.evIdx++];
      this.seed++;
      if (this.o.clock && this.rt - e.t > 1) continue; // joined late or tab was asleep: don't replay old noise
      if (e.type === 'impact') {
        if (!calm) { this.hitstop = Math.min(0.12, 0.04 + e.power * 0.002); this.shake = Math.min(14, 4 + e.power * 0.2); }
        this.spawn(e.x, e.y, 16, 1 + e.power / 40);
        Snd.thud(e.power);
        Snd.spark();
        this.say(e.side ? this.fill(pickLine('side', this.seed), e.who) : pickLine('impact', this.seed));
      } else if (e.type === 'grind') {
        this.spawn(e.x, e.y, 5, 0.6);
        Snd.grind();
        if (this.seed % 3 === 0) this.say(pickLine('grind', this.seed));
      } else if (e.type === 'lift') {
        Snd.lift();
        if (!calm) this.shake = 6;
        this.say(this.fill(pickLine('lift', this.seed), e.who), true);
      } else if (e.type === 'grab') {
        Snd.grab();
        this.say(this.fill(pickLine('grab', this.seed), e.who), true);
      } else if (e.type === 'burst') {
        Snd.tone(180, 0.3, 'sawtooth', 0.06, 420);
        this.say(this.fill(pickLine('burst', this.seed), e.who));
      } else if (e.type === 'edge') {
        if (!calm) this.slowT = Math.max(this.slowT, 0.5);
        this.say(this.fill(pickLine('edge', this.seed), e.who));
      } else if (e.type === 'fall') {
        if (!calm) { this.slowT = 1.0; this.shake = 12; }
        let key = 'fall_' + e.cause;
        if (e.cause === 'solo' && !(this.rec.looks[e.who].sensores || []).includes('linea')) key = 'fall_solo_nosensor';
        if (e.cause === 'ole') Snd.ole();
        Snd.fall();
        this.say(this.fill(pickLine(key, this.seed), e.who), true);
      } else if (e.type === 'lowbat' || e.type === 'nobat') {
        Snd.doubt();
        this.say(this.fill(pickLine(e.type, this.seed), e.who), true);
      } else if (e.type === 'timeout') {
        Snd.whistle();
        this.say(pickLine('timeout', 0), true);
      }
    }
  };
  /* Synced mode (o.clock = seconds since the match started on the server clock): the position is computed
     from the clock every frame, so joining late or a sleeping tab jump to the right moment. No slow-motion here. */
  Theater.prototype.tickSync = function (now) {
    const real = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const T = this.o.clock(), rounds = this.rec.rounds;
    let acc = 0, ri = 0;
    if (T >= 0) {
      for (; ri < rounds.length; ri++) {
        const dur = rounds[ri].t + 3.0;
        if (T < acc + dur) break;
        acc += dur;
      }
    }
    if (T < 0) {
      this.phase = 'intro';
      this.pt = 0;
      this.rt = 0;
    } else if (ri >= rounds.length) {
      if (!this.done) {
        this.done = true;
        this.ri = rounds.length - 1;
        this.phase = 'outro';
        this.rt = rounds[this.ri].t;
        this.pt = 1.7;
        this.draw();
        this.stop();
        if (this.o.onEnd) this.o.onEnd();
      }
      return;
    } else {
      const r = rounds[ri], local = T - acc;
      if (ri !== this.ri) {
        this.ri = ri;
        this.enterIntro();
        this.endedRound = -1;
      }
      if (local < 1.3) {
        this.phase = 'intro';
        this.pt = local;
        this.rt = 0;
        if (local > 0.9 && local < 2 && !this.whistled) {
          this.whistled = true;
          Snd.whistle();
          this.say(this.fill(pickLine('start', this.ri), 0), true);
        }
      } else if (local < 1.3 + r.t) {
        this.phase = 'play';
        this.rt = local - 1.3;
        this.whistled = true;
        this.fireEvents();
        [0, 1].forEach((i) => {
          const d = lastDecision(r, i, this.rt);
          if (d && d.conf < 0.35 && this.rt - this.doubtSaid[i] > 6 && this.rt > 2) {
            this.doubtSaid[i] = this.rt;
            this.say(this.fill(pickLine('doubt', this.seed++), i));
          }
        });
      } else {
        this.phase = 'outro';
        this.rt = r.t;
        this.pt = local - 1.3 - r.t;
        this.fireEvents();
        if (this.endedRound !== this.ri) {
          this.endedRound = this.ri;
          if (this.o.onRoundEnd) this.o.onRoundEnd(this.ri, r);
        }
      }
    }
    this.finishTick(real);
  };
  Theater.prototype.finishTick = function (real) {
    this.shake = Math.max(0, this.shake - real * 30);
    this.sparks.forEach((s) => { s.x += s.vx * real; s.y += s.vy * real; s.vx *= 0.9; s.vy *= 0.9; s.life -= real; });
    this.sparks = this.sparks.filter((s) => s.life > 0);
    this.draw();
    if (this.o.onHud) this.o.onHud(this);
  };
  Theater.prototype.tick = function (now) {
    if (this.o.clock) return this.tickSync(now);
    const real = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const dt = real * this.speed;
    const r = this.round();
    if (this.phase === 'intro') {
      this.pt += dt;
      if (this.pt > 0.9 && !this.whistled) {
        this.whistled = true;
        Snd.whistle();
        this.say(this.fill(pickLine('start', this.ri), 0), true);
      }
      if (this.pt >= 1.3) this.phase = 'play';
    } else if (this.phase === 'play') {
      if (this.hitstop > 0) this.hitstop -= real;
      else {
        const scale = this.slowT > 0 ? 0.3 : 1;
        this.slowT = Math.max(0, this.slowT - real);
        this.rt = Math.min(r.t, this.rt + dt * scale);
        this.fireEvents();
        [0, 1].forEach((i) => {
          const d = lastDecision(r, i, this.rt);
          if (d && d.conf < 0.35 && this.rt - this.doubtSaid[i] > 6 && this.rt > 2) {
            this.doubtSaid[i] = this.rt;
            this.say(this.fill(pickLine('doubt', this.seed++), i));
          }
        });
        if (this.rt >= r.t - 1e-6) {
          this.phase = 'outro';
          this.pt = 0;
          if (this.o.onRoundEnd) this.o.onRoundEnd(this.ri, r);
        }
      }
    } else if (this.phase === 'outro') {
      this.pt += dt;
      if (this.pt >= 1.7) {
        if (this.ri >= this.rec.rounds.length - 1) {
          this.phase = 'end';
          this.stop();
          this.draw();
          if (this.o.onEnd) this.o.onEnd();
          return;
        }
        this.ri++;
        this.enterIntro();
      }
    }
    this.finishTick(real);
  };
  Theater.prototype.draw = function () {
    const r = this.round();
    let banner = null;
    if (this.phase === 'intro') banner = this.ri === 2 ? { text: 'Ronda 3: ¡media pila!', sub: r.layout + ' · cada uno arranca con la mitad' } : { text: `Ronda ${this.ri + 1}`, sub: r.layout };
    else if (this.phase === 'outro') {
      banner = { text: r.winner < 0 ? 'Ronda empatada' : `¡Ronda para ${this.rec.names[r.winner]}!`, sub: r.cause === 'tiempo' ? 'Se acabó el tiempo' : '' };
    }
    const sd = this.phase === 'play' && this.rt >= C.ROUND_TIME - C.SUDDEN_T && this.rt < C.ROUND_TIME - C.SUDDEN_T + 2.2 ? 1 : 0;
    drawArena(this.cv, botsAt(this.rec, r, this.rt, this.me), { shake: this.shake, sparks: this.sparks, banner, big: this.o.big, t: this.rt, shrinkNote: sd });
  };
  Theater.prototype.winsSoFar = function () {
    const w = [0, 0];
    const upto = this.phase === 'outro' || this.phase === 'end' ? this.ri + 1 : this.ri;
    this.rec.rounds.slice(0, upto).forEach((x) => { if (x.winner >= 0) w[x.winner]++; });
    return w;
  };

  /* ---------- opponents ---------- */
  const entryCache = {};
  App.rivalEntry = function (id) {
    const r = App.opp(id);
    const e = C.rivalEntry(r);
    e.look = Object.assign({}, r.look, r.spec);
    return e;
  };
  function computeDuel(id) {
    return C.recordDuel(App.myEntry(), App.rivalEntry(id));
  }

  /* ---------- league: figuritas ---------- */
  const scoutCache = {};
  function scout(r) {
    if (scoutCache[r.id]) return scoutCache[r.id];
    const rm = C.trainModel(r.examples, r.spec.sensores);
    const per = C.personality(rm, r.spec.herramienta);
    const tend = C.tendencies(rm, r.spec.herramienta).filter((t) => t.action && t.share >= 0.5);
    const ICON = { 'cuando lo atacan': ['ataca', 'lo atacan'], 'con el rival lejos': ['dist', 'rival lejos'], 'al borde del ring': ['borde', 'al borde'], 'pegado al rival': ['fuerza', 'pegado'] };
    const seen = new Set(), facts = [];
    tend.sort((a, b) => b.share - a.share).forEach((t) => { if (facts.length < 2 && !seen.has(t.action)) { seen.add(t.action); facts.push({ icon: ICON[t.text][0], word: ICON[t.text][1], action: t.action }); } });
    return (scoutCache[r.id] = { per, facts });
  }
  function nextRivalId() {
    const m = App.currentMission();
    return m && m.id.startsWith('ganar-') ? m.id.slice(6) : m && m.id === 'chispa' ? 'chispa' : null;
  }
  function figu(r, i) {
    const att = (App.S.league[r.id] && App.S.league[r.id].attempts) || [];
    const sc = r.id === 'chispa' ? null : scout(r);
    const ts = sc ? App.topStyle(sc.per) : null;
    const won = App.won(r.id), next = nextRivalId() === r.id;
    const stamps = att.slice(-6).map((a) => `<span class="res ${a.w === 1 ? 'w' : a.w === -1 ? 'l' : 'd'}" title="${a.w === 1 ? 'Ganaste' : a.w === -1 ? 'Perdiste' : 'Empate'}">${a.w === 1 ? 'G' : a.w === -1 ? 'P' : 'E'}</span>`).join('');
    return `<article class="figu tilt${i % 5} ${won ? 'won' : ''} ${next ? 'next' : ''}" style="--fc:${r.look.body}">
      <div class="figu-top"><span class="figu-n">N.º ${i + 1}</span>${ts ? `<span class="stamp-style" style="--sc:${C.STYLES[ts].color}">${C.STYLES[ts].name}</span>` : '<span class="stamp-style" style="--sc:#8E4EC6">Práctica</span>'}</div>
      <div class="figu-art"><canvas data-rival="${r.id}" aria-hidden="true"></canvas></div>
      <h3>${esc(r.name)}</h3>
      ${sc ? `<ul class="scout">${sc.facts.map((f) => `<li><span class="cond">${I.svg(f.icon, 20)}${f.word}</span><span class="arr">→</span>${App.actChip(f.action, r.spec.herramienta)}</li>`).join('')}</ul>` : '<p class="scout-note">Espera y esquiva. ¡No te tires de cabeza!</p>'}
      <div class="figu-foot"><span class="stamps">${stamps || '<span class="muted">sin duelos</span>'}</span>
      <button class="btn ${next ? 'go' : ''}" data-duel="${r.id}" aria-label="Desafiar a ${esc(r.name)}">Desafiar</button></div>
      ${won && r.id !== 'chispa' ? '<div class="stamp-won" aria-label="Ganado">¡GANADO!</div>' : ''}
    </article>`;
  }
  function renderLeague() {
    R.mode = 'liga';
    const l1 = [C.SPARRING, ...C.RIVALS], open2 = App.liga1Done();
    const liga2 = open2
      ? `<div class="figus">${C.RIVALS2.map((r, i) => figu(r, l1.length + i)).join('')}</div>`
      : `<div class="card tape locked-league">${I.svg('lock', 36)}<p>Ganale a <b>los 4 rivales</b> de la Liga y se abre la <b>Liga de campeones</b>.</p><div class="row">${App.LIGA1.map((id) => `<span class="lg-dot ${App.won(id) ? 'on' : ''}" title="${esc(App.opp(id).name)}"></span>`).join('')}</div></div>`;
    $('#v-ring').innerHTML = `<div class="league-head"><h2 class="page-title">Liga</h2><span class="hand-note">${I.svg('arrowdoodle', 30)}elegí a quién desafiar</span></div>
      <div class="figus">${l1.map(figu).join('')}</div>
      <div class="league-head l2"><h2 class="page-title">Liga de campeones</h2>${App.liga2Done() ? `<span class="count-chip">${I.svg('crown', 26)} ¡Completa!</span>` : ''}</div>
      ${liga2}`;
    $$('canvas[data-rival]').forEach((cv) => {
      const r = App.opp(cv.dataset.rival);
      D.portrait(cv, Object.assign({}, r.look, r.spec), { fit: 27, heading: Math.PI, mood: 'neutral' });
    });
    $$('[data-duel]').forEach((b) => b.addEventListener('click', () => startDuel(b.dataset.duel)));
  }

  /* ---------- duel ---------- */
  function startDuel(id) {
    if (!App.S.examples.length) {
      App.toast('Primero enseñale algo a tu robot.');
      return App.go('entrenar');
    }
    App.go('ring', { duel: id });
  }
  function playDuel(id) {
    const rec = computeDuel(id);
    const sig = App.sig();
    App.last = { oppId: id, rec, sig };
    playRec(rec, { me: 0, back: () => renderLeague(), backLabel: 'Liga', onEnd: () => finishDuel(id, rec, sig) });
  }
  /* Plays any recording in the duel card: the league, a classmate's challenge or a synced live match.
     o: { me (0|1|-1 for spectators), clock, big, host, back, backLabel, onEnd } */
  function playRec(rec, o) {
    stopAll();
    R.mode = 'duelo';
    const me = o.me === undefined ? 0 : o.me;
    const host = o.host || $('#v-ring');
    const $h = (sel) => host.querySelector(sel), $$h = (sel) => Array.from(host.querySelectorAll(sel));
    host.innerHTML = `
      <div class="duel ${o.big ? 'big' : ''}">
        <div class="card tape arena-card" id="arenaCard">
          <div class="hud">
            <div class="hud-side"><canvas id="sbA" aria-hidden="true"></canvas><div class="hud-name"><b>${esc(rec.names[0])}</b><div class="hud-line"><div class="pips" id="pipsA"><i></i><i></i></div></div>${hBarHTML('A')}</div></div>
            <div class="clock num" id="clock" aria-label="Tiempo">${C.ROUND_TIME}</div>
            <div class="hud-side b"><div class="hud-name"><b>${esc(rec.names[1])}</b><div class="hud-line"><div class="pips" id="pipsB"><i></i><i></i></div></div>${hBarHTML('B')}</div><canvas id="sbB" aria-hidden="true"></canvas></div>
          </div>
          <div class="arena-row">${sideBatHTML('A', rec.names[0])}<div class="arena"><canvas id="ringCv" aria-label="Ring de sumo"></canvas></div>${sideBatHTML('B', rec.names[1])}</div>
          <div class="cmt"><span class="mic" aria-hidden="true">${I.svg('mic', 24)}</span><p id="comment">Preparados…</p>
            <div class="cmt-tools">${o.back ? `<button class="btn small ghost" id="toLeague" aria-label="Volver">${I.svg('back', 18)}${esc(o.backLabel || 'Volver')}</button>` : ''}${o.clock ? '' : `<button class="btn small ghost" id="spd" aria-pressed="false" aria-label="Velocidad doble">${I.svg('fast', 20)}×2</button>`}<button class="btn small ghost" id="mute" aria-label="Sonido">${I.svg(App.S.sound ? 'soundon' : 'soundoff', 20)}</button></div></div>
        </div>
      </div>`;
    D.portrait($h('#sbA'), rec.looks[0], { fit: 26 });
    D.portrait($h('#sbB'), rec.looks[1], { fit: 26, heading: Math.PI });
    let lastKey = '';
    const th = new Theater($h('#ringCv'), rec, {
      me, clock: o.clock, big: o.big,
      onComment: (t) => { const el = $h('#comment'); if (el) { el.textContent = t; App.wiggle(el, 'bounce'); } },
      onHud: (t) => {
        const w = t.winsSoFar();
        const left = Math.max(0, Math.ceil(C.ROUND_TIME - t.rt));
        const bats = [batAt(t.round(), 0, t.rt), batAt(t.round(), 1, t.rt)];
        const key = `${left}|${w}|${bats.map((b) => Math.round(b * 100))}|${bats.map((b) => b < LOW)}`;
        if (key === lastKey) return;
        lastKey = key;
        const clk = $h('#clock');
        if (!clk) return;
        clk.textContent = left;
        $$h('#pipsA i').forEach((p, i) => p.classList.toggle('on', w[0] > i));
        $$h('#pipsB i').forEach((p, i) => p.classList.toggle('on', w[1] > i));
        ['A', 'B'].forEach((k, i) => paintBat(host, k, bats[i]));
      },
      onEnd: () => { R.theater = null; if (o.onEnd) o.onEnd(rec); },
    });
    R.theater = th;
    th.start();
    const spd = $h('#spd');
    if (spd) spd.addEventListener('click', () => {
      th.speed = th.speed === 1 ? 2 : 1;
      spd.setAttribute('aria-pressed', th.speed === 2);
      spd.classList.toggle('on', th.speed === 2);
    });
    $h('#mute').addEventListener('click', () => {
      App.S.sound = !App.S.sound;
      App.save();
      $h('#mute').innerHTML = I.svg(App.S.sound ? 'soundon' : 'soundoff', 20);
      App.renderNav();
    });
    const back = $h('#toLeague');
    if (back) back.addEventListener('click', () => { stopAll(); o.back(); });
    return th;
  }
  /* Battery robot `me` had left when the round that won the duel ended (its last decision is the best reading we have). */
  function endBattery(rec, me) {
    for (let i = rec.rounds.length - 1; i >= 0; i--) {
      const r = rec.rounds[i];
      if (r.winner !== me) continue;
      const mine = r.decisions.filter((d) => d.who === me);
      return mine.length ? mine[mine.length - 1].f[C.FI.bat] : 1;
    }
    return 0;
  }
  function finishDuel(id, rec, sig) {
    const S = App.S;
    const w = rec.winner === 0 ? 1 : rec.winner === 1 ? -1 : 0;
    if (w === 1 && endBattery(rec, 0) > 0.5) S.flags.pilaSobrada = true;
    const lg = (S.league[id] = S.league[id] || { attempts: [] });
    const prev = lg.attempts[lg.attempts.length - 1];
    const same = !!prev && prev.sig === sig;
    if (w === 1 && lg.attempts.some((a) => a.w !== 1)) S.flags.revancha = true;
    const lostRounds = rec.rounds.filter((r) => r.winner === 1).length;
    lg.attempts.push({ w, score: rec.wins.slice(), sig, n: S.examples.length, lr: lostRounds });
    const clean = w === 1 && !lostRounds; // a clean win celebrates and moves on; anything else is worth a look
    App.setPendingFix(!clean, id, rec.names[1], w === 1);
    S.history.push({ opp: id, w, n: S.examples.length });
    rec.rounds.forEach((r) => {
      if (r.winner === 0 && r.cause === 'ole') S.flags.ole = true;
      r.events.forEach((e) => {
        if (e.type === 'fall' && (e.cause === 'ole' || e.cause === 'solo')) {
          const key = e.cause === 'solo' && !(rec.looks[e.who].sensores || []).includes('linea') ? 'fall_solo_nosensor' : 'fall_' + e.cause;
          S.funny.push({ opp: id, who: e.who, text: pickLine(key, 0).replace('{X}', rec.names[e.who]).replace('{Y}', rec.names[1 - e.who]) });
        }
      });
    });
    S.funny = S.funny.slice(-20);
    if (w === 1) Snd.fanfare(); else Snd.sad();
    const card = $('#arenaCard');
    if (!card) return App.changed();
    const label = w === 1 ? '¡GANASTE!' : w === -1 ? 'PERDISTE' : 'EMPATE';
    const el = document.createElement('div');
    el.className = 'end-overlay';
    el.innerHTML = `<div class="end-box">
      <canvas id="endBot" aria-hidden="true"></canvas>
      <div class="stamp-res ${w === 1 ? 'win' : w === -1 ? 'lose' : 'tie'}" role="status">${label}</div>
      <div class="score num">${rec.wins[0]} – ${rec.wins[1]}</div>
      ${same ? '<p class="same">Mismo cerebro, mismo resultado: no es suerte.</p>' : ''}
      ${clean ? '<p class="clean">¡Sin perder ninguna ronda!</p>' : ''}
      <div class="row center">${clean ? '<button class="btn go big" id="goOn">¡Seguir!</button><button class="btn" id="toWhy">Ver por qué</button>' : '<button class="btn go big" id="toWhy">Ver por qué</button><button class="btn" id="again">Revancha</button>'}</div>
      <button class="link" id="toLeague2">Liga</button></div>`;
    card.appendChild(el);
    D.portrait($('#endBot'), S.robot, { fit: 22, mood: w === 1 ? 'happy' : w === -1 ? 'ko' : 'doubt' });
    $('#toWhy').addEventListener('click', () => openReplay(App.last));
    const again = $('#again');
    if (again) again.addEventListener('click', () => startDuel(id));
    const goOn = $('#goOn');
    if (goOn) goOn.addEventListener('click', () => App.currentMission().act());
    $('#toLeague2').addEventListener('click', () => renderLeague());
    $(clean ? '#goOn' : '#toWhy').focus();
    App.changed();
  }

  /* ---------- replay ---------- */
  function keyMoment(r, me) {
    const mine = r.decisions.filter((d) => d.who === me);
    const fall = r.events.find((e) => e.type === 'fall' && e.who === me);
    let d = null;
    if (fall) d = mine.filter((x) => x.t <= fall.t - 0.3).pop();
    if (!d) d = mine.slice().sort((a, b) => a.conf - b.conf)[0];
    return d || null;
  }
  App.Ring = {
    startDuel,
    openReplayFor(id) {
      if (!App.S.examples.length) { App.toast('Primero enseñale algo a tu robot.'); return App.go('entrenar'); }
      if (!App.last || App.last.oppId !== id) App.last = { oppId: id, rec: computeDuel(id), sig: App.sig() };
      App.go('ring', { replay: true });
    },
    Theater, drawArena, sample, botsAt, computeDuel, playRec, openReplay, endBattery,
    /* Class mode plugs in here: play a recording that came from the server. */
    playRecording(rec, o) {
      stopAll();
      return new Theater((o && o.cv) || $("#ringCv"), rec, o);
    },
  };
  function openReplay(last) {
    stopAll();
    R.mode = 'repe';
    const rec = last.rec;
    const me = last.me || 0;
    let round = rec.rounds.findIndex((r) => r.winner === 1 - me);
    if (round < 0) round = 0;
    R.rep = { last, rec, me, round, t: 0, playing: false, sel: null, fixed: {}, note: '' };
    selectKey();
    renderReplay();
  }
  function selectKey() {
    const rep = R.rep, d = keyMoment(rep.rec.rounds[rep.round], rep.me);
    rep.sel = d;
    rep.t = d ? d.t : 0;
  }
  const EV_ICON = { impact: 'star', lift: 'pala', grab: 'brazo', burst: 'paragolpes', fall: 'x', timeout: 'clock' };
  const EV_NAME = { impact: 'choque', lift: 'pala', grab: 'pinza', burst: 'embestida', fall: 'se cae', timeout: 'tiempo' };
  function renderReplay() {
    const rep = R.rep, rec = rep.rec, r = rec.rounds[rep.round], T = r.t || C.ROUND_TIME;
    const me = rep.me;
    const mine = r.decisions.filter((d) => d.who === me);
    const segs = mine.map((d, i) => {
      const t2 = i + 1 < mine.length ? mine[i + 1].t : T;
      return `<div class="seg ${d.conf < 0.5 ? 'doubt' : ''}" style="left:${(d.t / T) * 100}%;width:${((t2 - d.t) / T) * 100 + 0.3}%;background:${C.ACT[d.action].color}"></div>`;
    }).join('');
    const costs = mine.map((d, i) => {
      const t2 = i + 1 < mine.length ? mine[i + 1].t : T, n = C.actionCost(d.action, rec.looks[me].herramienta);
      return n ? `<i class="seg-cost c${n}" style="left:${(d.t / T) * 100}%;width:${((t2 - d.t) / T) * 100 + 0.3}%" title="gasta ${n === 1 ? 'poca' : n === 2 ? 'bastante' : 'mucha'} pila"></i>` : '';
    }).join('');
    const marks = r.events.filter((e) => EV_ICON[e.type] && (e.type !== 'impact' || e.power > 15)).map((e) => `<span class="mk" style="left:${Math.min(97, Math.max(3, (e.t / T) * 100))}%" title="${EV_NAME[e.type]}">${I.svg(EV_ICON[e.type], 20)}</span>`).join('');
    $('#v-ring').innerHTML = `
      <div class="replay">
        <div class="card tape arena-card">
          <div class="rounds">${rec.rounds.map((x, i) => `<button class="pill ${i === rep.round ? 'on' : ''}" data-round="${i}" aria-label="Ronda ${i + 1}: ${x.winner === me ? 'ganaste' : x.winner === 1 - me ? 'perdiste' : 'empate'}">R${i + 1} <b>${x.winner === me ? 'G' : x.winner === 1 - me ? 'P' : 'E'}</b></button>`).join('')}</div>
          <div class="arena"><canvas id="repCv" aria-label="Repetición del duelo"></canvas></div>
          <div class="transport"><button class="btn small" id="repPlay" aria-label="${rep.playing ? 'Pausa' : 'Reproducir'}">${I.svg(rep.playing ? 'pause' : 'play', 22)}</button>
            <div class="pencil" id="tl" role="slider" tabindex="0" aria-label="Línea de tiempo" aria-valuemin="0" aria-valuemax="${Math.round(T)}" aria-valuenow="${Math.round(rep.t)}"><div class="costrow" aria-hidden="true">${costs}</div><div class="track">${segs}</div>${marks}<div class="head" id="tlHead" style="left:${(rep.t / T) * 100}%"></div></div></div>
        </div>
        <div class="card why-card" id="why"></div>
        <button class="link back" id="toLeague">${I.svg('back', 18)}${esc(rep.last.backLabel || 'Liga')}</button>
      </div>`;
    drawRep();
    renderWhy();
    $$('[data-round]').forEach((b) => b.addEventListener('click', () => { rep.round = +b.dataset.round; rep.playing = false; cancelAnimationFrame(R.raf); selectKey(); renderReplay(); }));
    const tl = $('#tl');
    const seek = (ev) => {
      const rc = tl.getBoundingClientRect();
      rep.t = Math.max(0, Math.min(T, ((ev.clientX - rc.left) / rc.width) * T));
      rep.playing = false;
      cancelAnimationFrame(R.raf);
      $('#repPlay').innerHTML = I.svg('play', 22);
      const d = mine.filter((x) => x.t <= rep.t).pop() || mine[0] || null;
      const changed = d !== rep.sel;
      rep.sel = d;
      drawRep();
      moveHead();
      if (changed) renderWhy();
    };
    let dragging = false;
    tl.addEventListener('pointerdown', (e) => { dragging = true; tl.setPointerCapture(e.pointerId); seek(e); });
    tl.addEventListener('pointermove', (e) => { if (dragging) seek(e); });
    tl.addEventListener('pointerup', () => { dragging = false; });
    tl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const i = mine.indexOf(rep.sel), j = Math.max(0, Math.min(mine.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)));
        rep.sel = mine[j];
        rep.t = mine[j] ? mine[j].t : 0;
        drawRep();
        moveHead();
        renderWhy();
        e.preventDefault();
      }
    });
    $('#repPlay').addEventListener('click', () => togglePlay(T, mine));
    $('#toLeague').addEventListener('click', () => { stopAll(); if (rep.last.back) rep.last.back(); else renderLeague(); });
  }
  function drawRep() {
    const rep = R.rep, r = rep.rec.rounds[rep.round];
    drawArena($('#repCv'), botsAt(rep.rec, r, rep.t, rep.me), { t: rep.t, shrinkNote: rep.t >= C.ROUND_TIME - C.SUDDEN_T && rep.t < C.ROUND_TIME - C.SUDDEN_T + 2.2 ? 1 : 0 });
  }
  function moveHead() {
    const rep = R.rep, T = rep.rec.rounds[rep.round].t || C.ROUND_TIME, hd = $('#tlHead');
    if (hd) hd.style.left = (rep.t / T) * 100 + '%';
    const tl = $('#tl');
    if (tl) tl.setAttribute('aria-valuenow', Math.round(rep.t));
  }
  function togglePlay(T, mine) {
    const rep = R.rep;
    rep.playing = !rep.playing;
    $('#repPlay').innerHTML = I.svg(rep.playing ? 'pause' : 'play', 22);
    if (!rep.playing) {
      cancelAnimationFrame(R.raf);
      rep.sel = mine.filter((x) => x.t <= rep.t).pop() || mine[0] || null;
      return renderWhy();
    }
    if (rep.t >= T - 0.05) rep.t = 0;
    let last = performance.now();
    const step = (now) => {
      if (!rep.playing || App.view !== 'ring' || R.mode !== 'repe' || !$('#repCv')) return;
      rep.t = Math.min(T, rep.t + ((now - last) / 1000) * 1);
      last = now;
      drawRep();
      moveHead();
      if (rep.t >= T) {
        rep.playing = false;
        $('#repPlay').innerHTML = I.svg('play', 22);
        rep.sel = mine.filter((x) => x.t <= rep.t).pop() || null;
        return renderWhy();
      }
      R.raf = requestAnimationFrame(step);
    };
    R.raf = requestAnimationFrame(step);
  }
  function renderWhy() {
    const rep = R.rep, d = rep.sel, S = App.S, tool = rep.rec.looks[rep.me].herramienta, why = $('#why');
    if (!why) return;
    if (!d) { why.innerHTML = '<p class="muted">Tocá un momento de la línea.</p>'; return; }
    const mask = C.visibleMask(rep.rec.looks[rep.me].sensores || []);
    const key = rep.round + ':' + d.t;
    const fixed = rep.fixed[key];
    const full = false; // at the budget, fix() replaces the most redundant example instead of blocking
    const mem = d.nb.map((nb) => {
      const e = S.examples.find((x) => x.id === nb.id);
      return e && e.g ? `<span class="thumb"><canvas data-rex="${nb.id}" aria-hidden="true"></canvas><span class="badge" style="background:${C.ACT[nb.a].color};color:${C.ACT[nb.a].ink}">${I.act(nb.a, tool, 16)}</span></span>` : `<span class="thumb gone" title="Lo borraste">${I.svg('trash', 20)}</span>`;
    }).join('');
    why.innerHTML = `
      <div class="decided"><span class="kicker">Seg. ${d.t.toFixed(1).replace('.', ',')}</span><span>Decidió</span>${App.actChip(d.action, tool)}${I.cost(C.actionCost(d.action, tool), 16)}<span class="guess">creo que… <b class="num">${pct(d.conf)} %</b></span></div>
      ${App.scoreboard(d.f, { small: true })}
      <div class="see-row">${App.seeChips(d.f, mask, { hideLocked: true })}</div>
      <div class="memory"><span class="mem-t">Se acordó de</span><div class="mem-row">${mem}</div></div>
      ${fixed ? `<div class="note ok"><b>¡Anotado!</b> Le enseñaste ${App.actChip(fixed, tool)}${rep.note ? `<div class="small">${esc(rep.note)}</div>` : ''}</div>
        <div class="row"><button class="btn go big" id="rematch">¡Revancha!</button></div>`
      : `<h3 class="ask-q">¿Qué tendría que haber hecho?</h3>
        <div class="fixes">${C.ACTIONS.map((A) => `<button class="act small" data-fix="${A.id}" style="--c:${A.color};--ink-c:${A.ink}" ${full ? 'disabled' : ''}>${I.act(A.id, tool, 28)}<b>${esc(C.actionLabel(A.id, tool))}</b>${I.cost(C.actionCost(A.id, tool), 14)}</button>`).join('')}</div>
        <div class="row">${full ? '<button class="btn small" id="fullOpen">Borrar una jugada</button>' : ''}<button class="btn small ghost" id="okFine">${I.svg('check', 20)}Estuvo bien</button></div>`}`;
    $$('canvas[data-rex]').forEach((cv) => {
      const e = S.examples.find((x) => x.id === +cv.dataset.rex);
      if (e && e.g) D.situation(cv, e.g, e.f, S.robot, { noTags: true, zoom: true });
    });
    App.wireLocks(why);
    $$('[data-fix]').forEach((b) => b.addEventListener('click', () => fix(b.dataset.fix)));
    const ok = $('#okFine');
    if (ok) ok.addEventListener('click', () => { rep.fixed[key] = 'ok'; S.flags.corregido = true; App.markFixed(); App.Snd.click(); renderWhyOk(key); App.changed(); });
    const rm = $('#rematch');
    if (rm) rm.addEventListener('click', () => rematch(rep));
    const fo = $('#fullOpen');
    if (fo) fo.addEventListener('click', () => App.openBrain('ejemplos'));
  }
  function renderWhyOk(key) {
    const rep = R.rep, why = $('#why');
    delete rep.fixed[key];
    why.innerHTML = `<div class="note ok"><b>¡Bien!</b> Entonces no cambiamos nada.</div><div class="row"><button class="btn go big" id="rematch">¡Revancha!</button></div>`;
    $('#rematch').addEventListener('click', () => rematch(rep));
  }
  function rematch(rep) {
    if (rep.last.rematch) rep.last.rematch();
    else startDuel(rep.last.oppId);
  }
  function fix(a) {
    const rep = R.rep, d = rep.sel, S = App.S, m = App.model();
    const cf = m.conflicts(d.f, a);
    rep.note = '';
    if (cf.length) {
      S.examples = S.examples.filter((e) => !cf.some((c) => c.id === e.id));
      App.invalidate();
      rep.note = cf.length === 1 ? 'Cambié una jugada vieja que decía otra cosa.' : `Cambié ${cf.length} jugadas viejas que decían otra cosa.`;
    }
    const room = App.makeRoom();
    if (room) rep.note = (rep.note ? rep.note + ' ' : '') + room;
    S.examples.push({ id: S.nextId++, f: d.f.slice(), a, g: d.g });
    S.stats.taught++;
    S.stats.corrections++;
    S.stats.actions[a] = true;
    if (S.stats.taught >= 5) S.flags.ex5 = true;
    S.flags.corregido = true;
    App.markFixed();
    rep.fixed[rep.round + ':' + d.t] = a;
    App.invalidate();
    Snd.ding();
    renderWhy();
    App.wiggle($('#why'), 'bounce');
    App.changed();
  }

  function stopAll() {
    if (R.theater) { R.theater.stop(); R.theater = null; }
    if (R.rep) R.rep.playing = false;
    cancelAnimationFrame(R.raf);
  }
  App.views.ring = {
    render(arg) {
      if (arg && arg.duel) return playDuel(arg.duel);
      if (arg && arg.rec) return playRec(arg.rec, arg);
      if (arg && arg.replay && App.last) return openReplay(App.last);
      stopAll();
      renderLeague();
    },
    leave: stopAll,
  };
  window.addEventListener('resize', () => { if (R.mode === 'repe' && $('#repCv')) drawRep(); });
  void entryCache;
})();
