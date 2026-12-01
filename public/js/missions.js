/* missions.js — the mission bar (one short instruction + ONE big button) and the first-run intro. */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons;
  const { $, $$, esc } = App;
  const RIVAL_IDS = ['tornado', 'rulo', 'tita', 'ole'];
  const lastAttempt = (id) => { const r = App.S.league[id]; return r && r.attempts.length ? r.attempts[r.attempts.length - 1] : null; };
  const lost = (id) => { const a = lastAttempt(id); return !!a && a.w !== 1; };

  /* Mission shape: { id, modes, text(), btn(), act(), done(), prog?(), skip? }  — the class module can push more. */
  function rivalMission(id) {
    const name = App.opp(id).name;
    return {
      id: 'ganar-' + id, modes: ['solo', 'clase'],
      text: () => {
        if (!lost(id)) return 'Ganale a ' + name;
        return lastAttempt(id).sig !== App.sig() ? '¡Probá la revancha!' : 'Enseñale qué hacer y revancha';
      },
      btn: () => {
        if (!lost(id)) return '¡Desafiar!';
        return lastAttempt(id).sig !== App.sig() ? '¡Revancha!' : 'Ver el momento';
      },
      act: () => {
        if (!lost(id) || lastAttempt(id).sig !== App.sig()) return App.Ring.startDuel(id);
        App.Ring.openReplayFor(id);
      },
      done: () => App.won(id),
    };
  }
  App.missions.push(
    { id: 'piezas', modes: ['solo', 'clase'], text: () => 'Elegí las piezas de tu robot', btn: () => (App.view === 'taller' ? '¡Listo!' : 'Al Taller'), act: () => (App.view === 'taller' ? App.Taller.finish() : App.go('taller', 'piezas')), done: () => !!App.S.flags.listo },
    {
      id: 'pintar', modes: ['solo', 'clase'], text: () => 'Pintalo y ponele nombre', btn: () => 'Pintar',
      act: () => App.go('taller', 'pintar'), done: () => !!(App.S.flags.pintado || App.S.flags.pintarSkip),
      skip: { label: 'después', act: () => { App.S.flags.pintarSkip = true; App.changed(); } },
    },
    { id: 'ensenar', modes: ['solo', 'clase'], text: () => 'Enseñale 5 jugadas', btn: () => 'Entrenar', act: () => App.go('entrenar'), done: () => !!App.S.flags.ex5, prog: () => ({ n: Math.min(5, App.S.stats.taught), max: 5 }) },
    { id: 'chispa', modes: ['solo', 'clase'], text: () => 'Probalo contra Chispa', btn: () => '¡Al ring!', act: () => App.Ring.startDuel('chispa'), done: () => !!(App.S.league.chispa && App.S.league.chispa.attempts.length) },
    ...RIVAL_IDS.map(rivalMission),
    { id: 'figuritas', modes: ['solo', 'clase'], text: () => '¡Ganaste la liga! Mirá tus figuritas', btn: () => 'Figuritas', act: () => App.go('album'), done: () => !!App.S.flags.albumSeen },
    // Liga 2: the four champions open when the first four are beaten, and the missions keep going
    ...App.LIGA2.map(rivalMission),
    { id: 'fin', modes: ['solo', 'clase'], text: () => (App.liga2Done() ? '¡Liga de campeones completa! Seguí mejorando' : 'Seguí mejorando tu robot'), btn: () => 'Entrenar', act: () => App.go('entrenar'), done: () => false },
  );

  const active = () => App.missions.filter((m) => !m.modes || m.modes.includes(App.mode));

  /* Correcting is ALWAYS possible ("Ver por qué" after any fight), but it only becomes THE mission after a lost duel
     or a lost round. A clean win celebrates and moves on. flags.pendingFix = { opp, name, fixed } lives from the lost
     fight until the next fight against anybody (league, classmate or Copa replay alike). */
  App.setPendingFix = function (lostAny, opp, name, won) {
    const pf = App.S.flags.pendingFix;
    const rematch = !!pf && pf.fixed && pf.opp === opp && pf.name === name; // the fight after a correction
    // a rematch won (any score) closes the loop; a rematch lost points at the new key moment again
    App.S.flags.pendingFix = lostAny && !(rematch && won) ? { opp, name, fixed: false } : null;
  };
  App.markFixed = function () {
    const pf = App.S.flags.pendingFix;
    if (pf) pf.fixed = true;
  };
  function pendingFixMission() {
    const pf = App.S.flags.pendingFix;
    if (!pf) return null;
    const drop = () => { App.S.flags.pendingFix = null; App.changed(); };
    return {
      id: 'corregir', modes: ['solo', 'clase'],
      text: () => (pf.fixed ? '¡Revancha con ' + pf.name + '!' : 'Mirá por qué perdió y corregilo'),
      btn: () => (pf.fixed ? '¡Revancha!' : 'Ver y corregir'),
      act: () => {
        if (pf.fixed) {
          if (App.opp(pf.opp)) return App.Ring.startDuel(pf.opp);
          if (App.last && App.last.rematch) return App.last.rematch();
          return drop();
        }
        if (App.opp(pf.opp) ? !App.S.examples.length : !(App.last && App.last.rec && App.last.oppId === pf.opp)) return drop(); // nothing left to look at
        App.Ring.openReplayFor(pf.opp);
      },
      done: () => false,
    };
  }
  App.currentMission = function () {
    const ov = App.missionOverride && App.missionOverride();
    if (ov) return ov;
    const pf = pendingFixMission();
    if (pf) return pf;
    const list = active();
    return list.find((m) => !m.done()) || list[list.length - 1];
  };

  let shownId = null, shownDone = false;
  function render() {
    const bar = $('#mission');
    if (!bar) return;
    const list = active();
    const m = App.currentMission();
    const idx = list.indexOf(m);
    const advanced = shownId && shownId !== m.id && shownDone;
    const prog = m.prog ? m.prog() : null;
    bar.innerHTML = `
      <canvas class="m-bot" id="mBot" aria-hidden="true"></canvas>
      <div class="m-body">
        <div class="m-text">${esc(m.text())}${prog ? ` <span class="m-count">${prog.n}/${prog.max}</span>` : ''}</div>
        ${idx < 0 ? '' : `<div class="m-dots" aria-label="Misión ${idx + 1} de ${list.length - 1}">${list.slice(0, -1).map((x, i) => `<i class="${i < idx ? 'on' : i === idx ? 'now' : ''}"></i>`).join('')}</div>`}
      </div>
      <div class="m-actions">
        <button class="btn go big wiggle" id="mGo">${esc(m.btn())}</button>
        ${m.skip ? `<button class="link" id="mSkip">${esc(m.skip.label)}</button>` : ''}
      </div>`;
    D.portrait($('#mBot'), Object.assign({}, C.SPARRING.look, C.SPARRING.spec), { fit: 24, mood: advanced ? 'happy' : 'neutral' });
    $('#mGo').addEventListener('click', () => { App.Snd.click(); m.act(); });
    if (m.skip) $('#mSkip').addEventListener('click', () => { App.Snd.click(); m.skip.act(); });
    if (advanced) {
      bar.classList.remove('flip');
      void bar.offsetWidth;
      bar.classList.add('flip');
      App.Snd.pop();
    }
    shownId = m.id;
    shownDone = true;
  }
  App.renderMission = render;
  App.onChange(render);

  /* ---------- first-run intro ---------- */
  App.showIntro = function (onClose) {
    const cards = [
      { t: 'Armás tu robot', cv: 'robot' },
      { t: 'Le enseñás con ejemplos', cv: 'teach' },
      { t: 'Pelea solo: ¿le enseñaste bien?', cv: 'fight' },
    ];
    const close = App.modal(`
      <h1 class="intro-title">Olimpíadas de Robots</h1>
      <div class="intro-cards">${cards.map((c, i) => `<div class="intro-card tilt${i}"><canvas data-intro="${c.cv}" aria-hidden="true"></canvas><div class="intro-n">${i + 1}</div><p>${esc(c.t)}</p></div>`).join('')}</div>
      <div class="center"><button class="btn go big wiggle" id="introGo">¡Empezar!</button></div>
      <div class="center"><button class="link" id="introCode">Ya tengo un robot: poné tu código</button></div>`, (m, cl) => {
      $('#introCode', m).addEventListener('click', () => { if (App.showRestore) App.showRestore(); else App.toast('Sin conexión con la clase.', 2500); });
      $('#introGo', m).addEventListener('click', () => {
        App.S.introSeen = true;
        App.save();
        App.Snd.ding();
        cl();
        if (onClose) onClose();
      });
    }, 'intro');
    const robot = Object.assign({}, App.S.robot);
    const rival = Object.assign({}, C.RIVALS[0].look, C.RIVALS[0].spec);
    $$('canvas[data-intro]').forEach((cv) => {
      const kind = cv.dataset.intro;
      D.register(cv, () => {
        const fc = D.fit(cv);
        if (!fc) return;
        const { ctx, w, h } = fc;
        ctx.clearRect(0, 0, w, h);
        const s = Math.min(w, h) / 30;
        const spark = (x, y, r, col) => {
          ctx.save();
          ctx.fillStyle = col;
          ctx.strokeStyle = D.INK;
          ctx.lineWidth = 2.5;
          D.star(ctx, x, y, r, 4, 0.4);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        };
        if (kind === 'robot') {
          D.drawRobot(ctx, robot, w / 2, h / 2 + 4, -Math.PI / 2, s * 1.6, { mood: 'happy' });
          spark(w * 0.14, h * 0.2, 13, '#FFE66B');
          spark(w * 0.88, h * 0.3, 10, '#8FD3FF');
          spark(w * 0.82, h * 0.82, 12, '#FF9CC8');
        } else if (kind === 'teach') {
          const R = Math.min(w, h) * 0.66, cx = w / 2, cy = h * 0.6, k = R / C.RING_R;
          D.drawRing(ctx, cx, cy, R, { noLines: true });
          D.drawRobot(ctx, rival, cx + 17 * k, cy - 4 * k, Math.PI - 0.2, k * 1.1);
          D.drawRobot(ctx, robot, cx - 17 * k, cy + 3 * k, -0.1, k * 1.1, { mood: 'doubt' });
          D.label(ctx, cx - 17 * k, cy - 14 * k, '¿?', '#FFE66B', D.INK, Math.max(22, h * 0.13));
          ['#E5484D', '#3E7BFA', '#FFC53D'].forEach((c, i) => {
            D.rr(ctx, w / 2 - 66 + i * 46, h - 34, 40, 26, 9);
            ctx.fillStyle = c;
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = D.INK;
            ctx.stroke();
          });
        } else {
          const R = Math.min(w, h) * 0.66, cx = w / 2, cy = h * 0.52, k = R / C.RING_R;
          D.drawRing(ctx, cx, cy, R);
          D.drawRobot(ctx, robot, cx - 16 * k, cy, 0, k * 1.1, { mood: 'angry' });
          D.drawRobot(ctx, rival, cx + 16 * k, cy, Math.PI, k * 1.1, { mood: 'angry' });
          spark(cx, cy, Math.max(14, k * 7), '#FFC53D');
        }
      });
    });
    return close;
  };
})();
