/* icons.js — hand-drawn style inline SVG icons (round caps, slightly irregular paths). */
(function () {
  'use strict';
  const P = {
    // actions
    empujar: '<path d="M3.5 12.3 15 11.8"/><path d="M10.8 6.2 17 12l-6.4 5.8"/><path d="M20.4 4.6l-.3 14.9"/>',
    rodear: '<path d="M5.6 16.8C2.9 12.6 5 6.6 10.3 5.7c4.3-.7 8.1 2.3 8.3 6.6.1 2.3-1 4.1-2.6 5.4"/><path d="M12.2 15.8l3.9 2.2-2.5 3.6"/>',
    esquivar: '<path d="M3.5 19c4.5.2 4.8-12.8 10.1-13l6.9.3"/><path d="M16.6 2.7l4 3.6-4.2 3.4"/><circle cx="6" cy="9.5" r="2"/>',
    centro: '<circle cx="12" cy="12.2" r="8.3"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r=".9" fill="currentColor"/>',
    esperar: '<path d="M12 3.2l7.2 3v5.2c0 4.8-3 8-7.2 9.8-4.2-1.8-7.2-5-7.2-9.8V6.3z"/><path d="M9 11.8l2.2 2.3 4-4.4"/>',
    pala: '<path d="M2.8 15.4h9.3l9.1-6.2v9.2H3.2z"/><path d="M6.2 15.2V9.4"/>',
    brazo: '<path d="M3.6 12.2h6.2"/><path d="M9.8 12c3-6.2 8.2-6 10.2-3"/><path d="M9.8 12.2c3 6 8.2 6.2 10.2 3"/>',
    paragolpes: '<rect x="15" y="3.2" width="5.2" height="17.6" rx="2"/><path d="M3.8 12.1h10.2"/><path d="M7.9 8l-4.1 4.2 4 3.8"/>',
    // what the robot sees
    dist: '<g transform="rotate(-9 12 12)"><rect x="2.5" y="8" width="19" height="8.2" rx="1.6"/><path d="M6.6 8.2v3.2M10.4 8.2v2.2M14.2 8.2v3.2M18 8.2v2.2"/></g>',
    ang: '<path d="M2.4 12.2C6.2 6 17.6 6 21.6 12.1c-4 6.1-15.4 6.3-19.2.1z"/><circle cx="12" cy="12.1" r="3.1"/><circle cx="12.6" cy="11.5" r=".8" fill="currentColor"/>',
    ataca: '<path d="M2.6 8.2h9.2M2 12.3h13M4.6 16.3h8"/><path d="M15.6 6.4 21.4 12l-5.6 5.6"/>',
    borde: '<path d="M2.6 9.4h11.6V21"/><path d="M17.6 11.4v7.8m-2.4-2.6 2.4 2.8 2.4-2.8"/><path d="M2.8 5.6h18" stroke-dasharray="2.4 2.6"/>',
    lado: '<rect x="8.4" y="6.6" width="8" height="10.6" rx="2.2"/><path d="M2.4 12h4.6m-2.4-2.6 2.6 2.7-2.6 2.5"/>',
    fuerza: '<path d="M2.8 8.8h8.4M8.2 5.8l3.2 3-3.2 3.1"/><path d="M21.2 15.4h-8.4M15.8 12.4l-3.2 3 3.2 3.1"/>',
    clock: '<circle cx="12" cy="12.4" r="8.6"/><path d="M12 7v5.6l3.6 2.2"/>',
    lock: '<rect x="4.6" y="10.8" width="14.8" height="10" rx="2.4"/><path d="M8 10.8V7.4a4 4 0 0 1 8 0v3.4"/>',
    // nav
    taller: '<path d="M14.6 4.2a4.7 4.7 0 0 0-3.8 6L3.9 17.2a2.1 2.1 0 0 0 3 3l7-6.9a4.7 4.7 0 0 0 6-3.8l-3 2.6-2.4-.6-.7-2.5z"/>',
    entrenar: '<path d="M12 6C12 4.2 10.2 3.2 8.7 3.8 7.2 4.2 6.3 5.6 6.8 7.1 5.2 7.4 4.3 9 4.9 10.4 3.6 11.4 3.9 13.2 5.2 14.1 4.8 15.8 6 17.2 7.6 17.2 8.2 19 10.1 19.8 11.4 19l.6-.4z"/><path d="M12 6c0-1.8 1.8-2.8 3.3-2.2 1.5.4 2.4 1.8 1.9 3.3 1.6.3 2.5 1.9 1.9 3.3 1.3 1 1 2.8-.3 3.7.4 1.7-.8 3.1-2.4 3.1-.6 1.8-2.5 2.6-3.8 1.8"/><path d="M12 6v12.6"/>',
    ring: '<ellipse cx="12" cy="13.2" rx="9.6" ry="6.6"/><rect x="6.4" y="10.6" width="4.2" height="4.2" rx="1.1"/><rect x="13.4" y="11.6" width="4.2" height="4.2" rx="1.1"/><path d="M12 3.4v2.6"/>',
    sticker: '<path d="M4.8 3.6h14.4v11.2l-6 6H4.8z"/><path d="M19.2 14.8h-6v6"/><path d="M11.8 7.4l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z"/>',
    // misc
    check: '<path d="M4 12.6l5 5L20.2 6.4"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    plus: '<path d="M12 4.5v15M4.5 12h15"/>',
    play: '<path d="M7.4 4.6l11.6 7.5-11.6 7.6z" fill="currentColor"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3.6"/>',
    soundon: '<path d="M3.8 9.4h4l5-4.2v13.6l-5-4.2h-4z"/><path d="M16.6 8.6c2 2 2 5 0 7M19.4 6.2c3.4 3.4 3.4 8.2 0 11.6"/>',
    soundoff: '<path d="M3.8 9.4h4l5-4.2v13.6l-5-4.2h-4z"/><path d="M16.4 9.4l5 5.4M21.4 9.4l-5 5.4"/>',
    trash: '<path d="M4.4 6.6h15.2M9.4 6.4V4h5.2v2.4M6.4 6.6l.9 13.8h9.4l.9-13.8"/>',
    arrowdoodle: '<path d="M3 4.4C8 3.6 14 6.4 15.4 12.6c.5 2.2.2 4.6-.6 6.6"/><path d="M10.8 17.6l4 2 2.6-3.8"/>',
    star: '<path d="M12 3.2l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.7l-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/>',
    trophy: '<path d="M7.2 3.6h9.6v6.6a4.8 4.8 0 0 1-9.6 0z"/><path d="M7.2 5.6H3.8c0 3 1.6 4.6 3.6 4.8M16.8 5.6h3.4c0 3-1.6 4.6-3.6 4.8"/><path d="M12 15v3.4M8 20.6h8"/>',
    pencil: '<path d="M4 20l1-4.6L16.6 3.8a2.1 2.1 0 0 1 3 3L8 18.4z"/><path d="M14.6 5.8l3.6 3.6"/>',
    bulb: '<path d="M8.4 14.6C5.8 12.6 5.6 8 8.8 5.7c3-2.2 7.4-.6 8.2 3 .5 2.2-.4 4.2-2.2 5.6-.6.5-.8 1.2-.8 2H9.2c0-.8-.2-1.5-.8-2z"/><path d="M9.6 19.4h4.8M10.4 21.6h3.2"/>',
    paint: '<path d="M12.2 3.4C7 3.4 3.2 7 3.2 11.6c0 4.2 3 7.4 6.6 7.4 1.8 0 2.2-1 1.6-2.2-.8-1.6.2-3 1.8-3H17c2.2 0 3.8-1.3 3.8-3.4 0-3.6-3.6-5-8.6-5z"/><circle cx="7.6" cy="10.8" r="1.1"/><circle cx="11" cy="7.4" r="1.1"/><circle cx="15.4" cy="8.2" r="1.1"/>',
    brain: '<path d="M12 6C12 4.2 10.2 3.2 8.7 3.8 7.2 4.2 6.3 5.6 6.8 7.1 5.2 7.4 4.3 9 4.9 10.4 3.6 11.4 3.9 13.2 5.2 14.1 4.8 15.8 6 17.2 7.6 17.2 8.2 19 10.1 19.8 11.4 19l.6-.4zM12 6c0-1.8 1.8-2.8 3.3-2.2 1.5.4 2.4 1.8 1.9 3.3 1.6.3 2.5 1.9 1.9 3.3 1.3 1 1 2.8-.3 3.7.4 1.7-.8 3.1-2.4 3.1-.6 1.8-2.5 2.6-3.8 1.8"/>',
    bolt: '<path d="M13.4 2.8 5.4 13.2h5.6l-1.2 8 8-10.6h-5.6z"/>',
    boltx: '<path d="M13.4 2.8 5.4 13.2h5.6l-1.2 8 8-10.6h-5.6z"/><path d="M3.2 3.4l17.6 17.4" stroke="#E5484D" stroke-width="3.4"/>',
    flag: '<path d="M5.4 21V3.6"/><path d="M5.6 4.6c4.6-2 7 2 12.6-.4v9c-5.6 2.4-8-1.6-12.6.4z"/>',
    medal: '<path d="M7.4 2.8 12 10l4.6-7.2"/><circle cx="12" cy="15.4" r="5.6"/><path d="M12 12.6v5.6M9.6 15.4h4.8" />',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.4 11.2a6.6 6.6 0 0 0 13.2 0M12 18v3.2"/>',
    back: '<path d="M14.6 5.2 7.6 12l7 6.8"/>',
    fast: '<path d="M3.4 5.8l7 6.2-7 6.2zM12.6 5.8l7 6.2-7 6.2z" fill="currentColor"/>',
    horns: '<path d="M3.6 4.4c0 7 3.6 10.8 8.4 10.8s8.4-3.8 8.4-10.8"/><path d="M12 15.4v5.2"/>',
    full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    people: '<circle cx="8.6" cy="8" r="3.2"/><path d="M2.6 19.6c.4-3.6 3-5.6 6-5.6s5.6 2 6 5.6z"/><circle cx="16.8" cy="9" r="2.6"/><path d="M16.6 14.2c3 0 5 1.8 5.2 5.4h-4.4"/>',
    bell: '<path d="M6 17.2V11a6 6 0 0 1 12 0v6.2l1.6 2H4.4z"/><path d="M10 21.4a2.2 2.2 0 0 0 4 0"/>',
    coin: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4l1.5 3.1 3.4.4-2.5 2.3.7 3.3-3.1-1.7-3.1 1.7.7-3.3-2.5-2.3 3.4-.4z"/>',
    uh: '<circle cx="12" cy="12" r="9"/><circle cx="8.6" cy="9.6" r="1" fill="currentColor"/><circle cx="15.4" cy="9.6" r="1" fill="currentColor"/><ellipse cx="12" cy="15.6" rx="2.2" ry="2.8"/>',
    clap: '<path d="M4 15.2c-1-3 0-6 2.4-7.6 1.8-1 3.4-.2 3.8 1.4L11 13c.4 1.8-.6 3.4-2.4 4-2 .6-3.7-.3-4.6-1.8z"/><path d="M20 15.2c1-3 0-6-2.4-7.6-1.8-1-3.4-.2-3.8 1.4L13 13c-.4 1.8.6 3.4 2.4 4 2 .6 3.7-.3 4.6-1.8z"/><path d="M12 2.6v2.4M6.4 3.8l1 1.8M17.6 3.8l-1 1.8"/>',
    crown: '<path d="M3.6 18.4 2.8 7.6l5 4.2L12 5l4.2 6.8 5-4.2-.8 10.8z"/><path d="M4 21h16"/>',
    key: '<circle cx="7.6" cy="12.4" r="4.4"/><path d="M11.8 11.6l8.6-.4M16.6 11.4l.2 3.8M20.2 11.2l.1 2.6"/>',
    heart: '<path d="M12 20.4C4.6 15.2 3 11.4 3.6 8.4 4.2 5.4 8 4.4 10.4 6.4c.7.6 1.2 1.2 1.6 2 .4-.8.9-1.4 1.6-2 2.4-2 6.2-1 6.8 2 .6 3-1 6.8-8.4 12z"/>',
  };
  function svg(name, size, cls, extra) {
    const s = size || 24;
    return `<svg class="ico ${cls || ''}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || ''}${extra || ''}</svg>`;
  }
  function battery(level, size) {
    const s = size || 24, w = Math.max(0.5, 11.6 * Math.max(0.05, Math.min(1, level)));
    const col = level < 0.35 ? '#E5484D' : '#30A46C';
    return `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="2.4" y="6.8" width="17" height="10.6" rx="2.4"/><path d="M21.8 10v4"/><rect x="4.7" y="9" width="${w.toFixed(1)}" height="6.2" rx="1" fill="${col}" stroke="none"/></svg>`;
  }
  /* Scoreboard pieces: a big battery that empties (green -> yellow -> red) and a pie clock. */
  const levelColor = (v) => (v < 0.3 ? '#E5484D' : v < 0.6 ? '#FFC53D' : '#30A46C');
  function bigBattery(level, size) {
    const s = size || 56, v = Math.max(0, Math.min(1, level)), w = Math.max(2, 36 * v);
    return `<svg class="ico big-bat" width="${s * 1.4}" height="${s}" viewBox="0 0 42 30" fill="none" stroke="#2A2833" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Batería ${Math.round(v * 100)} por ciento"><rect x="2" y="4" width="34" height="22" rx="4.5" fill="#fff"/><path d="M39.2 11v8" stroke-width="3.6"/><rect x="4.4" y="6.4" width="${(w * 0.9).toFixed(1)}" height="17.2" rx="2.4" fill="${levelColor(v)}" stroke="none"/></svg>`;
  }
  function pie(frac, size) {
    const s = size || 56, v = Math.max(0, Math.min(1, frac)), r = 12, c = 15;
    let slice = '';
    if (v >= 0.999) slice = `<circle cx="${c}" cy="${c}" r="${r}" fill="#7FB6FF" stroke="none"/>`;
    else if (v > 0.004) {
      const a = -Math.PI / 2 + v * Math.PI * 2, x = c + r * Math.cos(a), y = c + r * Math.sin(a);
      slice = `<path d="M${c} ${c}L${c} ${c - r}A${r} ${r} 0 ${v > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z" fill="#7FB6FF" stroke="none"/>`;
    }
    return `<svg class="ico big-pie" width="${s}" height="${s}" viewBox="0 0 30 30" fill="none" stroke="#2A2833" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Quedan ${Math.round(v * (window.Core ? window.Core.ROUND_TIME : 15))} segundos"><circle cx="${c}" cy="${c}" r="${r + 0.4}" fill="#fff"/>${slice}<circle cx="${c}" cy="${c}" r="${r + 0.4}"/><path d="M15 1.2v2.4"/></svg>`;
  }
  /* Action icon: the tool slot shows the real tool. */
  function act(id, tool, size, cls) {
    const k = id === 'herramienta' ? tool || 'pala' : id;
    return svg(k, size, cls);
  }
  /* Tally marks like in a notebook: groups of 4 sticks crossed by a diagonal. */
  function tally(n, max) {
    const groups = Math.ceil((max || 25) / 5), gw = 34;
    let out = '';
    for (let g = 0; g < groups; g++) {
      const c = Math.max(0, Math.min(5, n - g * 5));
      const x0 = g * gw + 3;
      for (let i = 0; i < Math.min(4, c); i++) {
        const x = x0 + i * 6.5 + (i % 2 ? 0.4 : -0.3);
        out += `<path d="M${x.toFixed(1)} 5.5 L${(x + 0.8).toFixed(1)} 26.5"/>`;
      }
      if (c >= 5) out += `<path d="M${x0 - 3} 22.5 L${x0 + 27} 8.5" stroke="#E5484D"/>`;
      if (c === 0) out += `<path class="tl-ghost" d="M${x0} 26.5h25" />`;
    }
    return `<svg class="tally" width="${groups * gw}" height="32" viewBox="0 0 ${groups * gw} 32" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" role="img" aria-label="${n} de ${max || 25}">${out}</svg>`;
  }
  /* Energy cost of an action: 3 little bolts, n of them solid (drawn like the notebook, no numbers). */
  function cost(n, size) {
    const z = size || 16;
    let out = '';
    for (let i = 0; i < 3; i++) {
      out += `<svg class="ico cost-b ${i < n ? 'on' : ''}" width="${z}" height="${z}" viewBox="0 0 24 24" stroke-linejoin="round" aria-hidden="true"><path d="M13.4 2.8 5.4 13.2h5.6l-1.2 8 8-10.6h-5.6z"/></svg>`;
    }
    return `<span class="cost" data-cost="${n}" role="img" aria-label="Gasta ${['nada', 'poca', 'bastante', 'mucha'][n]} pila">${out}</span>`;
  }
  window.Icons = { cost, svg, battery, bigBattery, pie, levelColor, act, tally, names: Object.keys(P) };
})();
