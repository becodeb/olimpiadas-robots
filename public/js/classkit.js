/* classkit.js — pieces shared by the student app and the projector: bracket drawing ("la llave"), class-goal thermometer,
   clock helpers and the cup status of a robot. Needs core.js, draw.js and icons.js. */
(function () {
  'use strict';
  const C = window.Core, D = window.Draw;
  const MILESTONES = [100, 200, 300, 400];
  const ROUND_NAMES = { 2: 'Final', 4: 'Semifinal', 8: 'Cuartos', 16: 'Octavos', 32: 'Dieciseisavos' };
  const ROUND_WORD = { 2: 'la final', 4: 'semis', 8: 'cuartos', 16: 'octavos', 32: 'dieciseisavos' };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const fmtTime = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  /* robots playing in round r of an R-round cup */
  const inRound = (R, r) => 2 ** (R - r);
  const roundName = (R, r) => ROUND_NAMES[inRound(R, r)] || 'Ronda ' + (r + 1);
  const roundWord = (R, r) => ROUND_WORD[inRound(R, r)] || 'la ronda ' + (r + 1);

  function thermoHTML(n) {
    const pct = Math.min(100, (n / MILESTONES[MILESTONES.length - 1]) * 100);
    return `<div class="thermo" role="img" aria-label="Entre todos enseñaron ${n} jugadas">
      <div class="thermo-t">Entre todos enseñaron <b class="num">${n}</b> jugadas</div>
      <div class="tube"><i class="fill" style="width:${pct}%"></i>${MILESTONES.map((m) => `<span class="ms ${n >= m ? 'on' : ''}" style="left:${(m / MILESTONES[MILESTONES.length - 1]) * 100}%"><b>${m}</b></span>`).join('')}</div>
    </div>`;
  }

  /* State of a live match from its clock (the server's view may be a little stale). */
  function liveState(m, now) {
    if (!m.live || m.state === 'oculto' || m.state === 'bye') return m.state;
    return now < m.betOpensAt ? 'proximo' : now < m.startsAt ? 'apuestas' : now < m.endsAt ? 'jugando' : 'terminado';
  }

  /* How far a robot got: { kind: 'none' | 'playing' | 'out' | 'champion', round, last (its last visible match) }. */
  function cupStatus(view, id) {
    if (!view || !id || !view.players[id]) return { kind: 'none' };
    const mine = view.matches.filter((m) => m.state !== 'oculto' && (m.a === id || m.b === id)).sort((x, y) => x.round - y.round);
    if (!mine.length) return { kind: 'none' };
    const last = mine[mine.length - 1];
    const R = view.rounds;
    if (last.winner === undefined || last.winner === null) return { kind: 'playing', round: last.round, last, mine };
    if (last.winner !== id) return { kind: 'out', round: last.round, last, mine };
    if (last.round === R - 1) return { kind: 'champion', round: last.round, last, mine };
    return { kind: 'playing', round: last.round + 1, last, mine, won: true };
  }

  /* ---------- bracket ---------- */
  function layout(view, o) {
    const R = view.rounds, from = Math.max(0, Math.min(o.fromRound || 0, R - 1)), cols = R - from;
    const slotH = o.slotH || 30, mh = slotH * 2 + 16;
    const m0 = view.size / 2 ** (from + 1);
    return { R, from, cols, slotH, mh, m0, H: m0 * mh + 10 };
  }

  function wob(seed, amp) {
    return (D.hash(seed * 12.9898) - 0.5) * 2 * amp;
  }

  /**
   * Draws the cup bracket into a canvas. o: { me, fromRound, slotH, minCw, now, big, fit (fit to the canvas box, no scroll) }
   * Match states come from the server view; live matches are refreshed with `now`.
   */
  function drawBracket(cv, view, o) {
    o = o || {};
    const L = layout(view, o);
    const parent = cv.parentElement;
    const avail = parent ? parent.clientWidth : 600;
    const minCw = o.minCw || 120;
    const width = o.fit ? avail : Math.max(avail, L.cols * minCw);
    cv.style.width = width + 'px';
    cv.style.height = L.H + 'px';
    const fc = D.fit(cv);
    if (!fc) return L;
    const { ctx, w } = fc;
    ctx.clearRect(0, 0, w, L.H);
    const cw = w / L.cols, slotH = L.slotH;
    const fs = Math.max(12, Math.min(o.big ? 34 : 26, slotH * 0.5));
    const mcount = (r) => view.size / 2 ** (r + 1);
    const cy = (r, i) => (i + 0.5) * (L.H / mcount(r));
    const colX = (r) => (r - L.from) * cw;
    const byId = new Map(view.matches.map((m) => [m.id, m]));
    const now = o.now === undefined ? Date.now() : o.now;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const mineLine = (m) => o.me && m.winner === o.me && (m.a === o.me || m.b === o.me);
    const drawLink = (m, hot) => {
      if (m.round + 1 >= L.R) return;
      const x1 = colX(m.round) + cw - 22, y1 = cy(m.round, m.idx);
      const x2 = colX(m.round + 1) + 6, y2 = cy(m.round + 1, m.idx >> 1);
      const xm = x1 + (x2 - x1) * 0.5, s = m.round * 31 + m.idx;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(xm + wob(s, 1.5), y1 + wob(s + 1, 1.2));
      ctx.lineTo(xm + wob(s + 2, 1.5), y2 + wob(s + 3, 1.2));
      ctx.lineTo(x2, y2);
      ctx.lineWidth = hot ? 6 : 3;
      ctx.strokeStyle = hot ? '#3E7BFA' : D.INK;
      ctx.stroke();
    };
    // lines first (mine on top), then slots
    view.matches.forEach((m) => { if (m.round >= L.from && !mineLine(m)) drawLink(m, false); });
    view.matches.forEach((m) => { if (m.round >= L.from && mineLine(m)) drawLink(m, true); });

    const slot = (x, y, pid, m, side) => {
      const sw = cw - 28;
      const info = pid ? view.players[pid] : null;
      const decided = m.winner !== undefined && m.winner !== null;
      const won = decided && pid && m.winner === pid, lost = decided && pid && m.winner !== pid;
      const st = m.live ? liveState(m, now) : m.state;
      const hot = pid && (st === 'apuestas' || st === 'jugando');
      ctx.save();
      D.rr(ctx, x, y, sw, slotH, slotH * 0.32);
      if (!pid) {
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#8E8A9E';
        ctx.fillStyle = 'rgba(255,255,255,.45)';
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#8E8A9E';
        ctx.font = `${fs}px ${D.FONT_D}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.bye && side === 'b' ? 'pasa directo' : '?', x + sw / 2, y + slotH / 2 + 1);
        ctx.restore();
        return;
      }
      ctx.fillStyle = won ? '#C9F0D6' : lost ? '#EDEAE0' : hot ? '#FFF3A6' : '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = won ? 4 : 3;
      ctx.strokeStyle = o.me === pid ? '#3E7BFA' : lost ? '#8E8A9E' : D.INK;
      if (o.me === pid) ctx.lineWidth = 5;
      ctx.stroke();
      ctx.globalAlpha = lost ? 0.5 : 1;
      D.drawRobot(ctx, info.look, x + slotH * 0.58, y + slotH / 2, -Math.PI / 2, slotH * 0.036, {});
      ctx.fillStyle = lost ? '#5A566B' : D.INK;
      ctx.font = `${fs}px ${D.FONT_D}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tx = x + slotH * 1.12, maxW = sw - slotH * 1.12 - (o.me === pid ? fs * 2.4 : 6);
      let t = info.name;
      while (t.length > 2 && ctx.measureText(t).width > maxW) t = t.slice(0, -1);
      if (t !== info.name) t = t.trimEnd() + '…';
      ctx.fillText(t, tx, y + slotH / 2 + 1);
      ctx.globalAlpha = 1;
      if (o.me === pid) {
        ctx.font = `${fs * 0.8}px ${D.FONT_D}`;
        const tw = ctx.measureText('VOS').width + 8;
        D.rr(ctx, x + sw - tw - 4, y + slotH / 2 - fs * 0.55, tw, fs * 1.1, 6);
        ctx.fillStyle = '#FFC53D';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = D.INK;
        ctx.stroke();
        ctx.fillStyle = D.INK;
        ctx.textAlign = 'center';
        ctx.fillText('VOS', x + sw - tw / 2 - 4, y + slotH / 2 + 1);
      }
      ctx.restore();
    };
    view.matches.forEach((m) => {
      if (m.round < L.from) return;
      const x = colX(m.round) + 6, y = cy(m.round, m.idx);
      slot(x, y - slotH - 2, m.a, m, 'a');
      slot(x, y + 2, m.b, m, 'b');
    });
    void byId;
    return L;
  }

  window.ClassKit = { MILESTONES, ROUND_NAMES, fmtTime, inRound, roundName, roundWord, thermoHTML, liveState, cupStatus, drawBracket, esc };
  void C;
})();
