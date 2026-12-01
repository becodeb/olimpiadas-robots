/* entrenar.js — teach the robot with examples (picture-first), plus the "Ver su cerebro" side sheet. */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons;
  const { $, $$, esc, pct } = App;
  const TOUR_KEY = App.demo ? 'olimpiadas-tour-v1-muestra' : 'olimpiadas-tour-v1';
  const L = { pv: null, pvRaf: 0, tour: null, tourT: 0, lpT: 0, tourShown: false, sit: null, themeLog: [], pending: null, anim: false, mood: 'neutral', say: null, tab: 'mapa', seed: 1, pulse: null, doubtPlayed: false };

  const TUTO_SITS = [
    { me: { x: -18, y: 0, h: 0 }, rv: { x: 22, y: 4, h: Math.PI, vx: 0, vy: 0 }, fuerza: 0.5, bat: 0.95, tl: 13, theme: 'rival_lejos' },
    { me: { x: -36, y: 6, h: 0 }, rv: { x: -6, y: 4, h: Math.PI, vx: -30, vy: 0 }, fuerza: 0.5, bat: 0.8, tl: 9, theme: 'cara_a_cara' },
    { me: { x: 6, y: -4, h: 0 }, rv: { x: 8, y: 16, h: -Math.PI / 2, vx: 0, vy: -20 }, fuerza: 0.5, bat: 0.7, tl: 6, theme: 'ataque_lado' },
  ];
  function newSituation() {
    L.pending = null;
    const S = App.S, m = App.model(), n = S.examples.length;
    if (n < 3 && S.stats.taught < 3) {
      const t = TUTO_SITS[Math.min(n, 2)];
      L.sit = { me: t.me, rv: t.rv, f: C.sense(t.me, t.rv, { fuerza: t.fuerza, bat: t.bat, timeLeft: t.tl }), theme: t.theme };
      L.themeLog.push(t.theme);
      return;
    }
    const rng = C.rngFrom((Date.now() % 100000) + L.seed++ * 7919);
    // a different kind of moment each time: never one of the last 5 themes, so the first 5 questions are all different
    const recent = L.themeLog.slice(-5), free = C.LAB_THEMES.filter((t) => !recent.includes(t));
    const theme = free[Math.floor(rng() * free.length)];
    L.themeLog.push(theme);
    if (!n) { L.sit = C.makeLabSituation(rng, theme); return; }
    let best = null;
    for (let i = 0; i < 20; i++) {
      const s = C.makeLabSituation(rng, theme);
      const p = m.predict(s.f);
      if (p.neighbors.length && p.neighbors[0].d < 0.05) continue;
      const score = p.conf + rng() * 0.05;
      if (!best || score < best.score) best = { s, score };
    }
    L.sit = best ? best.s : C.makeLabSituation(rng, theme);
  }

  /* ---------- the screen ---------- */
  function render() {
    cancelPv();
    if (!L.sit) newSituation();
    const S = App.S, R = S.robot, tool = R.herramienta, m = App.model();
    const p = m.predict(L.sit.f);
    const n = S.examples.length, full = false; // at the budget, teach() replaces the most redundant example
    const mood = L.mood !== 'neutral' ? L.mood : !n || p.conf < 0.5 ? 'doubt' : 'neutral';
    const guessed = n ? p.action : null;
    const busy = L.anim || !!L.pending || full;
    const note = L.pending
      ? `<div class="note" role="alert"><button class="note-x" id="pCancel" aria-label="Cancelar">${I.svg('x', 18)}</button>
          <b>¡Ojo!</b> Antes le dijiste ${[...new Set(L.pending.conflicts.map((e) => '«' + esc(C.actionLabel(e.a, tool)) + '»'))].join(' y ')} en algo casi igual.
          <div class="row"><button class="btn small" id="pReplace">Cambiar por esta</button><button class="btn small ghost" id="pKeep">Dejar las dos</button></div></div>`
      : full ? `<div class="note" role="alert"><b>Ya tiene ${C.BUDGET}.</b> Borrá una para enseñarle otra.<div class="row"><button class="btn small" id="fullOpen">Ver sus ejemplos</button></div></div>` : '';
    const memory = p.neighbors.length ? `<div class="memory"><span class="mem-t">Me acordé de estos</span><div class="mem-row">${p.neighbors.map((nb) => `<button class="thumb" data-mem="${nb.e.id}" aria-label="Ejemplo ${nb.e.id}: ${esc(C.actionLabel(nb.e.a, tool))}"><canvas data-ex="${nb.e.id}" aria-hidden="true"></canvas><span class="badge" style="background:${C.ACT[nb.e.a].color};color:${C.ACT[nb.e.a].ink}">${I.act(nb.e.a, tool, 16)}</span></button>`).join('')}</div></div>` : '';
    $('#v-entrenar').innerHTML = `
      <div class="train">
        <div class="left-col">
          <div class="card tape hero-card">${App.scoreboard(L.sit.f)}<canvas id="situCv" aria-label="La situación vista desde arriba"></canvas></div>
          <div class="foot">
            <div class="tally-box" id="tallyBox">${I.tally(n, C.BUDGET)}</div>
            <div class="foot-btns">
              <button class="btn small" id="otherSit" ${L.anim ? 'disabled' : ''}>Otra</button>
              <button class="btn small ghost" id="seeBrain">${I.svg('brain', 22)}Ver su cerebro</button>
            </div>
          </div>
        </div>
        <div class="side-col">
          <div class="ask">
            <canvas id="labBot" class="${L.anim ? 'bounce' : ''}" aria-hidden="true"></canvas>
            <div class="bubble"><div class="say">${esc(L.say || '¿Qué hago acá?')}</div>${n && !L.say ? `<div class="guess">creo que… <b class="num">${pct(p.conf)} %</b></div>` : ''}</div>
          </div>
          <div class="see-row" aria-label="Lo que ve tu robot">${App.seeChips(L.sit.f, m.mask, { skip: [6, 7] })}</div>
          ${note}
          <div class="actions" role="group" aria-label="¿Qué tiene que hacer?">
            ${C.ACTIONS.map((A) => `<button class="act ${guessed === A.id && !L.say ? 'guessed' : ''}" data-act="${A.id}" style="--c:${A.color};--ink-c:${A.ink}" ${busy ? 'disabled' : ''}>${I.act(A.id, tool, 34)}<b>${esc(C.actionLabel(A.id, tool))}</b>${I.cost(C.actionCost(A.id, tool), 15)}</button>`).join('')}
          </div>
          <div class="act-cap-row"><div class="act-cap" id="actCap" aria-live="polite"></div><button class="link" id="tourSkip" hidden>Saltar</button></div>
          ${memory}
        </div>
      </div>`;
    D.situation($('#situCv'), L.sit, L.sit.f, R, { mood, pv: () => L.pv });
    setCaption(null);
    D.portrait($('#labBot'), R, { fit: 24, mood });
    $$('canvas[data-ex]').forEach((cv) => {
      const e = S.examples.find((x) => x.id === +cv.dataset.ex);
      if (e && e.g) D.situation(cv, e.g, e.f, R, { noTags: true, zoom: true });
    });
    App.wireLocks($('#v-entrenar'));
    $$('[data-act]').forEach(wireAction);
    $('#tourSkip').addEventListener('click', () => endTour());
    $('#otherSit').addEventListener('click', () => { App.Snd.click(); L.say = null; L.mood = 'neutral'; newSituation(); render(); });
    $('#seeBrain').addEventListener('click', () => App.openBrain());
    $$('[data-mem]').forEach((b) => b.addEventListener('click', () => enlarge(+b.dataset.mem)));
    if (L.pending) {
      $('#pReplace').addEventListener('click', () => {
        const ids = L.pending.conflicts.map((e) => e.id), a = L.pending.a;
        App.S.examples = App.S.examples.filter((e) => !ids.includes(e.id));
        L.pending = null;
        teach(a, $('#v-entrenar .actions'), true);
      });
      $('#pKeep').addEventListener('click', () => { const a = L.pending.a; L.pending = null; teach(a, $('#v-entrenar .actions'), true); });
      $('#pCancel').addEventListener('click', () => { L.pending = null; render(); });
    }
    if (full) $('#fullOpen').addEventListener('click', () => App.openBrain('ejemplos'));
    if (mood === 'doubt' && !L.anim && !L.doubtPlayed) { App.Snd.doubt(); L.doubtPlayed = true; }
    if (!L.tourShown && !n && !busy && !tourSeen()) {
      L.tourT = setTimeout(startTour, 700);
    }
  }

  /* ---------- action previews: hover / focus / long-press, and the first-time tour ---------- */
  const CAPTION = {
    empujar: 'va derecho y empuja con todo',
    rodear: 'da la vuelta y lo ataca de costado',
    esquivar: 'salta al costado y lo deja pasar',
    centro: 'vuelve al medio, lejos del borde',
    esperar: 'se planta firme y no se mueve',
    pala: 'mete la pala abajo y lo levanta',
    brazo: 'lo agarra con la pinza',
    paragolpes: 'golpe fuertísimo de frente',
  };
  const captionKey = (a) => (a === 'herramienta' ? App.S.robot.herramienta : a);
  const touchOnly = () => !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
  function setCaption(a) {
    const el = $('#actCap');
    if (!el) return;
    if (!a) {
      el.className = 'act-cap faint';
      el.style.color = '';
      el.textContent = L.sit && App.S.examples.length < 2 ? 'Tocá lo que tiene que hacer' : touchOnly() ? 'Mantené apretado un botón para ver qué hace' : 'Pasá el mouse por un botón para ver qué hace';
      return;
    }
    const tool = App.S.robot.herramienta;
    el.className = 'act-cap';
    // Light action colors (yellow) are unreadable as text on paper: use a dark ochre instead.
    el.style.color = C.ACT[a].ink === '#fff' ? C.ACT[a].color : '#8A5A00';
    const n = C.actionCost(a, tool);
    el.innerHTML = `${I.act(a, tool, 26)}<b>${esc(C.actionLabel(a, tool))}:</b><span>${esc(CAPTION[captionKey(a)])} · ${C.COST_WORD[n]}</span>${I.cost(n, 16)}`;
  }
  function paintSitu() {
    ['#situCv', '#peekCv'].forEach((sel) => {
      const cv = $(sel);
      if (cv && cv._paint) cv._paint();
    });
  }
  /* On a phone the situation scrolls out of view while a finger holds a button: float a copy of it. */
  function showPeek() {
    if ($('#peek')) return;
    const d = document.createElement('div');
    d.id = 'peek';
    d.className = 'peek card';
    d.innerHTML = '<canvas id="peekCv" aria-hidden="true"></canvas>';
    document.body.appendChild(d);
    D.situation($('#peekCv'), L.sit, L.sit.f, App.S.robot, { pv: () => L.pv });
  }
  function hidePeek() {
    const d = $('#peek');
    if (d) d.remove();
  }
  function cancelPv() {
    if (L.pvRaf) cancelAnimationFrame(L.pvRaf);
    L.pvRaf = 0;
    L.pv = null;
    hidePeek();
    clearTimeout(L.tourT);
    L.tour = null;
    const root = $('#v-entrenar');
    if (root) delete root.dataset.tour;
  }
  function stopPreview() {
    if (L.pvRaf) cancelAnimationFrame(L.pvRaf);
    L.pvRaf = 0;
    if (!L.pv) return;
    L.pv = null;
    hidePeek();
    const cv = $('#situCv');
    if (cv) { delete cv.dataset.pv; delete cv.dataset.pvFrame; }
    markPreview(null);
    paintSitu();
  }
  /* The button that drives the preview lifts and glows, the others fade; the situation card and caption take its color. */
  function markPreview(a) {
    const box = $('.actions'), hero = $('.hero-card'), root = $('#v-entrenar');
    if (box) box.classList.toggle('pv-on', !!a);
    $$('.act', box || document).forEach((b) => b.classList.toggle('pv-this', !!a && b.dataset.act === a));
    if (hero) { hero.classList.toggle('pv-ring', !!a); hero.style.setProperty('--pc', a ? C.ACT[a].color : ''); }
    if (!a) { const cap = $('#actCap'); if (cap) cap.style.color = ''; if (root) App.setScoreBat(root, L.sit ? L.sit.f[C.FI.bat] : 1); }
  }
  /* Plays the simulated 1.6 s of `a` on the situation canvas. o: { once, rate, onEnd }. Loops while hovered. */
  function startPreview(a, o) {
    o = o || {};
    stopPreview();
    const cv = $('#situCv');
    if (!cv || !L.sit || L.anim) return;
    const frames = C.previewAction(L.sit, a, App.S.robot);
    const pv = { action: a, frames, idx: 0 };
    L.pv = pv;
    cv.dataset.pv = a;
    setCaption(a);
    markPreview(a);
    const rc = cv.getBoundingClientRect();
    if (o.touch && (rc.top < 60 || rc.bottom > window.innerHeight)) showPeek();
    const last = frames.length - 1;
    if (D.reduced()) {
      pv.idx = last;
      cv.dataset.pvFrame = last;
      paintSitu();
      App.setScoreBat($('#v-entrenar'), frames[last].bat);
      if (o.once && o.onEnd) setTimeout(() => L.pv === pv && o.onEnd(), 1400);
      return;
    }
    const dur = last / 30, rate = o.rate || 1, t0 = performance.now();
    const tick = (now) => {
      if (L.pv !== pv) return;
      const el = ((now - t0) / 1000) * rate;
      if (o.once && el >= dur + 0.1 * rate) { L.pvRaf = 0; return o.onEnd && o.onEnd(); }
      const tt = o.once ? Math.min(el, dur) : Math.min(el % (dur + 0.6), dur);
      const idx = Math.max(0, Math.min(last, Math.floor(tt * 30)));
      if (idx !== pv.idx) { pv.idx = idx; cv.dataset.pvFrame = idx; paintSitu(); App.setScoreBat($('#v-entrenar'), frames[idx].bat); }
      L.pvRaf = requestAnimationFrame(tick);
    };
    paintSitu();
    L.pvRaf = requestAnimationFrame(tick);
  }
  function hoverStart(a, touch) {
    if (L.anim || L.pending) return;
    if (L.tour) endTour(true);
    startPreview(a, { touch });
  }
  function hoverStop() {
    if (L.tour) return;
    stopPreview();
    setCaption(null);
  }
  function wireAction(b) {
    const a = b.dataset.act;
    b.addEventListener('click', () => {
      if (b._lp) { b._lp = false; return; } // a long press only shows the preview: it must not teach
      endTour(true);
      stopPreview();
      teach(a, b);
    });
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !b.disabled) hoverStart(a); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hoverStop(); });
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) hoverStart(a); });
    b.addEventListener('blur', hoverStop);
    b.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      b._lp = false;
      clearTimeout(L.lpT);
      L.lpT = setTimeout(() => { b._lp = true; hoverStart(a, true); }, 350);
    });
    const release = (e) => {
      if (e.pointerType === 'mouse') return;
      clearTimeout(L.lpT);
      if (b._lp) hoverStop();
    };
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function tourSeen() {
    try { return !!localStorage.getItem(TOUR_KEY); } catch (e) { return false; }
  }
  function startTour() {
    const root = $('#v-entrenar');
    if (App.view !== 'entrenar' || !$('#situCv') || App.S.examples.length || L.anim || L.pending) return;
    try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) { L.tourShown = true; /* storage blocked: once per page load */ }
    L.tour = { i: 0 };
    root.dataset.tour = 'on';
    $('#tourSkip').hidden = false;
    const say = $('.say', root);
    if (say) say.textContent = '¡Mirá lo que sé hacer!';
    tourStep();
  }
  function tourStep() {
    const t = L.tour;
    if (!t) return;
    $$('.act.tour-on').forEach((x) => x.classList.remove('tour-on'));
    if (t.i >= C.ACTIONS.length) return endTour();
    const a = C.ACTIONS[t.i].id;
    const b = $(`[data-act="${a}"]`);
    if (b) b.classList.add('tour-on');
    startPreview(a, { once: true, rate: 1.25, onEnd: () => { if (L.tour === t) { t.i++; tourStep(); } } });
  }
  /* Ends the tour. `quiet` = the user took over (hover, click): leave the preview to them. */
  function endTour(quiet) {
    clearTimeout(L.tourT);
    if (!L.tour) return;
    L.tour = null;
    const root = $('#v-entrenar');
    delete root.dataset.tour;
    $$('.act.tour-on').forEach((x) => x.classList.remove('tour-on'));
    $('#tourSkip').hidden = true;
    const say = $('.say', root);
    if (say && !L.say) say.textContent = '¿Qué hago acá?';
    if (!quiet) { stopPreview(); setCaption(null); }
  }

  function enlarge(id) {
    const e = App.S.examples.find((x) => x.id === id);
    if (!e) return;
    const tool = App.S.robot.herramienta, m = App.model();
    App.modal(`<canvas id="bigEx" class="big-ex" aria-label="Situación del ejemplo"></canvas>
      <div class="row center"><span>Le dijiste</span>${App.actChip(e.a, tool)}</div>
      <div class="see-row">${App.seeChips(e.f, m.mask)}</div>
      <div class="center"><button class="btn" data-close>Listo</button></div>`, null, 'wide');
    if (e.g) D.situation($('#bigEx'), e.g, e.f, App.S.robot);
  }

  function fly(from) {
    const t = $('#tallyBox');
    if (!from || !t) return;
    const el = document.createElement('div');
    el.className = 'plus1';
    el.textContent = '+1';
    el.style.left = from.left + from.width / 2 + 'px';
    el.style.top = from.top + 'px';
    document.body.appendChild(el);
    const tr = t.getBoundingClientRect();
    const dx = tr.left + tr.width * 0.5 - (from.left + from.width / 2), dy = tr.top - from.top;
    const anim = el.animate([{ transform: 'translate(-50%,0) scale(1.2)', opacity: 1 }, { transform: `translate(calc(-50% + ${dx}px), ${dy}px) scale(.7)`, opacity: 0.8 }], { duration: D.reduced() ? 1 : 750, easing: 'cubic-bezier(.3,.8,.4,1)' });
    anim.onfinish = () => { el.remove(); App.wiggle($('#tallyBox')); };
  }

  /* Adds one example. `force` skips the contradiction check. */
  function teach(a, btn, force) {
    const S = App.S;
    if (L.anim) return;
    const m = App.model();
    if (!force) {
      const cf = m.conflicts(L.sit.f, a);
      if (cf.length) {
        L.pending = { a, conflicts: cf };
        App.Snd.doubt();
        render();
        App.wiggle($('.note'), 'shake');
        return;
      }
    }
    const rect = btn ? btn.getBoundingClientRect() : null;
    const room = App.makeRoom();
    if (room) App.toast(room, 3200);
    const e = { id: S.nextId++, f: L.sit.f.slice(), a, g: { me: L.sit.me, rv: L.sit.rv } };
    S.examples.push(e);
    S.stats.taught++;
    S.stats.actions[a] = true;
    if (S.stats.taught >= 5) S.flags.ex5 = true;
    App.invalidate();
    App.Snd.ding();
    L.anim = true;
    L.mood = 'happy';
    L.say = '¡Ding!';
    L.doubtPlayed = false;
    render();
    fly(rect);
    App.changed();
    setTimeout(() => {
      L.anim = false;
      L.mood = 'neutral';
      L.say = null;
      newSituation();
      if (App.view === 'entrenar') render();
    }, 1200);
  }

  /* ---------- "Ver su cerebro" side sheet ---------- */
  function clashes(m) {
    const out = {};
    App.S.examples.forEach((a, i) => App.S.examples.forEach((b, j) => {
      if (j <= i || a.a === b.a) return;
      if (m.dist(a.f, b.f) < 0.07) { (out[a.id] = out[a.id] || []).push(b.id); (out[b.id] = out[b.id] || []).push(a.id); }
    }));
    return out;
  }
  function codeHTML(m, tool) {
    const rt = C.rulesTree(m);
    if (!rt) return '<p class="muted">Enseñale algunos ejemplos y acá aparece su cerebro escrito como programa.</p>';
    const lines = [];
    const k = (s) => `<span class="k">${s}</span>`;
    const fn = (a) => `<span class="f">${C.actionCode(a, tool)}</span>`;
    const walk = (t, ind) => {
      const pad = '  '.repeat(ind);
      if (t.leaf) { lines.push(`${pad}${fn(t.leaf)}`); return; }
      const F = C.FEATURES[t.i];
      lines.push(`${pad}${k('if')} (${F.code} &lt; <span class="n">${F.toCode(t.th)}</span>) {`);
      walk(t.l, ind + 1);
      lines.push(`${pad}} ${k('else')} {`);
      walk(t.r, ind + 1);
      lines.push(`${pad}}`);
    };
    walk(rt.tree, 1);
    return `<pre class="code"><span class="c">// ${esc(App.S.robot.name)}: ${App.S.examples.length} ejemplos</span>
${k('void')} <span class="f">loop</span>() {
  <span class="f">leerSensores</span>();
${lines.join('\n')}
}</pre><p class="small muted">Decide igual que tu robot en ${pct(rt.fidelity)} de cada 100 situaciones.</p>`;
  }
  function drawMap(cv, m) {
    const fc = D.fit(cv);
    if (!fc) return;
    const { ctx, w, h } = fc;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#FFFDF3';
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
        ctx.globalAlpha = 0.14 + 0.32 * p.conf;
        ctx.fillStyle = C.ACT[p.action].color;
        ctx.fillRect(X(i / nx), Y((j + 1) / ny), W / nx + 0.6, H / ny + 0.6);
      }
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = D.INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(pad, 10, W, H);
    ctx.fillStyle = D.INK;
    ctx.font = `18px ${D.FONT_B}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${C.FEATURES[ax].label} →`, pad + W / 2, h - 8);
    ctx.save();
    ctx.translate(14, 10 + H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(`${C.FEATURES[ay].label} →`, 0, 0);
    ctx.restore();
    const p = L.sit && m.n ? m.predict(L.sit.f) : null;
    if (p) {
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2.4;
      p.neighbors.forEach((nb) => {
        ctx.beginPath();
        ctx.moveTo(X(L.sit.f[ax]), Y(L.sit.f[ay]));
        ctx.lineTo(X(nb.e.f[ax]), Y(nb.e.f[ay]));
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }
    App.S.examples.forEach((e) => {
      const x = X(e.f[ax]), y = Y(e.f[ay]);
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fillStyle = C.ACT[e.a].color;
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = D.INK;
      ctx.stroke();
    });
    if (L.sit) {
      ctx.fillStyle = '#FFE66B';
      ctx.strokeStyle = D.INK;
      ctx.lineWidth = 2.8;
      D.star(ctx, X(L.sit.f[ax]), Y(L.sit.f[ay]), 14, 5, 0.45);
      ctx.fill();
      ctx.stroke();
    }
  }

  function brainBody() {
    const S = App.S, R = S.robot, tool = R.herramienta, m = App.model();
    if (L.tab === 'mapa') return '<canvas id="mapCv" class="map-cv" aria-label="Mapa del cerebro"></canvas><p class="small muted">Cada círculo es un ejemplo. La estrella es la situación de ahora.</p>';
    if (L.tab === 'mira') {
      const ok = m.n >= 4 && m.influence.some((x) => x > 0);
      return `<div class="infl">${C.FEATURES.map((F, i) => m.mask[i]
        ? `<div class="r"><span class="ic">${App.SEE[i].icon === 'bat' ? I.battery(1, 22) : I.svg(App.SEE[i].icon, 22)}</span><span class="lbl">${esc(F.label)}</span><span class="bar"><i style="width:${pct(m.influence[i])}%"></i></span><span class="num">${ok ? pct(m.influence[i]) + ' %' : '—'}</span></div>`
        : `<div class="r locked"><span class="ic">${I.svg('lock', 20)}</span><span class="lbl">${esc(F.label)}</span><span class="bar"></span><span>sin sensor</span></div>`).join('')}</div>
        ${ok ? '' : '<p class="small">Enseñale 4 ejemplos distintos para ver qué mira.</p>'}`;
    }
    if (L.tab === 'ejemplos') {
      const clash = clashes(m);
      const rows = S.examples.slice().reverse().map((e) => `<div class="ex-row ${clash[e.id] ? 'clash' : ''}">
        <canvas data-exrow="${e.id}" aria-hidden="true"></canvas>${App.actChip(e.a, tool)}
        ${clash[e.id] ? '<span class="warn-tag">¡Ojo! se contradice</span>' : '<span class="grow"></span>'}
        <button class="btn small ghost" data-del="${e.id}" aria-label="Borrar ejemplo ${e.id}">${I.svg('trash', 20)}</button></div>`).join('');
      return `<div class="ex-list">${rows || '<p class="muted">Sin ejemplos todavía.</p>'}</div>`;
    }
    return codeHTML(m, tool);
  }
  function renderSheet() {
    const S = App.S, m = App.model(), per = C.personality(m, S.robot.herramienta), ds = C.doubtStats(m);
    $('#sheet').innerHTML = `<div class="sheet-bg" data-sclose></div>
      <div class="sheet-panel card" role="dialog" aria-modal="true" aria-label="Cerebro de ${esc(S.robot.name)}">
        <header class="sheet-head"><h2>${I.svg('brain', 34)}Cerebro de ${esc(S.robot.name)}</h2><button class="btn small ghost" data-sclose aria-label="Cerrar">${I.svg('x', 22)}</button></header>
        <div class="brain-head"><div class="stat"><span class="big num">${pct(ds.avg)} %</span><span>seguro</span></div><div class="grow">${App.personaBar(per)}</div>${App.styleChip(per)}</div>
        <div class="tabs2" role="tablist">${[['mapa', 'Mapa'], ['mira', 'Qué mira'], ['ejemplos', 'Ejemplos'], ['codigo', 'Código Arduino']].map(([id, lb]) => `<button role="tab" aria-selected="${L.tab === id}" data-ltab="${id}">${lb}</button>`).join('')}</div>
        <div id="brainBody" class="brain-body">${brainBody()}</div>
      </div>`;
    if (L.tab === 'mapa') drawMap($('#mapCv'), m);
    $$('canvas[data-exrow]').forEach((cv) => {
      const e = S.examples.find((x) => x.id === +cv.dataset.exrow);
      if (e && e.g) D.situation(cv, e.g, e.f, S.robot, { noTags: true, zoom: true });
    });
    $$('[data-sclose]').forEach((b) => b.addEventListener('click', App.closeSheet));
    $$('[data-ltab]').forEach((b) => b.addEventListener('click', () => { L.tab = b.dataset.ltab; App.Snd.click(); renderSheet(); }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => {
      const id = +b.dataset.del;
      S.examples = S.examples.filter((e) => e.id !== id);
      App.invalidate();
      App.Snd.click();
      App.changed();
      renderSheet();
      if (App.view === 'entrenar') render();
    }));
  }
  let sheetFocus = null;
  App.openBrain = function (tab) {
    if (tab) L.tab = tab;
    if (!L.sit) newSituation();
    sheetFocus = document.activeElement;
    const sh = $('#sheet');
    sh.hidden = false;
    document.body.classList.add('sheet-open');
    renderSheet();
    const c = $('.sheet-head button', sh);
    if (c) c.focus();
    App.changed();
  };
  App.closeSheet = function () {
    const sh = $('#sheet');
    if (!sh || sh.hidden) return;
    sh.hidden = true;
    sh.innerHTML = '';
    document.body.classList.remove('sheet-open');
    if (sheetFocus && sheetFocus.isConnected && sheetFocus.focus) sheetFocus.focus();
  };

  App.Train = { state: L, render, teachFrom(sit, a) { return { id: App.S.nextId++, f: sit.f.slice(), a, g: { me: sit.me, rv: sit.rv } }; }, newSituation };
  App.views.entrenar = { render, leave() { cancelPv(); L.anim = false; L.say = null; L.mood = 'neutral'; } };
  window.addEventListener('resize', () => { if (!$('#sheet').hidden && L.tab === 'mapa') drawMap($('#mapCv'), App.model()); });
})();
