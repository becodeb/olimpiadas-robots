/* copa.js — the student's Copa view (bracket, "your path", live match in sync with the server clock, bets, cheers)
   and the awards ceremony. Plugs into clase.js through App.Copa. */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons, K = window.ClassKit, Net = App.Net;
  const { $, $$, esc } = App;
  if (App.demo) return; // the demo has no class, so no Copa

  const Cup = { sig: '', nowSig: '', pathSig: '', noteSig: '', showAll: false, theater: null, theaterId: null, recs: new Map(), loading: new Set(), pick: {}, cheerLock: 0, settleAsked: new Set() };
  const CHEERS = [
    { kind: 'vamos', icon: 'bolt', label: '¡Vamos!', color: '#FFC53D' },
    { kind: 'ole', icon: 'horns', label: '¡Olé!', color: '#E5484D' },
    { kind: 'uh', icon: 'uh', label: '¡Uhhh!', color: '#8E4EC6' },
    { kind: 'aplauso', icon: 'clap', label: 'Aplausos', color: '#30A46C' },
  ];
  const cheerOf = (k) => CHEERS.find((c) => c.kind === k) || CHEERS[0];
  const myId = () => Net.myId();
  const nowS = () => Net.serverNow();
  const cupShown = () => App.view === 'clase' && !!$('#v-clase .cup');

  /* ---------- helpers ---------- */
  function portraitOf(cv, look, o) {
    D.portrait(cv, look, Object.assign({ fit: 27 }, o || {}));
  }
  function stopTheater() {
    if (Cup.theater) { Cup.theater.stop(); Cup.theater = null; }
    Cup.theaterId = null;
  }
  async function fetchMatch(id) {
    const r = await Net.api('GET', `/api/clases/${Net.code}/torneo/partido/${encodeURIComponent(id)}`);
    return r.ok ? r.json : null;
  }
  /* My robot's level in the cup: 3 cuartos, 4 semis, 5 final, 6 champion (for the stickers). */
  function updateReach() {
    const view = Net.torneo;
    if (!view) return;
    const st = K.cupStatus(view, myId());
    if (st.kind === 'none') return;
    const n = K.inRound(view.rounds, st.round);
    const lvl = st.kind === 'champion' ? 6 : n <= 2 ? 5 : n <= 4 ? 4 : n <= 8 ? 3 : 0;
    if (lvl > (App.S.flags.reach || 0)) { App.S.flags.reach = lvl; App.changed(); }
  }

  /* ---------- the Copa screen ---------- */
  function skeleton(host, fromPremios) {
    host.innerHTML = `<div class="cup">
      <div class="cup-head"><h2 class="page-title">${I.svg('trophy', 44)} La Copa</h2>${fromPremios ? '<button class="btn small ghost" id="cupBack">Volver a los premios</button>' : ''}</div>
      <div id="cupNote"></div>
      <div id="cupNow"></div>
      <div class="card tape cup-bracket">
        <div class="bk-bar"><h3>La llave</h3><button class="btn small ghost" id="bkToggle" aria-pressed="false">Toda la llave</button></div>
        <div class="bk-scroll"><canvas id="bkCv" aria-label="La llave de la Copa"></canvas></div>
      </div>
      <div id="cupPath"></div>
      <div id="floaters" aria-hidden="true"></div>
    </div>`;
    Cup.sig = Cup.nowSig = Cup.pathSig = Cup.noteSig = '';
    host._premios = null;
    $('#bkToggle').addEventListener('click', () => {
      Cup.showAll = !Cup.showAll;
      $('#bkToggle').setAttribute('aria-pressed', Cup.showAll);
      $('#bkToggle').textContent = Cup.showAll ? 'Solo lo importante' : 'Toda la llave';
      Cup.sig = '';
      update();
    });
    const back = $('#cupBack');
    if (back) back.addEventListener('click', () => { Net.showCup = false; App.views.clase.render(); });
    host.onclick = (e) => {
      const pick = e.target.closest('[data-pick]'), amt = e.target.closest('[data-amt]'), ch = e.target.closest('[data-cheer]'), see = e.target.closest('[data-see]');
      if (pick && !pick.disabled) { Cup.pick[pick.dataset.m] = pick.dataset.pick; App.Snd.click(); Cup.nowSig = ''; update(); }
      else if (amt && !amt.disabled) bet(amt.dataset.m, +amt.dataset.amt);
      else if (ch && !ch.disabled) cheer(ch.dataset.cheer);
      else if (see) seeMatch(see.dataset.see);
    };
  }

  function renderCup(host) {
    if (!$('.cup', host)) skeleton(host, Net.phase === 'premios');
    update();
  }
  function leaveCup() {
    stopTheater();
  }

  function noteHTML(view) {
    const id = myId();
    if (!id) return '<div class="sticky tilt2"><div class="sticky-t">' + I.svg('trophy', 40) + '<span>Estás mirando la Copa</span></div></div>';
    const st = K.cupStatus(view, id);
    if (st.kind === 'none') return `<div class="sticky tilt2"><div class="sticky-t">${I.svg('flag', 40)}<span>Tu robot no entró a la Copa: no tenía jugadas. ¡Mirá los partidos!</span></div></div>`;
    const R = view.rounds;
    const seeBtn = (m) => (m ? `<button class="btn go" data-see="${m.id}">Ver tu pelea</button>` : '');
    const done = st.mine.filter((m) => m.winner !== undefined && m.winner !== null && !m.bye);
    const lastDone = done[done.length - 1];
    if (st.kind === 'champion') return `<div class="sticky tilt2 champ"><div class="sticky-t">${I.svg('crown', 46)}<span>¡Tu robot es el CAMPEÓN!</span></div>${seeBtn(lastDone)}</div>`;
    const word = K.roundWord(R, st.round);
    const sub = st.kind === 'out' ? `Ahí lo frenó ${esc(view.players[st.last.winner].name)}` : st.won ? 'Esperá su próximo partido' : 'Esperá su partido';
    return `<div class="sticky tilt2"><span class="kicker">Tu robot</span><div class="sticky-t">${I.svg('medal', 40)}<span>¡Llegó a ${word}!</span></div><p class="sub">${sub}</p>${seeBtn(lastDone)}</div>`;
  }

  function pathHTML(view) {
    const id = myId();
    if (!id) return '';
    const st = K.cupStatus(view, id);
    if (st.kind === 'none') return '';
    const rows = st.mine.filter((m) => !m.bye && m.winner !== undefined && m.winner !== null);
    if (!rows.length) return '';
    return `<h3 class="sec-title">Tu camino</h3><div class="card path">${rows.map((m) => {
      const other = m.a === id ? m.b : m.a;
      const won = m.winner === id;
      return `<div class="path-row"><b class="rn">${K.roundName(view.rounds, m.round)}</b>
        <canvas data-pc="${m.id}:me" aria-hidden="true"></canvas><span class="vs">vs</span><canvas data-pc="${m.id}:${other}" aria-hidden="true"></canvas>
        <span class="path-name">${esc(view.players[other].name)}</span>
        <span class="stamp-mini ${won ? 'win' : 'lose'}">${won ? '¡Ganó!' : 'Perdió'}</span>
        <button class="btn small" data-see="${m.id}">Ver</button></div>`;
    }).join('')}</div>`;
  }

  function update() {
    const host = $('#v-clase');
    if (!host || !$('.cup', host)) return;
    const view = Net.torneo;
    if (!view) {
      $('#cupNote').innerHTML = '<div class="sticky tilt1"><div class="sticky-t">' + I.svg('trophy', 40) + '<span>Armando la llave…</span></div></div>';
      return;
    }
    const now = nowS();
    // note
    const note = noteHTML(view);
    if (note !== Cup.noteSig) { $('#cupNote').innerHTML = Cup.noteSig = note; }
    // live panel
    updateNow(view, now);
    // bracket
    const R = view.rounds;
    const from = Cup.showAll ? 0 : Math.max(0, R - 3);
    const w = $('.bk-scroll', host).clientWidth;
    const sig = [from, w, myId(), view.matches.map((m) => (m.live ? K.liveState(m, now) : m.state) + (m.a || '') + (m.b || '') + (m.winner || '')).join(',')].join('|');
    if (sig !== Cup.sig) {
      Cup.sig = sig;
      K.drawBracket($('#bkCv'), view, { me: myId(), fromRound: from, slotH: Cup.showAll ? 30 : 38, minCw: 118, now });
    }
    // path
    const path = pathHTML(view);
    if (path !== Cup.pathSig) {
      Cup.pathSig = path;
      $('#cupPath').innerHTML = path;
      $$('canvas[data-pc]', host).forEach((cv) => {
        const [mid, pid] = cv.dataset.pc.split(':');
        const look = pid === 'me' ? view.players[myId()].look : view.players[pid].look;
        portraitOf(cv, look, { fit: 24 });
      });
    }
  }

  /* ---------- live panel ---------- */
  function currentLive(view, now) {
    const lives = view.matches.filter((m) => m.live);
    for (const m of lives) {
      const st = K.liveState(m, now);
      if (st !== 'terminado') return { m, st };
    }
    return lives.length ? { m: lives[lives.length - 1], st: 'terminado' } : null;
  }
  const sideName = (view, m, s) => esc(view.players[s === 'a' ? m.a : m.b].name);

  function sidesHTML(view, m, pick, mode) {
    const tile = (s) => {
      const pid = s === 'a' ? m.a : m.b;
      const on = pick === s;
      const tag = mode === 'bet' ? 'button' : 'div';
      return `<${tag} class="side ${on ? 'on' : ''}" ${mode === 'bet' ? `data-pick="${s}" data-m="${m.id}" aria-pressed="${on}" aria-label="Apostar por ${esc(view.players[pid].name)}"` : ''}>
        <canvas data-sc="${pid}" aria-hidden="true"></canvas><b>${esc(view.players[pid].name)}</b>${on ? `<span class="tick">${I.svg('check', 22)}</span>` : ''}</${tag}>`;
    };
    return `<div class="bet-sides">${tile('a')}<span class="vs">VS</span>${tile('b')}</div>`;
  }
  function paintSides(root, view) {
    $$('canvas[data-sc]', root).forEach((cv) => portraitOf(cv, view.players[cv.dataset.sc].look, { fit: 24 }));
  }
  function cheersHTML() {
    if (!myId()) return '';
    return `<div class="cheers" role="group" aria-label="Alentar">${CHEERS.map((c) => `<button class="cheer" data-cheer="${c.kind}" style="--c:${c.color}">${I.svg(c.icon, 44)}<b>${c.label}</b></button>`).join('')}</div>`;
  }

  function updateNow(view, now) {
    const box = $('#cupNow');
    const cur = currentLive(view, now);
    if (!cur) { if (box.innerHTML) box.innerHTML = ''; stopTheater(); return; }
    const { m, st } = cur;
    const myBet = Net.myBets[m.id];
    const pick = Cup.pick[m.id] || (myBet && myBet.pick) || null;
    const label = K.roundName(view.rounds, m.round);
    const sig = [m.id, st, m.a, m.b, m.winner, pick, myBet ? myBet.amount + myBet.pick + myBet.delta : '', Net.points].join('|');
    if (sig === Cup.nowSig) {
      if (st === 'jugando' && !Cup.theater && !Cup.starting) startTheater(view, m);
      tickNow(m, st, now);
      return;
    }
    Cup.nowSig = sig;
    stopTheater(); // the stage node is rebuilt below; a live match restarts at the right second
    if (st === 'oculto') {
      box.innerHTML = `<div class="card tape nowcard"><h3>${label}</h3><p class="muted">Enseguida se sabe quién juega…</p></div>`;
    } else if (st === 'proximo') {
      box.innerHTML = `<div class="card tape nowcard"><div class="bet-head"><h3>Ahora viene: ${label}</h3><span class="chip">Apuestas en <b id="nowCd" class="num"></b></span></div>${sidesHTML(view, m, null, 'show')}</div>`;
      paintSides(box, view);
    } else if (st === 'apuestas') {
      const amts = [10, 25, 50];
      box.innerHTML = `<div class="card tape nowcard betcard"><div class="bet-head"><h3>${label}: ¿quién gana?</h3><span class="chip">Cierra en <b id="nowCd" class="num"></b></span></div>
        ${myId() ? sidesHTML(view, m, pick, 'bet') : sidesHTML(view, m, null, 'show')}
        ${myId() ? `<div class="bet-amts ${pick ? '' : 'wait'}"><span class="q">${pick ? '¿Cuántos puntos?' : 'Tocá al que creés que gana'}</span>${amts.map((a) => `<button class="coin" data-amt="${a}" data-m="${m.id}" ${!pick || a > Net.points ? 'disabled' : ''}>${I.svg('coin', 34)}<b>${a}</b></button>`).join('')}</div>
        <p class="bet-note">${I.svg('coin', 20)} Tenés <b class="num">${Net.points}</b> puntos de analista${myBet ? ` · <span class="ok">Apostaste ${myBet.amount} a ${esc(view.players[myBet.pick === 'a' ? m.a : m.b].name)}</span>` : ''}</p>` : ''}
        </div>`;
      paintSides(box, view);
    } else if (st === 'jugando') {
      box.innerHTML = `<div class="card tape nowcard live"><div class="bet-head"><h3>${label}: ¡en vivo!</h3>${myBet ? `<span class="chip">${I.svg('coin', 18)} ${myBet.amount} a ${esc(view.players[myBet.pick === 'a' ? m.a : m.b].name)}</span>` : ''}</div>
        <div id="liveStage"></div>${cheersHTML()}</div>`;
      startTheater(view, m);
    } else {
      const winName = esc(view.players[m.winner].name);
      const delta = myBet && myBet.delta !== null && myBet.delta !== undefined ? myBet.delta : null;
      box.innerHTML = `<div class="card tape nowcard done"><h3>${label}</h3><div class="winner"><canvas data-sc="${m.winner}" aria-hidden="true"></canvas><div><span class="kicker">Ganó</span><b class="big-name">${winName}</b></div></div>
        ${myBet ? `<p class="bet-note">${delta === null ? 'Contando tus puntos…' : delta > 0 ? `<span class="ok">¡Acertaste! +${delta} puntos</span>` : delta < 0 ? `<span class="bad">Esta vez no: ${delta} puntos</span>` : 'Sin ganancia esta vez'}</p>` : ''}</div>`;
      paintSides(box, view);
      if (myBet && (myBet.delta === null || myBet.delta === undefined) && !Cup.settleAsked.has(m.id)) {
        Cup.settleAsked.add(m.id);
        setTimeout(() => Net.loadPrivate(), 900);
      }
    }
    tickNow(m, st, now);
  }
  function tickNow(m, st, now) {
    const cd = $('#nowCd');
    if (!cd) return;
    cd.textContent = Math.max(0, Math.ceil(((st === 'proximo' ? m.betOpensAt : m.startsAt) - now) / 1000)) + ' s';
  }

  async function startTheater(view, m) {
    if (Cup.theaterId === m.id && Cup.theater) return;
    stopTheater();
    Cup.theaterId = m.id;
    Cup.starting = true;
    let rec = Cup.recs.get(m.id);
    try {
      if (!rec) {
        for (let i = 0; i < 4 && !rec; i++) {
          const r = await fetchMatch(m.id);
          if (r && r.recording) { rec = r.recording; Cup.recs.set(m.id, rec); }
          else await new Promise((res) => setTimeout(res, 600));
          if (Cup.theaterId !== m.id) return;
        }
      }
    } finally {
      Cup.starting = false;
    }
    const stage = $('#liveStage');
    if (!rec || !stage || Cup.theaterId !== m.id) { if (Cup.theaterId === m.id) Cup.theaterId = null; return; }
    Cup.theater = App.Ring.playRec(rec, {
      me: -1, host: stage, clock: () => (nowS() - m.startsAt) / 1000,
      onEnd: () => {
        const card = $('#liveStage #arenaCard');
        const winner = m.winner || (Net.torneo && (Net.torneo.matches.find((x) => x.id === m.id) || {}).winner);
        const w = rec.winner >= 0 ? rec.names[rec.winner] : '';
        if (!card) return;
        const el = document.createElement('div');
        el.className = 'end-overlay';
        el.innerHTML = `<div class="end-box"><div class="stamp-res win" role="status">¡${esc(w || 'Fin')}!</div><div class="score num">${rec.wins[0]} – ${rec.wins[1]}</div></div>`;
        card.appendChild(el);
        void winner;
      },
    });
  }

  /* ---------- actions ---------- */
  async function bet(matchId, amount) {
    const pick = Cup.pick[matchId] || (Net.myBets[matchId] && Net.myBets[matchId].pick);
    if (!pick) return;
    const r = await Net.mine('POST', '/apuestas', { player: myId(), match: matchId, pick, amount });
    if (!r.ok) {
      App.Snd.nope();
      App.toast((r.json && r.json.error) || 'No se pudo apostar.', 3000);
      return;
    }
    Net.myBets[matchId] = { pick, amount, delta: null };
    App.Snd.ding();
    Cup.nowSig = '';
    update();
  }
  let floatN = 0;
  function floatCheer(kind, name, mineFlag) {
    const box = $('#floaters') || document.body;
    if (box.children.length > 24) return;
    const c = cheerOf(kind);
    const el = document.createElement('div');
    el.className = 'floater' + (mineFlag ? ' mine' : '');
    el.style.setProperty('--c', c.color);
    el.style.left = 6 + Math.random() * 84 + '%';
    el.style.animationDelay = (floatN++ % 3) * 0.05 + 's';
    el.innerHTML = `${I.svg(c.icon, 40)}${name ? `<span>${esc(name)}</span>` : ''}`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }
  async function cheer(kind) {
    if (!myId() || Date.now() < Cup.cheerLock) return;
    Cup.cheerLock = Date.now() + 1500;
    const btns = $$('[data-cheer]');
    btns.forEach((b) => (b.disabled = true));
    setTimeout(() => $$('[data-cheer]').forEach((b) => (b.disabled = false)), 1500);
    floatCheer(kind, '', true);
    App.Snd.pop();
    App.S.flags.cheered = true;
    App.changed();
    await Net.mine('POST', '/porras', { player: myId(), kind });
  }
  async function seeMatch(id) {
    const r = await fetchMatch(id);
    if (!r || !r.recording) return App.toast('Ese partido todavía no se puede ver.', 2500);
    const m = r.match;
    const idx = m.a === myId() ? 0 : m.b === myId() ? 1 : -1;
    Net.playRecording(r.recording, idx < 0 ? 0 : idx);
  }

  /* ---------- awards ---------- */
  const AWARDS = [
    ['campeon', 'Campeón', 'crown', '#FFC53D'],
    ['mejorDiseno', 'Mejor diseño', 'heart', '#E93D82'],
    ['masMejoro', 'El que más mejoró', 'bolt', '#30A46C'],
    ['estratega', 'Mejor estratega', 'brain', '#3E7BFA'],
    ['graciosa', 'Jugada más graciosa', 'mic', '#FF8A3D'],
    ['alentador', 'El más alentador', 'horns', '#E5484D'],
  ];
  function awardsHTML() {
    const a = Net.awards;
    if (!a) return '';
    const id = myId();
    const cards = AWARDS.filter(([k]) => a[k]).map(([k, title, icon, color], i) => {
      const w = a[k];
      return `<article class="award-card tilt${i % 5} ${w.player === id ? 'mine' : ''}" style="--ac:${color};--i:${i}">
        <header>${I.svg(icon, 30)}<b>${title}</b></header>
        <canvas data-aw="${k}" aria-hidden="true"></canvas>
        <h3>${esc(w.name)}</h3><p>${esc(w.text)}</p>${w.player === id ? '<span class="stamp-mini win">¡VOS!</span>' : ''}</article>`;
    });
    return cards.length ? `<div class="awards-grid">${cards.join('')}</div>` : '';
  }
  Net.awardsHTML = function () {
    const html = awardsHTML();
    return html ? `<h3 class="sec-title">Premios de la clase</h3>${html.replace(/<canvas[^>]*><\/canvas>/g, '')}` : '';
  };
  function renderPremios(host) {
    stopTheater();
    const me = Net.me();
    const html = `<div class="premios">
      <div class="sticky tilt1"><span class="kicker">Premios</span><div class="sticky-t">${I.svg('trophy', 46)}<span>¡Los premios de la clase!</span></div></div>
      ${Net.awards ? awardsHTML() || '<p class="muted center">Esta vez no hubo premios.</p>' : '<p class="muted center">Buscando los premios…</p>'}
      ${me ? `<div class="card tape trophy mine-card"><canvas id="meAward" aria-label="Tu robot"></canvas><div class="stack"><span class="kicker">Tu ficha</span><h2 class="big-name">${esc(me.robot.name)}</h2>
        <div class="row">${me.style && C.STYLES[me.style] ? `<span class="style-chip" style="background:${C.STYLES[me.style].color};color:${me.style === 'torero' ? '#2A2833' : '#fff'}">${C.STYLES[me.style].name}</span>` : ''}<span class="chip">${me.wins} G · ${me.draws} E · ${me.losses} P</span><span class="chip">${me.nEx} jugadas</span></div></div></div>` : ''}
      <div class="row center"><button class="btn" id="seeCup">Ver la llave</button><button class="btn go big" id="seeAlbum">Mis figuritas</button></div></div>`;
    if (host._premios !== html || !$('.premios', host)) {
      host.innerHTML = host._premios = html;
      $$('canvas[data-aw]', host).forEach((cv) => {
        const w = Net.awards[cv.dataset.aw];
        if (w) portraitOf(cv, w.robot, { fit: 24, mood: 'happy' });
      });
      if (me) portraitOf($('#meAward'), me.robot, { fit: 26, mood: 'happy' });
      $('#seeCup', host).addEventListener('click', () => { Net.showCup = true; App.views.clase.render(); });
      $('#seeAlbum', host).addEventListener('click', () => App.go('album'));
      host.onclick = null;
    }
  }

  /* ---------- hooks used by clase.js ---------- */
  App.Copa = {
    renderCup, renderPremios, leaveCup,
    onTorneo() { Cup.sig = ''; Cup.nowSig = ''; updateReach(); if (cupShown()) update(); },
    onBets(d) { const m = Net.torneo && Net.torneo.matches.find((x) => x.id === d.match); if (m) m.bets = d.bets; },
    onPorra(d) {
      if (d.player === myId()) return;
      if (cupShown()) floatCheer(d.kind, d.robot, false);
    },
    afterChange() { if (cupShown()) update(); if (App.view !== 'clase') stopTheater(); },
    tick() { if (cupShown()) update(); },
  };
  let rt = 0;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { Cup.sig = ''; if (cupShown()) update(); }, 150); });
})();
