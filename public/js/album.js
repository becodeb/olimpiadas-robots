/* album.js — sticker album ("figuritas"): non-winning achievements matter, so every kid collects. */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons;
  const { $, $$, esc, pct } = App;
  const RIVALS = ['tornado', 'rulo', 'tita', 'ole'];

  let confSig = null, confVal = 0;
  function confidence() {
    const sig = App.S.examples.map((e) => e.id + e.a).join() + App.S.robot.sensores.join();
    if (sig !== confSig) { confSig = sig; confVal = App.S.examples.length >= 4 ? C.doubtStats(App.model()).avg : 0; }
    return confVal;
  }
  const rivalSticker = (id) => ({ id: 'g-' + id, name: 'Le ganaste a ' + App.opp(id).name, rival: id, color: App.opp(id).look.body, test: () => App.won(id) });
  const STICKERS = [
    { id: 'primera', name: 'Primera jugada', icon: 'bulb', color: '#FFC53D', test: () => App.S.stats.taught >= 1 },
    { id: 'cinco', name: '5 jugadas', text: '5', color: '#3E7BFA', test: () => App.S.stats.taught >= 5 },
    { id: 'quince', name: '15 jugadas', text: '15', color: '#8E4EC6', test: () => App.S.stats.taught >= 15 },
    { id: 'estilo', name: 'Con nombre y estilo', icon: 'paint', color: '#E93D82', test: () => !!(App.S.flags.named && App.S.flags.styled) },
    { id: 'duelo', name: 'Primer duelo', icon: 'ring', color: '#FF8A3D', test: () => App.S.history.length >= 1 },
    { id: 'victoria', name: 'Primera victoria', icon: 'trophy', color: '#FFC53D', test: () => App.S.history.some((h) => h.w === 1) },
    { id: 'ole', name: '¡Olé!', icon: 'horns', color: '#E5484D', test: () => !!App.S.flags.ole },
    { id: 'corregiste', name: 'Corregiste una jugada', icon: 'pencil', color: '#30A46C', test: () => App.S.stats.corrections >= 1 },
    { id: 'revancha', name: 'Revancha ganada', icon: 'rodear', color: '#14B8A6', test: () => !!App.S.flags.revancha },
    ...RIVALS.map(rivalSticker),
    { id: 'seguro', name: 'Robot seguro', icon: 'esperar', color: '#30A46C', test: () => confidence() >= 0.6 },
    { id: 'seis', name: 'Los 6 movimientos', icon: 'star', color: '#FF8A3D', test: () => Object.keys(App.S.stats.actions).length >= 6 },
    // Liga 2 and the stickers that reward improving and playing at home
    ...App.LIGA2.map(rivalSticker),
    { id: 'liga2', name: 'Liga de campeones completa', icon: 'crown', color: '#FFC53D', test: () => App.liga2Done() },
    { id: 'pila', name: 'Ganaste con la pila de sobra', icon: 'bolt', color: '#30A46C', test: () => !!App.S.flags.pilaSobrada },
    { id: 'cuarenta', name: '40 jugadas', text: '40', color: '#8E4EC6', test: () => App.S.stats.taught >= 40 },
  ];

  function art(st, size) {
    const inner = st.rival ? `<canvas data-sticker-rival="${st.rival}" aria-hidden="true"></canvas>`
      : st.text ? `<span class="s-text">${st.text}</span>` : I.svg(st.icon, size || 54);
    return `<div class="s-art" style="--sc:${st.color}">${inner}</div>`;
  }
  function paintRivals(root) {
    $$('canvas[data-sticker-rival]', root).forEach((cv) => {
      const r = App.opp(cv.dataset.stickerRival);
      D.portrait(cv, Object.assign({}, r.look, r.spec), { fit: 24, heading: Math.PI });
    });
  }

  /* ---------- popups ---------- */
  const queue = [];
  let showing = false;
  function popNext() {
    if (showing || !queue.length) return;
    showing = true;
    const st = queue.shift(), box = $('#stickerPop');
    box.innerHTML = `<div class="pop-card">${art(st, 64)}<div class="pop-t"><span class="pop-new">¡Nueva figurita!</span><b>${esc(st.name)}</b></div></div>`;
    box.hidden = false;
    paintRivals(box);
    App.Snd.sticker();
    let timer = 0;
    const close = () => { clearTimeout(timer); box.hidden = true; box.innerHTML = ''; showing = false; setTimeout(popNext, 250); };
    timer = setTimeout(close, 3600);
  }
  function check() {
    let any = false;
    STICKERS.forEach((st) => {
      if (App.S.stickers[st.id]) return;
      let ok = false;
      try { ok = !!st.test(); } catch (e) { ok = false; }
      if (ok) {
        App.S.stickers[st.id] = Date.now();
        queue.push(st);
        any = true;
      }
    });
    if (any) { App.save(); popNext(); if (App.view === 'album') render(); }
  }
  App.onChange(check);

  /* ---------- the page ---------- */
  const medal = (c) => `<svg class="medal" viewBox="0 0 52 56" aria-hidden="true"><path d="M15 2h22l-5 18H20z" fill="#3E7BFA" stroke="#2A2833" stroke-width="3" stroke-linejoin="round"/><circle cx="26" cy="36" r="16" fill="${c}" stroke="#2A2833" stroke-width="3.2"/><path d="M26 27l2.6 5.4 5.8.7-4.2 4 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.2-4 5.8-.7z" fill="#fff" stroke="#2A2833" stroke-width="2" stroke-linejoin="round"/></svg>`;
  const AWARDS = [['Campeón', '#FFC53D', 'el que más gana'], ['Mejor diseño', '#E93D82', 'el más lindo'], ['El que más mejoró', '#30A46C', 'aprendió de perder'], ['Mejor estratega', '#3E7BFA', 'gana con pocos ejemplos'], ['Jugada más graciosa', '#FF8A3D', 'la que hizo reír']];

  function render() {
    const S = App.S, R = S.robot, m = App.model();
    if (RIVALS.every((id) => App.won(id))) S.flags.albumSeen = true;
    const got = STICKERS.filter((s) => S.stickers[s.id]).length;
    const per = C.personality(m, R.herramienta), ds = C.doubtStats(m);
    let wins = 0, draws = 0, losses = 0;
    RIVALS.forEach((id) => { const b = App.bestResult(id); if (b === 1) wins++; else if (b === 0) draws++; else if (b === -1) losses++; });
    const st = C.specStats(R);
    $('#v-album').innerHTML = `
      <div class="league-head"><h2 class="page-title">Figuritas</h2><span class="count-chip">${got} de ${STICKERS.length}</span></div>
      <div class="card tape album" aria-label="Álbum de figuritas">
        ${STICKERS.map((s, i) => S.stickers[s.id]
          ? `<div class="slot got tilt${i % 5}" data-sticker="${s.id}">${art(s)}<span class="s-name">${esc(s.name)}</span></div>`
          : `<div class="slot empty" aria-label="Figurita sin conseguir: ${esc(s.name)}">${art(s)}<span class="s-name">${esc(s.name)}</span></div>`).join('')}
      </div>
      ${App.mode === 'clase' ? (App.Net.awardsHTML ? App.Net.awardsHTML() : '') : `<h3 class="sec-title">Premios de la clase</h3>
      <div class="awards">${AWARDS.map((a) => `<div class="card award">${medal(a[1])}<b>${a[0]}</b><span class="small muted">${a[2]}</span></div>`).join('')}</div>`}
      <div class="card tape trophy">
        <canvas id="trophyCv" aria-label="Tu robot"></canvas>
        <div class="stack">
          <span class="kicker">Ficha técnica</span>
          <h2 class="big-name">${esc(R.name)}</h2>
          <div class="row">${App.styleChip(per)}<span class="chip">${wins} G · ${draws} E · ${losses} P</span><span class="chip">${S.examples.length} ejemplos</span></div>
          ${App.personaBar(per)}
          <div class="spec-grid">
            <div><span>Tracción</span><b>${C.findPart('traccion', R.traccion).name}</b></div>
            <div><span>Herramienta</span><b>${C.findPart('herramienta', R.herramienta).name}</b></div>
            <div><span>Batería</span><b>${C.findPart('bateria', R.bateria).name}</b></div>
            <div><span>Peso</span><b class="num">${st.weight} g</b></div>
            <div><span>Sensores</span><b>${R.sensores.map(App.sensorName).join(', ') || 'ninguno'}</b></div>
            <div><span>Seguridad</span><b class="num">${pct(ds.avg)} %</b></div>
          </div>
        </div>
      </div>
      <p class="center"><button class="link" id="resetAll">Borrar todo y empezar de cero</button></p>`;
    D.portrait($('#trophyCv'), R, { fit: 26, mood: 'happy' });
    paintRivals($('#v-album'));
    $('#resetAll').addEventListener('click', () => App.modal(
      '<h3 class="modal-t">¿Borrar todo?</h3><p>Se borran tu robot, tus jugadas y tus figuritas.</p><div class="row center"><button class="btn" id="yesReset">Sí, borrar</button><button class="btn go" data-close>Cancelar</button></div>',
      (mm, close) => $('#yesReset', mm).addEventListener('click', () => {
        try { localStorage.removeItem(App.STORE_KEY); } catch (e) { /* ignore */ }
        App.reset();
        close();
        location.reload();
      })));
  }
  App.Album = { check, STICKERS };
  App.views.album = { render };
})();
