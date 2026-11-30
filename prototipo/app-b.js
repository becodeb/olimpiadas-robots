  /* ======================= RING / THEATER ======================= */
  const COMMENTS = {
    start: ['¡Arranca el combate! {A} contra {B}.', '¡Suena el silbato! Que gane el cerebro más pillo.', '¡A pelear! Acá nadie maneja: deciden solos.'],
    impact: ['¡Choque de frente! Saltan chispas.', '¡Pum! Qué golpe se dieron.', '¡Encontronazo en el medio del ring!'],
    side: ['¡{X} lo agarró de costado! Eso duele.', '¡Ataque por el costado de {X}! De ahí no se puede empujar para atrás.'],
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
    doubt: ['{X} duda… se nota que nadie le enseñó esto.', 'A {X} le tiembla el cerebro: no sabe qué hacer acá.'],
  };
  function pickLine(key, seed) {
    const arr = COMMENTS[key];
    return arr[Math.abs(seed) % arr.length];
  }
  function lookOf(entry) { return Object.assign({}, entry.look, entry.spec); }

  function Theater(cv, match, o) {
    this.cv = cv;
    this.m = match;
    this.o = o || {};
    this.names = [match.entries[0].name, match.entries[1].name];
    this.looks = [lookOf(match.entries[0]), lookOf(match.entries[1])];
    this.speed = 1;
    this.acc = 0;
    this.hitstop = 0;
    this.slowT = 0;
    this.shake = 0;
    this.sparks = [];
    this.evIdx = 0;
    this.banner = null;
    this.raf = 0;
    this.lastComment = -9;
    this.doubtSaid = [-9, -9];
    this.running = false;
    this.seed = 1;
  }
  Theater.prototype.say = function (txt, force) {
    const now = performance.now() / 1000;
    if (!force && now - this.lastComment < 1.6) return;
    this.lastComment = now;
    if (this.o.onComment) this.o.onComment(txt);
  };
  Theater.prototype.fill = function (s, x) {
    return s.replace('{A}', this.names[0]).replace('{B}', this.names[1]).replace('{X}', this.names[x] || '').replace('{Y}', this.names[1 - x] || '');
  };
  Theater.prototype.start = function () {
    this.running = true;
    this.roundIntro();
    this.last = performance.now();
    const f = (now) => {
      if (!this.running) return;
      this.frame(now);
      this.raf = requestAnimationFrame(f);
    };
    this.raf = requestAnimationFrame(f);
  };
  Theater.prototype.stop = function () {
    this.running = false;
    cancelAnimationFrame(this.raf);
  };
  Theater.prototype.roundIntro = function () {
    const m = this.m;
    this.banner = { text: `Ronda ${m.round + 1}`, sub: m.layout.name, until: performance.now() + 1300, hold: true };
    this.evIdx = 0;
    setTimeout(() => { if (this.running) { Snd.whistle(); this.say(this.fill(pickLine('start', m.round), 0), true); } }, 1100);
  };
  Theater.prototype.spawn = function (x, y, n, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (8 + Math.random() * 30) * (power || 1);
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.3 });
    }
  };
  Theater.prototype.events = function () {
    const m = this.m;
    while (this.evIdx < m.events.length) {
      const e = m.events[this.evIdx++];
      this.seed++;
      if (e.type === 'impact') {
        this.hitstop = Math.min(0.12, 0.04 + e.power * 0.002);
        this.shake = Math.min(14, 4 + e.power * 0.2);
        this.spawn(e.x, e.y, 16, 1 + e.power / 40);
        Snd.thud(e.power);
        Snd.spark();
        if (e.side) this.say(this.fill(pickLine('side', this.seed), e.who));
        else this.say(pickLine('impact', this.seed));
      } else if (e.type === 'grind') {
        this.spawn(e.x, e.y, 5, 0.6);
        Snd.grind();
        if (Math.random() < 0.3) this.say(pickLine('grind', this.seed));
      } else if (e.type === 'lift') {
        Snd.lift();
        this.shake = 6;
        this.say(this.fill(pickLine('lift', this.seed), e.who), true);
      } else if (e.type === 'grab') {
        Snd.grab();
        this.say(this.fill(pickLine('grab', this.seed), e.who), true);
      } else if (e.type === 'burst') {
        Snd.tone(180, 0.3, 'sawtooth', 0.06, 420);
        this.say(this.fill(pickLine('burst', this.seed), e.who));
      } else if (e.type === 'edge') {
        this.slowT = Math.max(this.slowT, 0.5);
        this.say(this.fill(pickLine('edge', this.seed), e.who));
      } else if (e.type === 'fall') {
        this.slowT = 1.0;
        this.shake = 12;
        const b = m.bots[e.who];
        let key = 'fall_' + e.cause;
        if (e.cause === 'solo' && !b.spec.sensores.includes('linea')) key = 'fall_solo_nosensor';
        if (e.cause === 'ole') Snd.ole();
        Snd.fall();
        this.say(this.fill(pickLine(key, this.seed), e.who), true);
        if (this.o.onFunny && (e.cause === 'ole' || e.cause === 'solo')) this.o.onFunny(e, key, this.fill(pickLine(key, 0), e.who));
      } else if (e.type === 'timeout') {
        Snd.whistle();
        this.say(pickLine('timeout', 0), true);
      }
    }
  };
  Theater.prototype.frame = function (now) {
    const m = this.m;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.banner && now < this.banner.until && this.banner.hold) {
      // paused for the banner
    } else if (this.banner && now >= this.banner.until && this.banner.after) {
      const a = this.banner.after;
      this.banner = null;
      a();
    } else if (this.hitstop > 0) {
      this.hitstop -= dt;
    } else if (!m.roundOver) {
      if (this.banner && now >= this.banner.until) this.banner = null;
      const scale = this.speed * (this.slowT > 0 ? 0.3 : 1);
      this.slowT = Math.max(0, this.slowT - dt);
      this.acc += dt * scale;
      let guard = 0;
      while (this.acc >= 1 / 60 && guard++ < 10) {
        m.step(1 / 60);
        this.acc -= 1 / 60;
        if (m.events.length > this.evIdx) { this.events(); if (this.hitstop > 0) break; }
        if (m.roundOver) break;
      }
      // doubt comment
      m.bots.forEach((b, i) => {
        if (b.conf < 0.35 && m.t - this.doubtSaid[i] > 6 && m.t > 2 && b.feats) {
          this.doubtSaid[i] = m.t;
          this.say(this.fill(pickLine('doubt', this.seed++), i));
        }
      });
      if (m.roundOver) {
        const w = m.result.winner;
        this.banner = {
          text: w < 0 ? 'Ronda empatada' : `¡Ronda para ${this.names[w]}!`,
          sub: m.result.cause === 'tiempo' ? 'Se acabó el tiempo' : '',
          until: now + 1700, hold: false,
          after: () => {
            if (m.over) { if (this.o.onEnd) this.o.onEnd(); }
            else { m.nextRound(); this.roundIntro(); }
          },
        };
        if (this.o.onRound) this.o.onRound(w);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 30);
    this.sparks.forEach((s) => { s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.9; s.vy *= 0.9; s.life -= dt; });
    this.sparks = this.sparks.filter((s) => s.life > 0);
    this.draw();
    if (this.o.onHud) this.o.onHud(m);
  };
  Theater.prototype.botsView = function () {
    const m = this.m;
    return m.bots.map((b, i) => ({
      look: this.looks[i], x: b.x, y: b.y, h: b.h, fallT: b.fallT, lift: b.liftT > 0, grab: m.bots[1 - i].grabT > 0,
      action: b.feats ? b.action : null, conf: b.conf, tool: b.spec.herramienta, name: this.names[i], me: i === 0 && !this.o.neutral,
      mood: b.out ? 'ko' : b.conf < 0.4 && b.feats ? 'doubt' : b.action === 'empujar' || b.action === 'herramienta' ? 'angry' : 'neutral',
    }));
  };
  Theater.prototype.draw = function () {
    drawArena(this.cv, this.botsView(), { shake: this.shake, sparks: this.sparks, banner: this.banner, big: this.o.big });
  };

  function drawArena(cv, bots, fx) {
    const fc = fitCanvas(cv);
    if (!fc) return;
    const { ctx, w, h } = fc;
    fx = fx || {};
    ctx.clearRect(0, 0, w, h);
    const R = Math.min(w, h) * 0.44, k = R / C.RING_R;
    const cx = w / 2, cy = h / 2;
    ctx.save();
    if (fx.shake > 0.3) ctx.translate((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake);
    let danger = 0;
    bots.forEach((b) => {
      const r = Math.hypot(b.x, b.y);
      if (r > C.RING_R - 8 && !b.fallT) danger = Math.max(danger, Math.min(0.7, ((r - (C.RING_R - 8)) / 8) * 0.7));
    });
    D.drawRing(ctx, cx, cy, R, { danger });
    bots.forEach((b) => {
      const fall = Math.min(1, (b.fallT || 0) / 0.9);
      D.drawRobot(ctx, b.look, cx + b.x * k, cy + b.y * k, b.h + fall * 2.4, k * 0.9, {
        scale: 1 - fall * 0.65, alpha: 1 - fall * 0.85, lift: b.lift, grab: b.grab, mood: b.mood, noShadow: fall > 0.15,
      });
    });
    (fx.sparks || []).forEach((s) => {
      ctx.strokeStyle = s.life > 0.3 ? '#FFFFFF' : '#FFC21A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + s.x * k, cy + s.y * k);
      ctx.lineTo(cx + (s.x - s.vx * 0.04) * k, cy + (s.y - s.vy * 0.04) * k);
      ctx.stroke();
    });
    const fs = Math.max(12, Math.min(fx.big ? 26 : 18, R * 0.085));
    const placed = [];
    bots.forEach((b) => {
      if (b.fallT || !b.action) return;
      const A = C.ACT[b.action];
      const q = b.conf < 0.4;
      const txt = `${q ? '¿' : ''}${C.actionLabel(b.action, b.tool)}${q ? '?' : '!'} ${pct(b.conf)} %`;
      ctx.font = `800 ${fs}px "Baloo 2", sans-serif`;
      const tw = ctx.measureText(txt).width + fs * 0.9, th = fs * 1.45;
      const x = cx + b.x * k, y = cy + b.y * k - 15 * k - th / 2;
      const bx = Math.min(w - tw - 4, Math.max(4, x - tw / 2));
      let by = Math.max(4, y - th / 2);
      placed.forEach((p) => {
        if (bx < p.x + p.w && bx + tw > p.x && by < p.y + p.h && by + th > p.y) by = p.y - th - 6;
      });
      if (by < 4) by = Math.max(by, placed.length ? placed[0].y + placed[0].h + 6 : 4);
      placed.push({ x: bx, y: by, w: tw, h: th });
      const tipY = Math.min(by + th + 8, cy + b.y * k - 9 * k);
      D.rr(ctx, bx, by, tw, th, th / 2);
      ctx.fillStyle = A.color;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 6, by + th);
      ctx.lineTo(x, Math.max(by + th + 8, tipY));
      ctx.lineTo(x + 6, by + th);
      ctx.fillStyle = A.color;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = A.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx + tw / 2, by + th / 2 + 1);
      // name tag
      ctx.font = `700 ${fs * 0.75}px "Atkinson Hyperlegible", sans-serif`;
      const nt = b.name + (b.me ? ' (vos)' : '');
      const nw = ctx.measureText(nt).width + 10;
      const ny = cy + b.y * k + 13 * k;
      D.rr(ctx, x - nw / 2, ny, nw, fs * 1.05, 6);
      ctx.fillStyle = b.me ? '#FFC21A' : '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = D.INK;
      ctx.fillText(nt, x, ny + fs * 0.55);
    });
    ctx.restore();
    if (fx.banner) {
      const bf = Math.max(24, Math.min(54, w * 0.06));
      ctx.font = `800 ${bf}px "Baloo 2", sans-serif`;
      const tw = ctx.measureText(fx.banner.text).width + bf * 1.4;
      const th = fx.banner.sub ? bf * 2.1 : bf * 1.5;
      D.rr(ctx, w / 2 - tw / 2, h / 2 - th / 2, tw, th, 18);
      ctx.fillStyle = '#FFC21A';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
      ctx.fillStyle = D.INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fx.banner.text, w / 2, h / 2 - (fx.banner.sub ? bf * 0.3 : 0) + 2);
      if (fx.banner.sub) {
        ctx.font = `700 ${bf * 0.45}px "Atkinson Hyperlegible", sans-serif`;
        ctx.fillText(fx.banner.sub, w / 2, h / 2 + bf * 0.55);
      }
    }
  }

  /* ======================= SUMO VIEW ======================= */
  const OPPONENTS = [C.SPARRING, ...C.RIVALS];
  const SU = { mode: 'liga', theater: null, match: null, oppId: null, rep: null, sig: null };
  let rivalTable = null;
  function rivalVsRival() {
    if (rivalTable) return rivalTable;
    const E = C.RIVALS.map((r) => Object.assign(C.rivalEntry(r), {}));
    const pts = {};
    C.RIVALS.forEach((r) => (pts[r.id] = { w: 0, d: 0, l: 0 }));
    for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
      const m = C.runDuel(E[i], E[j]);
      const a = C.RIVALS[i].id, b = C.RIVALS[j].id;
      if (m.winner === 0) { pts[a].w++; pts[b].l++; }
      else if (m.winner === 1) { pts[b].w++; pts[a].l++; }
      else { pts[a].d++; pts[b].d++; }
    }
    rivalTable = pts;
    return pts;
  }
  function bestResult(id) {
    const r = S.league[id];
    if (!r || !r.attempts.length) return null;
    return Math.max(...r.attempts.map((a) => a.w));
  }
  function standings() {
    const rv = rivalVsRival();
    const rows = C.RIVALS.map((r) => ({ id: r.id, name: r.name, color: r.look.body, w: rv[r.id].w, d: rv[r.id].d, l: rv[r.id].l, played: 3 }));
    const me = { id: 'me', name: S.robot.name, color: S.robot.body, w: 0, d: 0, l: 0, played: 0, me: true };
    C.RIVALS.forEach((r) => {
      const b = bestResult(r.id);
      const row = rows.find((x) => x.id === r.id);
      if (b === null) return;
      me.played++;
      row.played++;
      if (b === 1) { me.w++; row.l++; } else if (b === 0) { me.d++; row.d++; } else { me.l++; row.w++; }
    });
    rows.push(me);
    rows.forEach((r) => (r.pts = r.w * 3 + r.d));
    rows.sort((a, b) => b.pts - a.pts || b.w - a.w || (a.me ? -1 : 1));
    return rows;
  }
  function resDot(w) { return `<span class="res ${w === 1 ? 'w' : w === -1 ? 'l' : 'd'}">${w === 1 ? 'G' : w === -1 ? 'P' : 'E'}</span>`; }
  function sigNow() { return JSON.stringify([S.robot.traccion, S.robot.herramienta, S.robot.bateria, S.robot.sensores, S.examples.map((e) => [e.id, e.a])]); }

  renderers.sumo = function (arg) {
    if (arg && arg.duel) return startDuel(arg.duel);
    if (SU.mode === 'repe' && SU.rep) return renderReplay();
    SU.mode = 'liga';
    renderLeague();
  };
  leavers.sumo = function () {
    if (SU.theater) { SU.theater.stop(); SU.theater = null; }
    if (SU.rep) SU.rep.playing = false;
    if (SU.mode === 'duelo') SU.mode = 'liga';
  };

  function renderLeague() {
    const rows = standings();
    const tdone = C.RIVALS.filter((r) => bestResult(r.id) !== null).length;
    $('#v-sumo').innerHTML = `
      <div class="league-head">
        <div class="panel stack">
          <span class="kicker">Prueba 1 · Sumo</span>
          <h2 style="font-size:36px">Liga de sumo</h2>
          <p>Gana el que saca al otro del ring (el borde blanco). Cada duelo es al mejor de 3 rondas de ${C.ROUND_TIME} segundos. Si se acaba el tiempo, gana el que quedó más cerca del centro.</p>
          <p class="small muted">Antes de cada duelo mirá la ficha del rival: su personalidad y qué hace en cada situación. Después entrená a tu robot para ganarle. Si no cambiás nada, el resultado se repite: no es suerte.</p>
          <div class="row">${S.examples.length ? '' : '<span class="chip" style="background:var(--gold-soft)">Primero enseñale algo en el Laboratorio</span>'}<span class="chip">${tdone} de ${C.RIVALS.length} rivales enfrentados</span></div>
        </div>
        <div class="panel">
          <h3>Tabla</h3>
          <table class="standings"><thead><tr><th>#</th><th>Robot</th><th>G</th><th>E</th><th>P</th><th>Pts</th></tr></thead><tbody>
          ${rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td class="num">${i + 1}</td><td><span class="dot" style="background:${r.color}"></span>${esc(r.name)}</td><td class="num">${r.w}</td><td class="num">${r.d}</td><td class="num">${r.l}</td><td class="num">${r.pts}</td></tr>`).join('')}
          </tbody></table>
        </div>
      </div>
      <div class="rivals">
        ${OPPONENTS.map((r) => {
          const rm = C.trainModel(r.examples, r.spec.sensores);
          const per = C.personality(rm, r.spec.herramienta);
          const ts = topStyle(per);
          const tend = r.id === 'chispa' ? [] : C.tendencies(rm, r.spec.herramienta);
          const att = (S.league[r.id] && S.league[r.id].attempts) || [];
          return `<div class="panel rival">
            <div class="row"><h3 class="grow" style="font-size:26px">${esc(r.name)}</h3>${r.id === 'chispa' ? '<span class="chip">Práctica</span>' : `<span class="chip" style="background:${C.STYLES[ts].color};color:${ts === 'torero' ? 'var(--ink)' : '#fff'}">${pct(per[ts])} % ${C.STYLES[ts].name.toLowerCase()}</span>`}</div>
            <canvas data-rival="${r.id}"></canvas>
            <p class="small">${esc(r.intro)}</p>
            ${r.id === 'chispa' ? '' : personaBar(per)}
            <div class="small"><b>Piezas:</b> ${C.findPart('traccion', r.spec.traccion).name}, ${C.findPart('herramienta', r.spec.herramienta).name.toLowerCase()}, ${C.findPart('bateria', r.spec.bateria).name.toLowerCase()}.</div>
            <div class="small"><b>Sensores:</b> ${r.spec.sensores.length ? r.spec.sensores.map(sensorName).join(', ') : 'ninguno'}</div>
            ${tend.length ? `<div class="tend"><b class="small">Datos del scout</b>${tend.filter((t) => t.action).map((t) => `<span>${t.text[0].toUpperCase() + t.text.slice(1)}: ${actChip(t.action, r.spec.herramienta)} <span class="muted num">${pct(t.share)} %</span></span>`).join('')}</div>` : ''}
            <div class="row"><span class="small grow">${att.length ? `Tus duelos: <span class="rec">${att.slice(-6).map((a) => resDot(a.w)).join('')}</span>` : 'Todavía no lo enfrentaste'}</span>
            <button class="btn ${r.id === 'chispa' ? '' : 'primary'}" data-duel="${r.id}" ${S.examples.length ? '' : 'disabled'}>Desafiar</button></div>
          </div>`;
        }).join('')}
      </div>`;
    $$('canvas[data-rival]').forEach((cv) => {
      const r = OPPONENTS.find((x) => x.id === cv.dataset.rival);
      D.portrait(cv, Object.assign({}, r.look, r.spec), { fit: 30, heading: Math.PI });
    });
    $$('[data-duel]').forEach((b) => b.addEventListener('click', () => startDuel(b.dataset.duel)));
  }

  function startDuel(id) {
    if (!S.examples.length) { toast('Primero enseñale algo a tu robot en el Laboratorio.'); return go('lab'); }
    const r = OPPONENTS.find((x) => x.id === id);
    SU.oppId = id;
    SU.mode = 'duelo';
    const me = { spec: JSON.parse(JSON.stringify(S.robot)), model: C.trainModel(S.examples.slice(), S.robot.sensores), name: S.robot.name, look: Object.assign({}, S.robot) };
    const opp = C.rivalEntry(r);
    SU.match = new C.Match(me, opp);
    SU.sig = sigNow();
    SU.funnyThis = [];
    $('#v-sumo').innerHTML = `
      <div class="duel">
        <div class="panel arena" id="arenaWrap"><canvas id="ringCv" aria-label="Ring de sumo"></canvas></div>
        <div class="stack">
          <div class="panel stack">
            <div class="scoreboard">
              <div class="side"><canvas id="sbA" width="44" height="44" style="width:44px;height:44px"></canvas><div style="min-width:0"><div class="nm">${esc(me.name)}</div><div class="pips" id="pipsA"><i></i><i></i></div></div></div>
              <div class="clock num" id="clock">${C.ROUND_TIME}</div>
              <div class="side b"><div style="min-width:0"><div class="nm">${esc(r.name)}</div><div class="pips" id="pipsB" style="justify-content:flex-end"><i></i><i></i></div></div><canvas id="sbB" width="44" height="44" style="width:44px;height:44px"></canvas></div>
            </div>
            <div class="row small" style="justify-content:space-between"><span>Batería <span class="batt"><i id="batA"></i></span></span><span>Batería <span class="batt"><i id="batB"></i></span></span></div>
          </div>
          <div class="panel stack think">
            <h3>Qué piensa tu robot</h3>
            <div id="thinkNow" class="small muted">Esperando el silbato…</div>
          </div>
          <div class="panel commentary"><span class="mic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1D1A39" stroke-width="2.6" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span><div><div class="tiny muted">Comentarista</div><p id="comment">Preparados…</p></div></div>
          <div class="row">
            <div class="toggle" role="group" aria-label="Velocidad"><button aria-pressed="true" data-speed="1">Normal</button><button aria-pressed="false" data-speed="2">Rápido ×2</button></div>
            <button class="btn small" id="abandon">Volver a la liga</button>
          </div>
        </div>
      </div>`;
    D.portrait($('#sbA'), S.robot, { fit: 26 });
    D.portrait($('#sbB'), Object.assign({}, r.look, r.spec), { fit: 26 });
    const th = new Theater($('#ringCv'), SU.match, {
      onComment: (t) => { const el = $('#comment'); if (el) { el.textContent = t; el.classList.remove('bounce'); void el.offsetWidth; el.classList.add('bounce'); } },
      onHud: hudDuel,
      onFunny: (e, key, text) => SU.funnyThis.push({ text, who: e.who, round: SU.match.round }),
      onEnd: finishDuel,
    });
    SU.theater = th;
    th.start();
    $$('[data-speed]').forEach((b) => b.addEventListener('click', () => {
      th.speed = +b.dataset.speed;
      $$('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    }));
    $('#abandon').addEventListener('click', () => { th.stop(); SU.theater = null; SU.mode = 'liga'; renderLeague(); });
  }
  let lastThink = '';
  function hudDuel(m) {
    const clock = $('#clock');
    if (!clock) return;
    clock.textContent = Math.max(0, Math.ceil(C.ROUND_TIME - m.t));
    $$('#pipsA i').forEach((p, i) => p.classList.toggle('on', m.wins[0] > i));
    $$('#pipsB i').forEach((p, i) => p.classList.toggle('on', m.wins[1] > i));
    $('#batA').style.width = pct(m.bots[0].bat) + '%';
    $('#batB').style.width = pct(m.bots[1].bat) + '%';
    const b = m.bots[0];
    if (!b.feats) return;
    const nb = b.nb[0];
    const key = b.action + pct(b.conf) + (nb ? nb.id : '');
    if (key === lastThink) return;
    lastThink = key;
    $('#thinkNow').innerHTML = `<div class="row">${actChip(b.action, b.spec.herramienta)} ${confBar(b.conf, C.ACT[b.action].color)}</div>
      <div class="small" style="margin-top:6px">${nb ? `Porque se parece a tu ejemplo <b>#${nb.id}</b> (${C.similarity(nb.d)} % parecido), donde le dijiste «${esc(C.actionLabel(nb.a, b.spec.herramienta))}».` : ''}</div>`;
  }
  function finishDuel() {
    const m = SU.match;
    const th = SU.theater;
    if (th) { th.stop(); SU.theater = null; }
    const w = m.winner === 0 ? 1 : m.winner === 1 ? -1 : 0;
    const rec = (S.league[SU.oppId] = S.league[SU.oppId] || { attempts: [] });
    const prev = rec.attempts[rec.attempts.length - 1];
    const same = prev && prev.sig === SU.sig;
    rec.attempts.push({ w, score: m.wins.slice(), sig: SU.sig, n: S.examples.length });
    S.history.push({ opp: SU.oppId, w, n: S.examples.length });
    (SU.funnyThis || []).forEach((f) => S.funny.push(Object.assign({ opp: SU.oppId }, f)));
    save();
    if (w === 1) Snd.fanfare(); else Snd.sad();
    const opp = OPPONENTS.find((x) => x.id === SU.oppId);
    const why = m.rounds.map((r, i) => {
      const who = r.winner === 0 ? S.robot.name : r.winner === 1 ? opp.name : 'nadie';
      const how = r.cause === 'tiempo' ? 'por tiempo (más cerca del centro)' : r.cause === 'ole' ? 'con un olé' : r.cause === 'solo' ? 'porque el otro se cayó solo' : 'sacándolo del ring';
      return `<li>Ronda ${i + 1} (${r.layout.toLowerCase()}): ${r.winner < 0 ? 'empate' : `ganó ${esc(who)} ${how}`}</li>`;
    }).join('');
    const wrap = $('#arenaWrap');
    const card = document.createElement('div');
    card.className = 'overlay-card';
    card.innerHTML = `<div class="panel">
      <h2 class="result-title">${w === 1 ? '¡Ganaste!' : w === -1 ? 'Perdiste' : 'Empate'}</h2>
      <div class="clock num">${m.wins[0]} – ${m.wins[1]}</div>
      <ul class="small" style="text-align:left;margin:0;padding-left:18px">${why}</ul>
      ${same ? '<p class="small" style="background:var(--gold-soft);border:2px solid var(--ink);border-radius:10px;padding:6px 10px">Mismo robot, mismo cerebro, mismo rival: mismo resultado. No es suerte. Para cambiarlo, cambiá sus ejemplos.</p>' : ''}
      <p class="small muted">${w === 1 ? 'Mirá la repetición para ver qué funcionó.' : 'En la repetición podés ver por qué tu robot hizo cada cosa y corregirlo.'}</p>
      <div class="row" style="justify-content:center">
        <button class="btn primary" id="toReplay">Ver la repetición</button>
        <button class="btn" id="again">Revancha</button>
        <button class="btn" id="toLeague">Liga</button>
      </div></div>`;
    wrap.appendChild(card);
    $('#toReplay').addEventListener('click', () => openReplay());
    $('#again').addEventListener('click', () => startDuel(SU.oppId));
    $('#toLeague').addEventListener('click', () => { SU.mode = 'liga'; renderLeague(); });
    Tut.emit('duel-finished');
  }

  /* ---------- replay ---------- */
  function openReplay() {
    const m = SU.match;
    let round = m.rounds.findIndex((r) => r.winner === 1);
    if (round < 0) round = 0;
    SU.rep = { round, t: 0, playing: false, sel: null, fixed: {} };
    SU.mode = 'repe';
    autoSelect();
    renderReplay();
    Tut.emit('replay-open');
  }
  function autoSelect() {
    const r = SU.match.rounds[SU.rep.round];
    const mine = r.decisions.filter((d) => d.who === 0);
    const fall = r.events.find((e) => e.type === 'fall' && e.who === 0);
    let d = null;
    if (fall) d = mine.filter((x) => x.t <= fall.t - 0.3).pop();
    if (!d) d = mine.slice().sort((a, b) => a.conf - b.conf)[0];
    SU.rep.sel = d || null;
    SU.rep.t = d ? d.t : 0;
  }
  function frameAt(frames, t) {
    let lo = 0, hi = frames.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (frames[mid][0] <= t) lo = mid; else hi = mid - 1;
    }
    return frames[lo];
  }
  function replayBots(r, t) {
    const f = frameAt(r.frames, t);
    const m = SU.match;
    const lookA = lookOf(m.entries[0]), lookB = lookOf(m.entries[1]);
    const dA = r.decisions.filter((d) => d.who === 0 && d.t <= t).pop();
    const dB = r.decisions.filter((d) => d.who === 1 && d.t <= t).pop();
    return [
      { look: lookA, x: f[1], y: f[2], h: f[3], fallT: f[9], lift: f[7] & 1, grab: f[8] & 2, action: dA && dA.action, conf: dA ? dA.conf : 0, tool: m.entries[0].spec.herramienta, name: m.entries[0].name, me: true, mood: f[9] ? 'ko' : dA && dA.conf < 0.4 ? 'doubt' : 'neutral' },
      { look: lookB, x: f[4], y: f[5], h: f[6], fallT: f[10], lift: f[8] & 1, grab: f[7] & 2, action: dB && dB.action, conf: dB ? dB.conf : 0, tool: m.entries[1].spec.herramienta, name: m.entries[1].name, mood: f[10] ? 'ko' : 'neutral' },
    ];
  }
  const EV_LABEL = { impact: 'choque', lift: 'pala', grab: 'pinza', burst: 'embestida', fall: '¡afuera!', timeout: 'tiempo' };
  function renderReplay() {
    const m = SU.match, rep = SU.rep;
    const r = m.rounds[rep.round];
    const tool = m.entries[0].spec.herramienta;
    const T = r.t || C.ROUND_TIME;
    const mine = r.decisions.filter((d) => d.who === 0);
    const segs = mine.map((d, i) => {
      const t2 = i + 1 < mine.length ? mine[i + 1].t : T;
      return `<div class="seg ${d.conf < 0.5 ? 'doubt' : ''}" style="left:${(d.t / T) * 100}%;width:${((t2 - d.t) / T) * 100 + 0.2}%;background:${C.ACT[d.action].color}"></div>`;
    }).join('');
    const marks = r.events.filter((e) => EV_LABEL[e.type] && (e.type !== 'impact' || e.power > 15)).map((e) => `<span class="mk" style="left:${Math.min(96, Math.max(4, (e.t / T) * 100))}%">${EV_LABEL[e.type]}</span>`).join('');
    const d = rep.sel;
    let detail = '<p class="muted">Tocá un momento en la línea de tiempo.</p>';
    if (d) {
      const em = model();
      const visMask = C.visibleMask(m.entries[0].spec.sensores);
      const nbCards = d.nb.map((nb) => {
        const e = S.examples.find((x) => x.id === nb.id);
        return `<div class="ex-card"><div class="top"><span>#${nb.id}</span><span class="num">${C.similarity(nb.d)} %</span></div>${e && e.g ? `<canvas data-rex="${nb.id}"></canvas>` : '<span class="tiny muted">(ya lo borraste)</span>'}${actChip(nb.a, tool)}</div>`;
      }).join('');
      const fixed = rep.fixed[rep.round + ':' + d.t];
      detail = `
        <div class="row"><span class="kicker grow">Segundo ${d.t.toFixed(1).replace('.', ',')}</span></div>
        <div class="row">Tu robot decidió ${actChip(d.action, tool)} ${confBar(d.conf, C.ACT[d.action].color)}</div>
        ${d.conf < 0.5 ? '<p class="small"><b>Estaba dudando:</b> no tenía ningún ejemplo muy parecido a esta situación.</p>' : ''}
        <div><div class="small" style="font-weight:700;margin-bottom:4px">Lo que vio</div><div class="vars">${C.FEATURES.map((F, i) => visMask[i] ? `<div class="var"><span class="lbl">${F.label}</span><span class="val">${esc(featValue(i, d.f[i]))}</span></div>` : '').join('')}</div></div>
        <div><div class="small" style="font-weight:700;margin-bottom:4px">Se basó en estos ejemplos tuyos</div><div class="basis">${nbCards}</div></div>
        <div class="stack" style="gap:6px">
          <b>${fixed ? `✓ Le enseñaste: ${esc(C.actionLabel(fixed, tool))}` : '¿Qué tendría que haber hecho?'}</b>
          ${fixed ? '<p class="small muted">Ya es un ejemplo nuevo. Seguí mirando o probá la revancha.</p>' : `<div class="fixes">${C.ACTIONS.map((A) => `<button data-fix="${A.id}" style="background:${A.color};color:${A.ink}" ${S.examples.length >= C.BUDGET ? 'disabled' : ''}>${D.actionIcon(A.id, tool, 16)}${esc(C.actionLabel(A.id, tool))}</button>`).join('')}</div>
          ${S.examples.length >= C.BUDGET ? '<p class="small">Ya tenés 25 ejemplos: borrá alguno en el Laboratorio para agregar este.</p>' : '<p class="small muted">Se agrega como ejemplo nuevo con todo lo que vio en ese momento.</p>'}`}
        </div>`;
      void em;
    }
    $('#v-sumo').innerHTML = `
      <div class="duel">
        <div class="panel stack">
          <div class="row"><h2 class="grow">Repetición</h2>
            <div class="rounds">${m.rounds.map((x, i) => `<button class="btn small ${i === rep.round ? 'dark' : ''}" data-round="${i}">Ronda ${i + 1} ${x.winner === 0 ? '✓' : x.winner === 1 ? '✗' : '='}</button>`).join('')}</div></div>
          <div class="arena" style="padding:0"><canvas id="repCv" aria-label="Repetición del duelo"></canvas></div>
          <div class="row"><button class="btn small" id="repPlay">${rep.playing ? 'Pausa' : 'Reproducir'}</button><span class="small muted grow">Cada color es lo que decidió tu robot. Las rayas marcan cuando dudaba.</span></div>
          <div class="timeline" id="tl">${segs}${marks}<div class="head" id="tlHead" style="left:${(rep.t / T) * 100}%"></div></div>
          <div class="row"><button class="btn small" id="repBack">Liga</button><button class="btn small" id="repLab">Al laboratorio</button><button class="btn small primary" id="repAgain">Revancha</button></div>
        </div>
        <div class="panel why" id="whyPanel">${detail}</div>
      </div>`;
    drawArena($('#repCv'), replayBots(r, rep.t));
    $$('canvas[data-rex]').forEach((cv) => {
      const e = S.examples.find((x) => x.id === +cv.dataset.rex);
      if (e && e.g) drawSituation(cv, e.g, e.f, S.robot);
    });
    $$('[data-round]').forEach((b) => b.addEventListener('click', () => { rep.round = +b.dataset.round; rep.playing = false; autoSelect(); renderReplay(); }));
    const tl = $('#tl');
    const seek = (ev) => {
      const rc = tl.getBoundingClientRect();
      const t = Math.max(0, Math.min(T, ((ev.clientX - rc.left) / rc.width) * T));
      rep.t = t;
      rep.playing = false;
      rep.sel = mine.filter((x) => x.t <= t).pop() || mine[0] || null;
      renderReplay();
      Tut.emit('replay-moment');
    };
    tl.addEventListener('pointerdown', seek);
    $('#repPlay').addEventListener('click', () => {
      rep.playing = !rep.playing;
      if (rep.playing) {
        if (rep.t >= T - 0.05) rep.t = 0;
        let last = performance.now();
        const step = (now) => {
          if (!rep.playing || current !== 'sumo' || SU.mode !== 'repe') return;
          rep.t = Math.min(T, rep.t + (now - last) / 1000);
          last = now;
          const cv = $('#repCv');
          if (!cv) return;
          drawArena(cv, replayBots(r, rep.t));
          const hd = $('#tlHead');
          if (hd) hd.style.left = (rep.t / T) * 100 + '%';
          if (rep.t >= T) { rep.playing = false; rep.sel = mine.filter((x) => x.t <= rep.t).pop() || null; renderReplay(); return; }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
      $('#repPlay').textContent = rep.playing ? 'Pausa' : 'Reproducir';
    });
    $('#repBack').addEventListener('click', () => { SU.mode = 'liga'; renderLeague(); });
    $('#repLab').addEventListener('click', () => go('lab'));
    $('#repAgain').addEventListener('click', () => startDuel(SU.oppId));
    $$('[data-fix]').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.fix;
      const sel = rep.sel;
      const mm = model();
      const cf = mm.conflicts(sel.f, a);
      let note = '';
      if (cf.length) {
        S.examples = S.examples.filter((e) => !cf.some((c) => c.id === e.id));
        note = ` Reemplacé ${cf.map((c) => '#' + c.id).join(', ')}, que decía lo contrario.`;
      }
      const e = { id: S.nextId++, f: sel.f.slice(), a, g: sel.g, src: 'repe' };
      S.examples.push(e);
      invalidate();
      save();
      Snd.ding();
      rep.fixed[rep.round + ':' + sel.t] = a;
      toast(`Ejemplo #${e.id} agregado: «${C.actionLabel(a, tool)}».${note} Probá la revancha.`, 3600);
      renderNav();
      renderReplay();
      Tut.emit('correction');
    }));
  }

  /* ======================= PROJECTOR ======================= */
  const CLASS_NAMES = ['Mate Cocido', 'Tornillo', 'La Tostadora', 'Sr. Pistón', 'Turbina', 'Bichito', 'Panqueque', 'Rayo Lento', 'Mostaza', 'Ñoqui', 'Capitán Cable', 'Pochoclo', 'Turrón', 'Galletita', 'Volcán', 'Lechuza', 'Bolita', 'Morrón', 'Zapallito', 'Fideo', 'Brújula', 'Medialuna', 'Chispita'];
  const PJ = { theater: null, bet: null, amt: 25, result: null, table: null };
  function classTable() {
    const rng = C.rngFrom(612);
    const cols = ['#E8392B', '#2F6FED', '#FFC21A', '#19A55A', '#8257E6', '#F0509A', '#FF8A3D', '#3A3552'];
    const rows = CLASS_NAMES.map((n, i) => {
      const tpl = C.RIVALS[i % 4];
      const w = Math.floor(rng() * 4.2), d = Math.floor(rng() * (4.5 - w));
      return { name: n, color: cols[i % cols.length], tpl, w, d, style: tpl.style };
    });
    let mw = 0, md = 0;
    C.RIVALS.forEach((r) => { const b = bestResult(r.id); if (b === 1) mw++; else if (b === 0) md++; });
    const me = { name: S.robot.name, color: S.robot.body, me: true, w: mw, d: md, style: topStyle(C.personality(model(), S.robot.herramienta)) || 'muralla' };
    rows.push(me);
    rows.forEach((r) => (r.pts = r.w * 3 + r.d));
    rows.sort((a, b) => b.pts - a.pts || (a.me ? -1 : b.me ? 1 : 0));
    return rows;
  }
  function entryOfRow(r) {
    if (r.me) return { spec: JSON.parse(JSON.stringify(S.robot)), model: C.trainModel(S.examples.slice(), S.robot.sensores), name: r.name, look: Object.assign({}, S.robot) };
    const e = C.rivalEntry(r.tpl);
    e.name = r.name;
    e.look = Object.assign({}, r.tpl.look, { body: r.color });
    return e;
  }
  renderers.proyector = function () {
    const rows = classTable();
    PJ.table = rows;
    const A = rows[0], B = rows[1];
    const share = Math.max(22, Math.min(78, 50 + (A.pts - B.pts) * 5 + (A.me ? -6 : 0)));
    PJ.share = share;
    PJ.result = null;
    PJ.bet = null;
    $('#v-proyector').innerHTML = `
      <div class="proj big">
        <div class="stack">
          <div class="row"><h2 class="grow">Final en vivo</h2><span class="chip" style="background:var(--ink);color:#fff">Modo proyector</span><button class="btn small" id="fsBtn">Pantalla completa</button></div>
          <div class="proj-note"><b>¿Se cortó el proyector?</b> No pasa nada: cada compu muestra esta misma final en la pestaña «Proyector».</div>
          <div class="panel arena" id="pjArena"><canvas id="pjCv" aria-label="Final en vivo"></canvas></div>
          <div class="panel commentary"><span class="mic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1D1A39" stroke-width="2.6" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span><div><div class="tiny muted">Comentarista</div><p id="pjComment" style="font-size:24px">${esc(A.name)} contra ${esc(B.name)}. ¡Hagan sus predicciones!</p></div></div>
        </div>
        <div class="stack">
          <div class="panel bets">
            <h3>Predicciones de la clase</h3>
            <p class="small muted">Los que miran apuestan puntos de analista. Si acertás, ganás más cuanto menos gente haya elegido a ese robot.</p>
            <div class="betbar"><div style="flex:${share};background:${A.color === '#FFC21A' ? '#C99400' : A.color}">${esc(A.name)} ${share} %</div><div style="flex:${100 - share};background:${B.color === '#FFC21A' ? '#C99400' : B.color};justify-content:flex-end">${100 - share} % ${esc(B.name)}</div></div>
            <div class="row"><span class="grow"><b>Tus puntos de analista:</b> <span class="num" id="pjPts">${S.analyst}</span></span>
              <div class="toggle" role="group" aria-label="Cuánto apostar">${[10, 25, 50].map((v) => `<button aria-pressed="${PJ.amt === v}" data-amt="${v}">${v}</button>`).join('')}</div></div>
            <div class="row"><button class="btn small" data-bet="0">Apuesto a ${esc(A.name)}</button><button class="btn small" data-bet="1">Apuesto a ${esc(B.name)}</button></div>
            <div id="pjBetMsg" class="small"></div>
            <button class="btn primary big" id="pjStart">Arrancar la final</button>
          </div>
          <div class="panel">
            <h3>Tabla de la clase <span class="tiny muted">(simulada)</span></h3>
            <div class="proj-table"><table class="standings"><thead><tr><th>#</th><th>Robot</th><th>Estilo</th><th>Pts</th></tr></thead><tbody>
            ${rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td class="num">${i + 1}</td><td><span class="dot" style="background:${r.color}"></span>${esc(r.name)}${r.me ? ' (vos)' : ''}</td><td class="small">${C.STYLES[r.style].name}</td><td class="num">${r.pts}</td></tr>`).join('')}
            </tbody></table></div>
          </div>
        </div>
      </div>`;
    const m0 = new C.Match(entryOfRow(A), entryOfRow(B));
    drawArena($('#pjCv'), [
      { look: lookOf(m0.entries[0]), x: m0.bots[0].x, y: m0.bots[0].y, h: m0.bots[0].h, name: A.name },
      { look: lookOf(m0.entries[1]), x: m0.bots[1].x, y: m0.bots[1].y, h: m0.bots[1].h, name: B.name },
    ], { banner: { text: 'Final', sub: `${A.name} contra ${B.name}` }, big: true });
    $$('[data-amt]').forEach((b) => b.addEventListener('click', () => { PJ.amt = +b.dataset.amt; $$('[data-amt]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }));
    $$('[data-bet]').forEach((b) => b.addEventListener('click', () => {
      if (PJ.theater) return;
      if (S.analyst < PJ.amt) { toast('No te alcanzan los puntos para esa apuesta.'); return; }
      PJ.bet = +b.dataset.bet;
      Snd.click();
      $('#pjBetMsg').innerHTML = `Apostaste <b>${PJ.amt}</b> puntos a <b>${esc(PJ.bet === 0 ? A.name : B.name)}</b>.`;
    }));
    $('#fsBtn').addEventListener('click', () => {
      const el = $('#v-proyector');
      if (el.requestFullscreen) el.requestFullscreen().catch(() => toast('Este navegador no deja usar pantalla completa acá.'));
      else toast('Este navegador no deja usar pantalla completa acá.');
    });
    $('#pjStart').addEventListener('click', () => {
      if (PJ.theater) return;
      $('#pjStart').disabled = true;
      const m = new C.Match(entryOfRow(A), entryOfRow(B));
      const th = new Theater($('#pjCv'), m, {
        big: true, neutral: true,
        onComment: (t) => { const el = $('#pjComment'); if (el) el.textContent = t; },
        onEnd: () => {
          th.stop();
          PJ.theater = null;
          const w = m.winner;
          let msg = w < 0 ? '¡Empate en la final!' : `¡${esc(w === 0 ? A.name : B.name)} es campeón de la clase!`;
          if (PJ.bet !== null) {
            if (w === PJ.bet) {
              const odds = 100 / (PJ.bet === 0 ? share : 100 - share);
              const win = Math.round(PJ.amt * (odds - 1));
              S.analyst += win;
              msg += ` Acertaste: ganás ${win} puntos de analista.`;
            } else if (w >= 0) {
              S.analyst -= PJ.amt;
              msg += ` No acertaste: perdés ${PJ.amt} puntos.`;
            }
            save();
          }
          Snd.fanfare();
          $('#pjPts').textContent = S.analyst;
          $('#pjBetMsg').innerHTML = msg;
          const card = document.createElement('div');
          card.className = 'overlay-card';
          card.innerHTML = `<div class="panel"><h2 class="result-title">${msg.split('!')[0]}!</h2><div class="clock num">${m.wins[0]} – ${m.wins[1]}</div><button class="btn primary" id="pjAgain">Nueva final</button></div>`;
          $('#pjArena').appendChild(card);
          $('#pjAgain').addEventListener('click', () => renderers.proyector());
        },
      });
      PJ.theater = th;
      th.start();
    });
  };
  leavers.proyector = () => { if (PJ.theater) { PJ.theater.stop(); PJ.theater = null; } };

  /* ======================= AWARDS ======================= */
  renderers.premios = function () {
    const done = C.RIVALS.filter((r) => bestResult(r.id) !== null).length;
    const m = model();
    const per = C.personality(m, S.robot.herramienta);
    const ts = topStyle(per);
    const rows = standings();
    const champ = rows[0];
    let wins = 0, draws = 0, losses = 0;
    C.RIVALS.forEach((r) => { const b = bestResult(r.id); if (b === 1) wins++; else if (b === 0) draws++; else if (b === -1) losses++; });
    const improved = C.RIVALS.find((r) => { const a = (S.league[r.id] || { attempts: [] }).attempts; return a.length > 1 && a[0].w < 1 && a.some((x) => x.w === 1); });
    const strategist = wins >= 2 && S.examples.length <= 15;
    const funny = S.funny[S.funny.length - 1];
    const medal = (c) => `<svg class="medal" viewBox="0 0 52 52"><path d="M16 2h20l-5 16h-10z" fill="#2F6FED" stroke="#1D1A39" stroke-width="2.5" stroke-linejoin="round"/><circle cx="26" cy="33" r="16" fill="${c}" stroke="#1D1A39" stroke-width="3"/><circle cx="26" cy="33" r="9" fill="none" stroke="#1D1A39" stroke-width="2" opacity=".4"/></svg>`;
    const AW = [
      { t: 'Campeón', c: '#FFC21A', who: champ.me ? `${esc(S.robot.name)} (vos)` : esc(champ.name), why: `Primero en la liga con ${champ.pts} puntos.` },
      { t: 'Mejor diseño', c: '#F0509A', who: S.styled ? `${esc(S.robot.name)} (vos)` : 'La Tostadora', why: S.styled ? 'Lo eligió la clase por su estilo (votación simulada).' : 'Personalizá tu robot en el Taller para competir por este premio.' },
      { t: 'El que más mejoró', c: '#19A55A', who: improved ? `${esc(S.robot.name)} (vos)` : 'Bichito', why: improved ? `Le perdió a ${improved.name} y después, reentrenando, le ganó.` : 'Se lo lleva quien da vuelta un duelo perdido reentrenando.' },
      { t: 'Mejor estratega', c: '#2F6FED', who: strategist ? `${esc(S.robot.name)} (vos)` : 'Brújula', why: strategist ? `Ganó ${wins} duelos con solo ${S.examples.length} ejemplos.` : 'Se lo lleva quien gana más duelos con menos ejemplos.' },
      { t: 'Jugada más graciosa', c: '#FF8A3D', who: funny ? (funny.who === 0 ? `${esc(S.robot.name)} (vos)` : esc(OPPONENTS.find((o) => o.id === funny.opp).name)) : 'Panqueque', why: funny ? `«${esc(funny.text)}»` : 'Cuando alguien se cae solo del ring o hay un olé, aparece acá.' },
    ];
    $('#v-premios').innerHTML = `
      <div class="stack">
        <div class="row"><h2 class="grow" style="font-size:36px">Premios</h2>${done < C.RIVALS.length ? `<span class="chip" style="background:var(--gold-soft)">Faltan ${C.RIVALS.length - done} rivales de la liga para cerrar los premios</span>` : '<span class="chip" style="background:var(--c-centro);color:#fff">Liga terminada</span>'}</div>
        <div class="panel trophy">
          <canvas id="trophyCv" aria-label="Tu robot"></canvas>
          <div class="stack">
            <span class="kicker">Ficha técnica · Olimpíadas de Robots</span>
            <h2 style="font-size:44px">${esc(S.robot.name)}</h2>
            <div class="row">${ts ? `<span class="chip" style="background:${C.STYLES[ts].color};color:${ts === 'torero' ? 'var(--ink)' : '#fff'}">${pct(per[ts])} % ${C.STYLES[ts].name.toLowerCase()}</span>` : ''}<span class="chip">${wins} G · ${draws} E · ${losses} P</span><span class="chip">${S.examples.length} ejemplos</span></div>
            ${personaBar(per)}
            <div class="spec-grid">
              <div><span>Tracción</span><span>${C.findPart('traccion', S.robot.traccion).name}</span></div>
              <div><span>Herramienta</span><span>${C.findPart('herramienta', S.robot.herramienta).name}</span></div>
              <div><span>Batería</span><span>${C.findPart('bateria', S.robot.bateria).name}</span></div>
              <div><span>Peso</span><span class="num">${C.specStats(S.robot).weight} g</span></div>
              <div><span>Sensores</span><span>${S.robot.sensores.map(sensorName).join(', ') || 'ninguno'}</span></div>
              <div><span>Seguridad del cerebro</span><span class="num">${pct(C.doubtStats(m).avg)} %</span></div>
            </div>
          </div>
        </div>
        <div class="awards">${AW.map((a) => `<div class="panel award">${medal(a.c)}<span class="kicker">${a.t}</span><h3>${a.who}</h3><p class="small muted">${a.why}</p></div>`).join('')}</div>
      </div>`;
    D.portrait($('#trophyCv'), S.robot, { fit: 26, mood: 'happy' });
  };

  /* ======================= TUTORIAL ======================= */
  const Tut = {
    steps: [
      { view: 'inicio', title: '¡Hola! Soy Chispa', text: 'Soy tu robot de práctica. En estas Olimpíadas armás un robot y le enseñás a pensar con ejemplos. En el ring nadie lo maneja: decide solo.', btn: '¡Empecemos!', act: () => go('taller') },
      { view: 'taller', title: 'El taller', text: 'Elegí tracción, herramienta, batería y sensores. Mirá el peso y los pines del Arduino: no entra todo. Cada sensor le deja ver algo distinto a la IA. En «Estilo» le ponés nombre, colores y cara.', wait: 'taller-done', target: '#toLab' },
      { view: 'lab', title: 'Tu primer ejemplo', text: 'Tu robot todavía no sabe nada. Mirá la situación (vos sos el de la etiqueta amarilla) y tocá qué tendría que hacer.', wait: 'example-added', target: '.actions' },
      { view: 'lab', title: '¡Ding! Eso es un ejemplo', text: 'Guardó la foto de todo lo que veía junto con tu decisión. Respondé dos más: te va a preguntar donde más duda.', wait: 'three' },
      { view: 'lab', title: 'Cómo decide', text: 'Mirá «En qué se basó»: busca tus 3 ejemplos más parecidos y hace lo que dicen. En el mapa del cerebro ves todos tus ejemplos y en «Código Arduino», su cerebro escrito como un programa.', btn: 'Entendido' },
      { view: 'lab', title: 'A probarlo', text: 'Ahora probalo en el ring contra mí. Yo solo me planto, así que no te va a costar. Fijate en la burbuja: dice qué decide tu robot y qué tan seguro está.', btn: 'Al ring contra Chispa', act: () => go('sumo', { duel: 'chispa' }), wait: 'duel-finished' },
      { view: 'sumo', title: '¡Terminó!', text: 'Abrí la repetición: ahí ves por qué tu robot hizo cada cosa.', wait: 'replay-open', target: '#toReplay' },
      { view: 'sumo', title: 'Corregir es entrenar', text: 'Tocá cualquier momento de la línea de tiempo. Ves lo que vio y los ejemplos que usó. Si hizo algo mal, elegí qué tendría que haber hecho: se agrega como ejemplo nuevo.', wait: 'correction', btn: 'Seguir sin corregir', target: '#tl' },
      { view: 'sumo', title: '¡Ya sabés todo!', text: 'Ahora la liga: 4 rivales con estilos distintos. Antes de desafiarlos, mirá su ficha de scouting y entrená a tu robot para ganarles. Ojo: el mismo cerebro no le gana a todos.', btn: '¡Vamos!', act: () => { SU.mode = 'liga'; go('sumo'); } },
    ],
    start() {
      S.tut = 1;
      save();
      go('inicio');
      this.show();
    },
    cur() { return S.tut > 0 ? this.steps[S.tut - 1] : null; },
    onView() { this.show(); },
    emit(ev) {
      const st = this.cur();
      if (!st || !st.wait) return;
      if (st.wait === 'three') {
        if (ev === 'example-added' && S.examples.length >= 3) setTimeout(() => this.next(), 1600);
        return;
      }
      if (st.wait === ev) setTimeout(() => this.next(), ev === 'duel-finished' ? 400 : ev === 'example-added' ? 900 : 200);
    },
    next() {
      if (S.tut <= 0) return;
      S.tut++;
      if (S.tut > this.steps.length) S.tut = -1;
      save();
      this.show();
    },
    end() {
      S.tut = -1;
      save();
      this.show();
    },
    show() {
      const box = $('#coach');
      $$('.pulse').forEach((e) => e.classList.remove('pulse'));
      const st = this.cur();
      if (!st || st.view !== current) { box.hidden = true; return; }
      box.hidden = false;
      box.className = 'coach';
      box.innerHTML = `<canvas id="coachBot"></canvas><div><div class="tiny muted">Chispa · paso ${S.tut} de ${this.steps.length}</div><h4>${st.title}</h4><p>${st.text}</p>
        <div class="row">${st.btn ? `<button class="btn small primary" id="coachBtn">${st.btn}</button>` : ''}<button class="btn small" id="coachSkip">Saltear tutorial</button></div></div>`;
      D.portrait($('#coachBot'), Object.assign({}, C.SPARRING.look, C.SPARRING.spec), { fit: 26, mood: 'happy' });
      const b = $('#coachBtn');
      if (b) b.addEventListener('click', () => {
        const a = st.act;
        if (!st.wait || st.wait === 'correction') this.next();
        if (a) a();
      });
      $('#coachSkip').addEventListener('click', () => this.end());
      if (st.target) setTimeout(() => { const t = $(st.target); if (t) t.classList.add('pulse'); }, 50);
    },
  };

  /* ======================= BOOT ======================= */
  $('#soundWave').style.display = S.sound ? '' : 'none';
  window.addEventListener('resize', () => {
    if (current === 'lab' && L.sit) { drawSituation($('#situCv'), L.sit, L.sit.f, S.robot); if (L.tab === 'mapa') drawMap($('#mapCv'), model()); }
  });
  window.__olimp = { C, S: () => S, go, Tut, SU, L, model, teach };
  go('inicio');
  if (S.tut > 0) Tut.show();
})();
