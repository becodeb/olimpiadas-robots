/* draw.js — hand-drawn cartoon robots, ring and situation pictures on canvas.
   Strokes are drawn twice with a tiny jitter that changes ~8 times a second ("line boil"). */
(function (root) {
  'use strict';
  const INK = '#2A2833';
  const STEEL = '#C9D3E0';
  const FONT_D = '"Caveat Brush", "Segoe Print", "Comic Sans MS", cursive';
  const FONT_B = '"Patrick Hand", "Segoe Print", "Comic Sans MS", cursive';
  const mq = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(mq && mq.matches);

  /* ---------- light mode: slow computers get no line boil, half the particles and 30 fps ---------- */
  let light = false;
  const lightStore = (v) => { try { if (v === undefined) return root.sessionStorage.getItem('olimp-liviano'); root.sessionStorage.setItem('olimp-liviano', v); } catch (e) { return null; } return null; };
  (function initLight() {
    let why = '';
    if (/[?&]liviano(=1|=|&|$)/.test((root.location && root.location.search) || '')) why = 'pedido con ?liviano';
    else if (lightStore() === '1') why = 'decidido antes en esta sesión';
    else if ((root.navigator && root.navigator.hardwareConcurrency || 8) <= 2) why = 'equipo con 2 núcleos o menos';
    if (why) setLight(why);
  })();
  function setLight(why) {
    if (light) return;
    light = true;
    lightStore('1');
    if (root.console) console.info('[liviano] modo liviano activado (' + why + '): sin temblor de líneas, menos partículas, 30 cuadros por segundo');
  }
  const perfWin = { t0: 0, n: 0, last: 0 };
  /* Call once per animation frame with the rAF timestamp: switches to light mode if frames average > 28 ms for ~2 s. */
  function perf(now) {
    if (light) return;
    const dt = now - perfWin.last;
    perfWin.last = now;
    if (dt <= 0 || dt > 250 || document.hidden) { perfWin.t0 = 0; perfWin.n = 0; return; }
    if (!perfWin.t0) { perfWin.t0 = now; perfWin.n = 0; return; }
    perfWin.n++;
    if (now - perfWin.t0 >= 2000) {
      const avg = (now - perfWin.t0) / perfWin.n;
      if (avg > 28) setLight('fotogramas lentos: ' + avg.toFixed(0) + ' ms de media');
      perfWin.t0 = 0;
      perfWin.n = 0;
    }
  }

  /* ---------- line boil ---------- */
  let boilK = 0;
  function frameNo() {
    return reduced() || light ? 0 : Math.floor(performance.now() / 125);
  }
  function hash(n) {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }
  function jit(k) {
    const f = frameNo();
    return [hash(f * 7.13 + k * 3.1) - 0.5, hash(f * 3.77 + k * 1.9 + 9) - 0.5];
  }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function fillStroke(ctx, fill, lw) {
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // second, jittered pass: the hand-drawn "boil"
    const j = jit(boilK++);
    ctx.save();
    ctx.translate(j[0] * lw * 0.9, j[1] * lw * 0.9);
    ctx.globalAlpha *= 0.55;
    ctx.lineWidth = lw * 0.6;
    ctx.stroke();
    ctx.restore();
  }
  function star(ctx, cx, cy, r, n, inner) {
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / n;
      const rr2 = i % 2 ? r * inner : r;
      ctx.lineTo(cx + Math.cos(a) * rr2, cy + Math.sin(a) * rr2);
    }
    ctx.closePath();
  }

  /*
   * Robot drawn in its own units: x points forward, footprint radius ~10.
   * look: {traccion, herramienta, bateria, sensores[], body, accent, face, calco, accesorio}
   */
  function drawRobot(ctx, look, x, y, h, s, o) {
    o = o || {};
    boilK = 0;
    const lw = Math.max(1.8, 0.62 * s) / s;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(h);
    let sc = s * (o.scale || 1);
    if (o.lift) sc *= 1.1;
    ctx.scale(sc, sc);
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (!o.noShadow) {
      ctx.save();
      ctx.fillStyle = 'rgba(42,40,51,0.20)';
      ctx.beginPath();
      ctx.ellipse(1.4 + (o.lift ? 2 : 0), 1.8 + (o.lift ? 2 : 0), 12, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (look.traccion === 'orugas') {
      [-1, 1].forEach((sd) => {
        rr(ctx, -9.5, sd > 0 ? 6.4 : -11.6, 19, 5.2, 2.4);
        fillStroke(ctx, '#4A455E', lw);
        ctx.strokeStyle = '#8A84A8';
        ctx.lineWidth = lw * 0.8;
        for (let i = -8; i <= 8; i += 2.2) {
          ctx.beginPath();
          ctx.moveTo(i, sd > 0 ? 7.2 : -10.8);
          ctx.lineTo(i, sd > 0 ? 10.8 : -7.2);
          ctx.stroke();
        }
      });
    } else {
      [-1, 1].forEach((sd) => {
        rr(ctx, -4.6, sd > 0 ? 6.6 : -11, 9.2, 4.4, 1.8);
        fillStroke(ctx, '#3A364C', lw);
        ctx.strokeStyle = '#7A7498';
        ctx.lineWidth = lw * 0.8;
        for (let i = -3; i <= 3; i += 2) {
          ctx.beginPath();
          ctx.moveTo(i, sd > 0 ? 7.3 : -10.3);
          ctx.lineTo(i + 0.8, sd > 0 ? 10.3 : -7.3);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, sd > 0 ? 8.8 : -8.8, 1, 0, Math.PI * 2);
        ctx.fillStyle = '#FFC53D';
        ctx.fill();
      });
    }

    const tool = look.herramienta;
    if (tool === 'pala') {
      ctx.beginPath();
      ctx.moveTo(6.5, -6.4);
      ctx.lineTo(13.6, -9.4);
      ctx.lineTo(13.6, 9.4);
      ctx.lineTo(6.5, 6.4);
      ctx.closePath();
      fillStroke(ctx, STEEL, lw);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = lw * 0.9;
      ctx.beginPath();
      ctx.moveTo(12.6, -8);
      ctx.lineTo(12.6, 8);
      ctx.stroke();
    } else if (tool === 'brazo') {
      const open = o.grab ? 0.2 : 1;
      [-1, 1].forEach((sd) => {
        ctx.beginPath();
        ctx.moveTo(6, sd * 2.4);
        ctx.quadraticCurveTo(11, sd * (5 + 2 * open), 14, sd * (2.4 + 1.6 * open));
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = look.accent;
        ctx.stroke();
      });
      rr(ctx, 5.2, -2.6, 3.6, 5.2, 0.8);
      fillStroke(ctx, '#3E7BFA', lw);
    } else {
      rr(ctx, 7, -9.6, 3.8, 19.2, 1.8);
      fillStroke(ctx, look.accent, lw);
      ctx.fillStyle = INK;
      [-6, 6].forEach((yy) => {
        ctx.beginPath();
        ctx.arc(8.9, yy, 0.7, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    rr(ctx, -8.2, -7.2, 16.4, 14.4, 3.4);
    fillStroke(ctx, look.body, lw * 1.25);
    ctx.save();
    ctx.globalAlpha = (o.alpha ?? 1) * 0.25;
    rr(ctx, -6.8, -6, 13.6, 3, 1.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    if (look.bateria === 'grande') {
      rr(ctx, -7.6, -4, 4.4, 8, 1);
      fillStroke(ctx, '#B5F23D', lw);
    } else {
      rr(ctx, -7.2, -2.6, 2.6, 5.2, 0.8);
      fillStroke(ctx, '#B5F23D', lw);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw * 0.9;
    const bx = look.bateria === 'grande' ? -5.4 : -5.9;
    ctx.beginPath();
    ctx.moveTo(bx - 0.9, 0);
    ctx.lineTo(bx + 0.9, 0);
    ctx.moveTo(bx, -0.9);
    ctx.lineTo(bx, 0.9);
    ctx.stroke();

    const sens = look.sensores || [];
    if (sens.includes('linea')) {
      [-1, 1].forEach((sd) => {
        rr(ctx, 5.6, sd * 5.6 - 1.1, 2.2, 2.2, 0.5);
        fillStroke(ctx, '#2A2833', lw * 0.7);
        ctx.beginPath();
        ctx.arc(6.7, sd * 5.6, 0.55, 0, Math.PI * 2);
        ctx.fillStyle = '#FF3B3B';
        ctx.fill();
      });
    }
    if (sens.includes('lateral')) {
      [-1, 1].forEach((sd) => {
        rr(ctx, 4.4, sd > 0 ? 6.4 : -8.4, 2.4, 2, 0.6);
        fillStroke(ctx, '#8E4EC6', lw * 0.8);
      });
    }
    if (sens.includes('corriente')) {
      rr(ctx, -2.8, 3.4, 2.6, 2.6, 0.5);
      fillStroke(ctx, '#30A46C', lw * 0.7);
      ctx.fillStyle = '#E9FFE9';
      ctx.font = 'bold 2px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('A', -1.5, 4.75);
    }
    if (sens.includes('ultra')) {
      rr(ctx, 5.4, -4.8, 2.4, 9.6, 0.8);
      fillStroke(ctx, '#3E7BFA', lw * 0.8);
      [-2.5, 2.5].forEach((yy) => {
        ctx.beginPath();
        ctx.arc(7.2, yy, 1.8, 0, Math.PI * 2);
        fillStroke(ctx, '#E6ECF5', lw * 0.8);
        ctx.beginPath();
        ctx.arc(7.2, yy, 0.9, 0, Math.PI * 2);
        ctx.fillStyle = '#7C879B';
        ctx.fill();
      });
    }

    drawCalco(ctx, look.calco, -1.6, -4.4, 1.7, look.accent, lw);
    drawFace(ctx, look.face, o.mood || 'neutral', lw);
    drawAccessory(ctx, look.accesorio, look.accent, lw);

    if (o.flash) {
      ctx.globalAlpha = o.flash;
      rr(ctx, -8.2, -7.2, 16.4, 14.4, 3.4);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCalco(ctx, kind, cx, cy, r, color, lw) {
    if (!kind || kind === 'ninguno') return;
    ctx.save();
    ctx.lineWidth = lw * 0.7;
    ctx.strokeStyle = INK;
    ctx.fillStyle = color;
    if (kind === 'estrella') {
      star(ctx, cx, cy, r * 1.1, 5, 0.45);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'rayo') {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.9, cy - r * 0.3);
      ctx.lineTo(cx + r * 0.2, cy - r * 1.1);
      ctx.lineTo(cx + r * 0.05, cy - r * 0.15);
      ctx.lineTo(cx + r * 0.9, cy + r * 0.3);
      ctx.lineTo(cx - r * 0.2, cy + r * 1.1);
      ctx.lineTo(cx - r * 0.05, cy + r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'corazon') {
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.bezierCurveTo(cx - r * 1.2, cy - r * 1.2, cx, cy - r * 1.1, cx, cy - r * 0.35);
      ctx.bezierCurveTo(cx, cy - r * 1.1, cx + r * 1.2, cy - r * 1.2, cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'llama') {
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.quadraticCurveTo(cx - r * 0.2, cy - r * 1.3, cx + r * 1.1, cy - r * 0.2);
      ctx.quadraticCurveTo(cx + r * 0.3, cy - r * 0.2, cx + r * 0.9, cy + r * 0.6);
      ctx.quadraticCurveTo(cx, cy + r * 1.1, cx - r, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'flor') {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6, r * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#FFE066';
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'numero') {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = `bold ${r * 1.5}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 2);
      ctx.fillText('7', 0, r * 0.08);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawFace(ctx, face, mood, lw) {
    const ex = 2.2, ey = 2.5, er = 1.75;
    ctx.save();
    ctx.lineWidth = lw * 0.9;
    ctx.strokeStyle = INK;
    const eye = (cx, cy, r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      let px = 0.55, py = 0;
      if (mood === 'doubt') {
        px = 0.4;
        py = -0.6;
      }
      ctx.beginPath();
      ctx.arc(cx + px * r, cy + py * r, r * 0.48, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + px * r + r * 0.15, cy + py * r - r * 0.18, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    };
    const xEye = (cx, cy, r) => {
      ctx.lineWidth = lw * 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.7, cy - r * 0.7);
      ctx.lineTo(cx + r * 0.7, cy + r * 0.7);
      ctx.moveTo(cx + r * 0.7, cy - r * 0.7);
      ctx.lineTo(cx - r * 0.7, cy + r * 0.7);
      ctx.stroke();
      ctx.lineWidth = lw * 0.9;
    };
    const caret = (cx, cy, r) => {
      ctx.lineWidth = lw * 1.3;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.5, cy - r * 0.8);
      ctx.lineTo(cx + r * 0.6, cy);
      ctx.lineTo(cx - r * 0.5, cy + r * 0.8);
      ctx.stroke();
      ctx.lineWidth = lw * 0.9;
    };
    /* tired: the same eye with a heavy lid over its front half, like the sleepy face */
    const sleepyEye = (cx, cy, r) => {
      eye(cx, cy, r);
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, Math.PI / 2);
      ctx.closePath();
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.stroke();
    };
    const drawEyes = (cx, cy, r) => {
      if (mood === 'happy') caret(cx, cy, r);
      else if (mood === 'ko') xEye(cx, cy, r);
      else if (mood === 'tired') sleepyEye(cx, cy, r);
      else eye(cx, cy, r);
    };

    if (face === 'visor') {
      rr(ctx, 1, -4.2, 2.6, 8.4, 1.2);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = mood === 'doubt' || mood === 'tired' ? '#FFC53D' : mood === 'ko' ? '#E5484D' : '#5EF2FF';
      ctx.lineWidth = lw * 1.2;
      ctx.beginPath();
      if (mood === 'happy') {
        ctx.moveTo(2.8, -3);
        ctx.lineTo(1.9, -1.6);
        ctx.moveTo(2.8, 1.6);
        ctx.lineTo(1.9, 3);
      } else {
        ctx.moveTo(2.3, -3.2);
        ctx.lineTo(2.3, 3.2);
      }
      ctx.stroke();
    } else if (face === 'ciclope') {
      drawEyes(ex, 0, er * 1.6);
    } else {
      drawEyes(ex, -ey, er);
      if (face === 'picaro' && mood === 'neutral') {
        ctx.lineWidth = lw * 1.3;
        ctx.beginPath();
        ctx.moveTo(ex - 0.2, ey - 1.3);
        ctx.quadraticCurveTo(ex + 0.9, ey, ex - 0.2, ey + 1.3);
        ctx.stroke();
        ctx.lineWidth = lw * 0.9;
      } else if (face === 'dormilon' && mood === 'neutral') {
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ex, ey, er, -Math.PI / 2, Math.PI / 2);
        ctx.fillStyle = INK;
        ctx.fill();
      } else drawEyes(ex, ey, er);
      if (face === 'dormilon' && mood === 'neutral') {
        ctx.beginPath();
        ctx.arc(ex, -ey, er, -Math.PI / 2, Math.PI / 2);
        ctx.fillStyle = INK;
        ctx.fill();
      }
      if ((face === 'decidido' && mood !== 'tired') || mood === 'angry') {
        ctx.lineWidth = lw * 1.4;
        ctx.beginPath();
        ctx.moveTo(ex + 2.1, -ey - 1.6);
        ctx.lineTo(ex + 1.2, -ey + 1.4);
        ctx.moveTo(ex + 2.1, ey + 1.6);
        ctx.lineTo(ex + 1.2, ey - 1.4);
        ctx.stroke();
        ctx.lineWidth = lw * 0.9;
      }
    }
    if (face !== 'visor') {
      ctx.lineWidth = lw * 1.1;
      ctx.beginPath();
      if (mood === 'doubt') {
        ctx.moveTo(-1.2, -1.6);
        ctx.quadraticCurveTo(-0.4, -0.6, -1.2, 0);
        ctx.quadraticCurveTo(-2, 0.6, -1.2, 1.6);
        ctx.stroke();
      } else if (mood === 'ko' || mood === 'sad' || mood === 'tired') {
        ctx.arc(-2.4, 0, 1.6, -0.9, 0.9);
        ctx.stroke();
      } else if (mood === 'happy' || face === 'feliz' || face === 'picaro') {
        ctx.arc(0.2, 0, 2, Math.PI - 1, Math.PI + 1);
        ctx.closePath();
        ctx.fillStyle = '#8A1F3A';
        ctx.fill();
        ctx.stroke();
      } else if (face === 'dormilon') {
        ctx.arc(-1.2, 0, 0.7, 0, Math.PI * 2);
        ctx.fillStyle = '#8A1F3A';
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.moveTo(-1.2, -1.5);
        ctx.lineTo(-1.2, 1.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawAccessory(ctx, kind, accent, lw) {
    if (!kind || kind === 'ninguno') return;
    ctx.save();
    ctx.lineWidth = lw;
    ctx.strokeStyle = INK;
    if (kind === 'antena') {
      ctx.beginPath();
      ctx.moveTo(-4, 3.6);
      ctx.quadraticCurveTo(-7, 6, -9.5, 8.5);
      ctx.lineWidth = lw * 1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-9.8, 8.8, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
    } else if (kind === 'cuernos') {
      [-1, 1].forEach((sd) => {
        ctx.beginPath();
        ctx.moveTo(4.2, sd * 5.2);
        ctx.quadraticCurveTo(7.5, sd * 9.5, 10.5, sd * 9.8);
        ctx.quadraticCurveTo(7.6, sd * 7.6, 5.8, sd * 4);
        ctx.closePath();
        ctx.fillStyle = '#FFF4D6';
        ctx.fill();
        ctx.stroke();
      });
    } else if (kind === 'corona') {
      ctx.beginPath();
      ctx.moveTo(3.4, -3.4);
      ctx.lineTo(6, -3.4);
      ctx.lineTo(4.8, -1.7);
      ctx.lineTo(6.2, 0);
      ctx.lineTo(4.8, 1.7);
      ctx.lineTo(6, 3.4);
      ctx.lineTo(3.4, 3.4);
      ctx.closePath();
      ctx.fillStyle = '#FFC53D';
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'monio') {
      const cx = -5.5, cy = 6.2;
      ctx.fillStyle = accent;
      [-1, 1].forEach((sd) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + sd * 2.6, cy - 1.7);
        ctx.lineTo(cx + sd * 2.6, cy + 1.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.arc(cx, cy, 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'casco') {
      ctx.beginPath();
      ctx.arc(-1, 0, 6.3, -2.2, 2.2);
      ctx.lineWidth = lw * 2.6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.lineWidth = lw * 1.4;
      ctx.strokeStyle = accent;
      ctx.stroke();
    } else if (kind === 'bandera') {
      ctx.beginPath();
      ctx.moveTo(-6.5, -5);
      ctx.lineTo(-11, -9.5);
      ctx.lineWidth = lw * 1.1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-11, -9.5);
      ctx.lineTo(-7.2, -12.2);
      ctx.lineTo(-9.4, -7.9);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.lineWidth = lw;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------- ring: black disc, crayon edge, wobbly white border line ---------- */
  function wobblePath(ctx, cx, cy, R, amp, seed, steps, phase) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const n = Math.sin(a * 3 + seed) * 0.5 + Math.sin(a * 5 + seed * 2.3 + (phase || 0)) * 0.3 + Math.sin(a * 9 + seed * 1.7) * 0.2;
      const rr2 = R * (1 + amp * n);
      const px = cx + Math.cos(a) * rr2, py = cy + Math.sin(a) * rr2;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }
  function drawRing(ctx, cx, cy, R, o) {
    o = o || {};
    const f = frameNo();
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // soft pencil shadow under the disc
    wobblePath(ctx, cx + R * 0.04, cy + R * 0.05, R * 1.04, 0.012, 1.3, 90);
    ctx.fillStyle = 'rgba(42,40,51,0.16)';
    ctx.fill();
    // disc
    wobblePath(ctx, cx, cy, R * 1.03, 0.014, 1.3, 90);
    ctx.fillStyle = '#2E2C38';
    ctx.fill();
    ctx.lineWidth = Math.max(2.5, R * 0.014);
    ctx.strokeStyle = INK;
    ctx.stroke();
    // crayon texture, fixed
    ctx.save();
    wobblePath(ctx, cx, cy, R * 1.02, 0.014, 1.3, 90);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = Math.max(1.5, R * 0.012);
    for (let i = 0; i < 70; i++) {
      const a = hash(i * 1.7) * Math.PI * 2, d = Math.sqrt(hash(i * 2.9 + 4)) * R * 0.95;
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, l = R * (0.05 + hash(i * 5.1) * 0.12);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + l * 0.8, y - l * 0.6);
      ctx.stroke();
    }
    ctx.restore();
    if (o.danger) {
      wobblePath(ctx, cx, cy, R * 0.97, 0.01, 2.1, 90);
      ctx.lineWidth = R * 0.07;
      ctx.strokeStyle = `rgba(229,72,77,${o.danger})`;
      ctx.stroke();
    }
    // sudden death: the edge moves inwards, the lost ring turns to a red warning band
    const edge = o.edge === undefined ? 1 : Math.max(0.3, Math.min(1, o.edge));
    if (edge < 0.999) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2);
      ctx.arc(cx, cy, R * 0.94 * edge, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(229,72,77,0.38)';
      ctx.fill('evenodd');
    }
    // white border line, drawn twice with boil
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(3, R * 0.045);
    wobblePath(ctx, cx, cy, R * 0.94 * edge, 0.012, 2.1, 90);
    ctx.stroke();
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = Math.max(1.5, R * 0.02);
    wobblePath(ctx, cx, cy, R * 0.94 * edge, 0.012, 2.1, 90, f * 0.9);
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (!o.noLines) {
      ctx.fillStyle = '#B07A4A';
      [-1, 1].forEach((sd) => {
        ctx.save();
        ctx.translate(cx + sd * R * 0.2, cy);
        ctx.rotate(0.03 * sd);
        ctx.fillRect(-R * 0.015, -R * 0.2, R * 0.03, R * 0.4);
        ctx.restore();
      });
    }
    ctx.restore();
  }

  /* ---------- canvas helpers ---------- */
  function fit(cv) {
    const dpr = Math.min(2, root.devicePixelRatio || 1);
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
  function label(ctx, x, y, txt, bg, fg, size) {
    ctx.save();
    ctx.font = `${size}px ${FONT_D}`;
    const tw = ctx.measureText(txt).width + size * 0.9, th = size * 1.3;
    rr(ctx, x - tw / 2, y - th / 2, tw, th, th * 0.35);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, x, y + size * 0.06);
    ctx.restore();
  }

  /* Live canvases: re-painted ~8 times a second so the outlines "boil". */
  const live = new Set();
  let liveT = 0;
  function register(cv, fn) {
    cv._paint = fn;
    live.add(cv);
    if (!liveT && !reduced()) {
      liveT = setInterval(() => {
        if (document.hidden) return;
        for (const c of Array.from(live)) {
          if (!c.isConnected) live.delete(c);
          else if (c.offsetParent !== null) {
            try { c._paint(); } catch (e) { live.delete(c); }
          }
        }
      }, 125);
    }
    fn();
  }

  const RIVAL_LOOK = { traccion: 'ruedas', herramienta: 'paragolpes', bateria: 'chica', sensores: [], body: '#B9BDC9', accent: '#7C8294', face: 'decidido', calco: 'ninguno', accesorio: 'ninguno' };

  /* Paint a robot portrait into a canvas element (handles DPR). */
  function portrait(cv, look, o) {
    o = o || {};
    register(cv, () => {
      const fc = fit(cv);
      if (!fc) return;
      const { ctx, w, h } = fc;
      ctx.clearRect(0, 0, w, h);
      const s = Math.min(w, h) / (o.fit || 30);
      drawRobot(ctx, look, w / 2, h / 2 + (o.dy || 0), o.heading ?? -Math.PI / 2, s, o);
    });
  }

  /* Situation picture: ring from above with both robots, "VOS" tag, motion lines and sparks. */
  function situation(cv, g, f, look, o) {
    o = o || {};
    const C = root.Core;
    register(cv, () => {
      const fc = fit(cv);
      if (!fc || !g) return;
      const { ctx, w, h } = fc;
      ctx.clearRect(0, 0, w, h);
      let R = Math.min(w, h) * 0.44, cx = w / 2, cy = h / 2, k = R / C.RING_R;
      if (o.zoom) {
        // thumbnails: crop around the two robots so they are easy to see
        const mx0 = (g.me.x + g.rv.x) / 2, my0 = (g.me.y + g.rv.y) / 2;
        const span = Math.max(46, Math.hypot(g.me.x - g.rv.x, g.me.y - g.rv.y) + 34);
        k = Math.min(w, h) / span;
        cx = w / 2 - mx0 * k;
        cy = h / 2 - my0 * k;
        R = C.RING_R * k;
        ctx.fillStyle = '#2E2C38';
        ctx.fillRect(0, 0, w, h);
      }
      drawRing(ctx, cx, cy, R, { noLines: true });
      const P = (p) => [cx + p.x * k, cy + p.y * k];
      const rs = o.zoom ? 0.95 : 1.0;
      const [rx, ry] = P(g.rv);
      const [mx0, my0] = P(g.me);
      const sp = Math.hypot(g.rv.vx || 0, g.rv.vy || 0);
      if (sp > 4 && !(o.pv && o.pv())) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = Math.max(2, k * 1.2);
        ctx.lineCap = 'round';
        const ux = (g.rv.vx || 0) / sp, uy = (g.rv.vy || 0) / sp;
        for (let i = -1; i <= 1; i++) {
          const ox = -uy * i * 5 * k, oy = ux * i * 5 * k;
          ctx.beginPath();
          ctx.moveTo(rx - ux * 12 * k + ox, ry - uy * 12 * k + oy);
          ctx.lineTo(rx - ux * (12 + sp * 0.5) * k + ox, ry - uy * (12 + sp * 0.5) * k + oy);
          ctx.stroke();
        }
        ctx.restore();
      }
      const pv = o.pv ? o.pv() : null;
      const fr = pv ? pv.frames[Math.max(0, Math.min(pv.frames.length - 1, pv.idx))] : null;
      if (fr) {
        // action preview: the real robot stays faded in place, a ghost runs the simulated path, the rival moves too
        const ghost = (p, fl, ofl, look2, al) => drawRobot(ctx, look2, ...P(p), p.h, k * rs, { alpha: al, lift: fl & 1, grab: ofl & 2, mood: o.mood });
        const q = P(fr.rv);
        ghost(fr.rv, fr.rv.fl, fr.me.fl, o.rivalLook || RIVAL_LOOK, 1);
        drawRobot(ctx, look, mx0, my0, g.me.h, k * rs, { alpha: 0.28, mood: o.mood });
        ctx.save();
        ctx.setLineDash([8, 7]);
        ctx.lineWidth = Math.max(3, k * 1.3);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255,255,255,.92)';
        ctx.beginPath();
        for (let i = 0; i <= pv.idx && i < pv.frames.length; i++) {
          const [tx, ty] = P(pv.frames[i].me);
          if (i) ctx.lineTo(tx, ty); else ctx.moveTo(tx, ty);
        }
        ctx.stroke();
        ctx.restore();
        ghost(fr.me, fr.me.fl, fr.rv.fl, look, 0.7);
        const [gx, gy] = P(fr.me);
        if (!o.noTags) {
          const fs = Math.max(15, Math.min(30, R * 0.12));
          label(ctx, q[0], Math.max(fs, q[1] - 14 * k), o.rivalName || 'RIVAL', '#FFFFFF', INK, fs);
          label(ctx, gx, Math.max(fs, gy - 14 * k), 'VOS', '#FFC53D', INK, fs * 1.1);
        }
        return;
      }
      drawRobot(ctx, o.rivalLook || RIVAL_LOOK, rx, ry, g.rv.h, k * rs);
      const [mx, my] = P(g.me);
      drawRobot(ctx, look, mx, my, g.me.h, k * rs, { mood: o.mood });
      if (f && f[C.FI.fuerza] !== 0.5) {
        ctx.save();
        ctx.fillStyle = '#FFC53D';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        star(ctx, (mx + rx) / 2, (my + ry) / 2, Math.max(8, k * 4.6), 8, 0.45);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      if (!o.noTags) {
        const fs = Math.max(15, Math.min(30, R * 0.12));
        const tagY = (y) => Math.max(fs, y - 14 * k);
        label(ctx, rx, tagY(ry), o.rivalName || 'RIVAL', '#FFFFFF', INK, fs);
        label(ctx, mx, tagY(my), 'VOS', '#FFC53D', INK, fs * 1.1);
      }
    });
  }

  root.Draw = { INK, FONT_D, FONT_B, RIVAL_LOOK, drawRobot, drawRing, portrait, situation, rr, star, fit, label, register, reduced, hash, frameNo, isLight: () => light, perf };
})(typeof window !== 'undefined' ? window : globalThis);
