/* draw.js — cartoon drawing of robots, ring and icons (Canvas + SVG strings). */
(function (root) {
  'use strict';
  const INK = '#1D1A39';
  const STEEL = '#C9D3E0';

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
   * look: {traccion, herramienta, bateria, sensores[], body, accent, face, calco, accesorio, name}
   */
  function drawRobot(ctx, look, x, y, h, s, o) {
    o = o || {};
    const lw = Math.max(1.6, 0.55 * s) / s;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(h);
    let sc = s * (o.scale || 1);
    if (o.lift) sc *= 1.1;
    ctx.scale(sc, sc);
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // shadow
    if (!o.noShadow) {
      ctx.save();
      ctx.fillStyle = 'rgba(20,16,50,0.22)';
      ctx.beginPath();
      ctx.ellipse(1.2 + (o.lift ? 2 : 0), 1.6 + (o.lift ? 2 : 0), 12, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // traction
    if (look.traccion === 'orugas') {
      [-1, 1].forEach((sd) => {
        rr(ctx, -9.5, sd > 0 ? 6.4 : -11.6, 19, 5.2, 2.4);
        fillStroke(ctx, '#3A3552', lw);
        ctx.strokeStyle = '#6E6890';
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
        fillStroke(ctx, '#2B2840', lw);
        ctx.strokeStyle = '#5B5578';
        ctx.lineWidth = lw * 0.8;
        for (let i = -3; i <= 3; i += 2) {
          ctx.beginPath();
          ctx.moveTo(i, sd > 0 ? 7.3 : -10.3);
          ctx.lineTo(i + 0.8, sd > 0 ? 10.3 : -7.3);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, sd > 0 ? 8.8 : -8.8, 1, 0, Math.PI * 2);
        ctx.fillStyle = '#FFC21A';
        ctx.fill();
      });
    }

    // tool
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
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = look.accent;
        ctx.stroke();
      });
      rr(ctx, 5.2, -2.6, 3.6, 5.2, 0.8);
      fillStroke(ctx, '#2F6FED', lw);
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

    // body
    rr(ctx, -8.2, -7.2, 16.4, 14.4, 3.4);
    fillStroke(ctx, look.body, lw * 1.25);
    // highlight
    ctx.save();
    ctx.globalAlpha = (o.alpha ?? 1) * 0.22;
    rr(ctx, -6.8, -6, 13.6, 3, 1.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    // battery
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
    // line sensors (front corners, looking at the floor)
    if (sens.includes('linea')) {
      [-1, 1].forEach((sd) => {
        rr(ctx, 5.6, sd * 5.6 - 1.1, 2.2, 2.2, 0.5);
        fillStroke(ctx, '#222034', lw * 0.7);
        ctx.beginPath();
        ctx.arc(6.7, sd * 5.6, 0.55, 0, Math.PI * 2);
        ctx.fillStyle = '#FF3B3B';
        ctx.fill();
      });
    }
    // side sensors
    if (sens.includes('lateral')) {
      [-1, 1].forEach((sd) => {
        rr(ctx, 4.4, sd > 0 ? 6.4 : -8.4, 2.4, 2, 0.6);
        fillStroke(ctx, '#8257E6', lw * 0.8);
      });
    }
    // current sensor chip
    if (sens.includes('corriente')) {
      rr(ctx, -2.8, 3.4, 2.6, 2.6, 0.5);
      fillStroke(ctx, '#19A55A', lw * 0.7);
      ctx.fillStyle = '#E9FFE9';
      ctx.font = 'bold 2px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('A', -1.5, 4.75);
    }
    // ultrasonic (two "eyes" of the HC-SR04)
    if (sens.includes('ultra')) {
      rr(ctx, 5.4, -4.8, 2.4, 9.6, 0.8);
      fillStroke(ctx, '#2F6FED', lw * 0.8);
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

    // calco (sticker)
    drawCalco(ctx, look.calco, -1.6, -4.4, 1.7, look.accent, lw);

    // face
    drawFace(ctx, look.face, o.mood || 'neutral', lw, o.blink);

    // accessory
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
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 2);
      ctx.translate(-cx, -cy);
      ctx.restore();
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
    const happyEye = (cx, cy, r) => {
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy, r * 0.9, -Math.PI / 2 - 1.1, -Math.PI / 2 + 1.1);
      ctx.save();
      ctx.translate(0, 0);
      ctx.restore();
      ctx.lineWidth = lw * 1.3;
      ctx.stroke();
      ctx.lineWidth = lw * 0.9;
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
    // Happy eyes as "^" shapes in the forward-facing frame
    const caret = (cx, cy, r) => {
      ctx.lineWidth = lw * 1.3;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.5, cy - r * 0.8);
      ctx.lineTo(cx + r * 0.6, cy);
      ctx.lineTo(cx - r * 0.5, cy + r * 0.8);
      ctx.stroke();
      ctx.lineWidth = lw * 0.9;
    };
    void happyEye;
    const drawEyes = (cx, cy, r) => {
      if (mood === 'happy') caret(cx, cy, r);
      else if (mood === 'ko') xEye(cx, cy, r);
      else eye(cx, cy, r);
    };

    if (face === 'visor') {
      rr(ctx, 1, -4.2, 2.6, 8.4, 1.2);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = mood === 'doubt' ? '#FFC21A' : mood === 'ko' ? '#E8392B' : '#5EF2FF';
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
      if (face === 'decidido' || mood === 'angry') {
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
    // mouth (behind the eyes, i.e. at smaller x)
    if (face !== 'visor') {
      ctx.lineWidth = lw * 1.1;
      ctx.beginPath();
      if (mood === 'doubt') {
        ctx.moveTo(-1.2, -1.6);
        ctx.quadraticCurveTo(-0.4, -0.6, -1.2, 0);
        ctx.quadraticCurveTo(-2, 0.6, -1.2, 1.6);
        ctx.stroke();
      } else if (mood === 'ko' || mood === 'sad') {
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
      ctx.fillStyle = '#FFC21A';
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

  /* Ring seen from above: black disc with the white edge line (real robot sumo). */
  function drawRing(ctx, cx, cy, R, o) {
    o = o || {};
    ctx.save();
    // floor halo
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.13, 0, Math.PI * 2);
    ctx.fillStyle = '#D9E2F2';
    ctx.fill();
    // ring
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = Math.max(2, R * 0.02);
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
    g.addColorStop(0, '#34304D');
    g.addColorStop(1, '#1D1A2E');
    ctx.fillStyle = g;
    ctx.fill();
    if (o.danger) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
      ctx.lineWidth = R * 0.08;
      ctx.strokeStyle = `rgba(232,57,43,${o.danger})`;
      ctx.stroke();
    }
    // start lines (shikiri)
    ctx.fillStyle = '#B07A4A';
    if (!o.noLines) {
      [-1, 1].forEach((sd) => {
        ctx.fillRect(cx + sd * R * 0.2 - R * 0.015, cy - R * 0.2, R * 0.03, R * 0.4);
      });
    }
    ctx.restore();
  }

  /* ---------- SVG icons for actions ---------- */
  const ICONS = {
    empujar: '<path d="M4 12h11" /><path d="M11 6l7 6-7 6" /><path d="M20 5v14" />',
    rodear: '<path d="M6 17a7 7 0 1 1 9 2" /><path d="M11 16l4 3-4 3" />',
    esquivar: '<path d="M4 18c4 0 4-12 9-12h7" /><path d="M16 2l4 4-4 4" /><circle cx="6" cy="9" r="2" />',
    centro: '<circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.8" fill="currentColor" />',
    esperar: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" />',
    pala: '<path d="M3 15h9l9-6v9H3z" /><path d="M6 15V9" />',
    brazo: '<path d="M4 12h6" /><path d="M10 12c3-6 8-6 10-3" /><path d="M10 12c3 6 8 6 10 3" />',
    paragolpes: '<rect x="15" y="3" width="5" height="18" rx="2" /><path d="M4 12h10" /><path d="M8 8l-4 4 4 4" />',
  };
  function actionIcon(id, tool, size) {
    const k = id === 'herramienta' ? tool : id;
    const sz = size || 22;
    return `<svg class="ico" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ''}</svg>`;
  }

  /* Paint a robot portrait into a canvas element (handles DPR). */
  function portrait(canvas, look, o) {
    o = o || {};
    const dpr = Math.min(2, root.devicePixelRatio || 1);
    const w = canvas.clientWidth || canvas.width, hh = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hh * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hh);
    const s = Math.min(w, hh) / (o.fit || 30);
    drawRobot(ctx, look, w / 2, hh / 2 + (o.dy || 0), o.heading ?? -Math.PI / 2, s, o);
  }

  root.Draw = { INK, drawRobot, drawRing, actionIcon, portrait, rr, star };
})(typeof window !== 'undefined' ? window : globalThis);
