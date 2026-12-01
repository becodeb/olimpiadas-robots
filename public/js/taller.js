/* taller.js — build the robot (picture tiles + two gauges) and paint it. */
(function () {
  'use strict';
  const App = window.App, C = App.C, D = App.D, I = window.Icons;
  const { $, $$, esc } = App;
  const T = { tab: 'piezas', wiggle: false, shakeGauge: null };

  const SHORT = {
    ruedas: ['rápidas y ágiles', 'te empujan'], orugas: ['no te mueven', 'lentas'],
    pala: ['levanta rivales', 'solo de frente'], brazo: ['agarra rivales', 'solo pegado'], paragolpes: ['embestida fuerte', 'pesado'],
    chica: ['liviana', 'se gasta'], grande: ['dura todo', 'pesa mucho'],
  };
  const SEE_NAME = { dist: 'distancia', ang: 'dónde está', ataca: 'ataque', borde: 'borde', lado: 'costado', fuerza: 'empuje' };
  const GROUPS = [['traccion', 'Tracción'], ['herramienta', 'Herramienta'], ['bateria', 'Batería']];
  const COLORS = ['#FF8A3D', '#E5484D', '#E93D82', '#8E4EC6', '#3E7BFA', '#14B8A6', '#30A46C', '#9BD93C', '#FFC53D', '#A0603B', '#F4F6FB', '#3A3552'];
  const FACES = [['feliz', 'Feliz'], ['decidido', 'Decidido'], ['dormilon', 'Dormilón'], ['picaro', 'Pícaro'], ['visor', 'Visor'], ['ciclope', 'Cíclope']];
  const CALCOS = [['ninguno', 'Nada'], ['rayo', 'Rayo'], ['estrella', 'Estrella'], ['llama', 'Llama'], ['corazon', 'Corazón'], ['flor', 'Flor'], ['numero', 'Número']];
  const ACCS = [['ninguno', 'Nada'], ['antena', 'Antena'], ['cuernos', 'Cuernos'], ['corona', 'Corona'], ['monio', 'Moño'], ['casco', 'Casco'], ['bandera', 'Bandera']];

  function check(change) {
    const st = C.specStats(Object.assign({}, App.S.robot, change));
    return { okW: st.okW, okP: st.okP, ok: st.okW && st.okP };
  }
  function apply(change) {
    const r = check(change);
    if (!r.ok) {
      App.Snd.nope();
      T.shakeGauge = !r.okW ? 'w' : 'p';
      const g = $(!r.okW ? '#gW' : '#gP');
      App.wiggle(g, 'shake');
      App.toast(!r.okW ? 'Pesa demasiado: sacá otra pieza.' : 'No hay más pines: sacá un sensor.', 2600);
      return false;
    }
    const before = C.visibleMask(App.S.robot.sensores);
    Object.assign(App.S.robot, change);
    const after = C.visibleMask(App.S.robot.sensores);
    const lost = C.FEATURES.map((f, i) => (before[i] && !after[i] ? i : -1)).filter((i) => i >= 0);
    if (lost.length) App.toast(`Sin ese sensor no ve: ${lost.map((i) => App.SEE[i].icon === 'bat' ? 'batería' : SEE_NAME[C.FEATURES[i].id]).join(', ')}.`, 3200);
    App.invalidate();
    App.Snd.click();
    T.wiggle = true;
    return true;
  }

  function scaleGauge(w) {
    const frac = Math.min(1, w / C.LIMITS.weight);
    const a = Math.PI * (1 - frac);
    const nx = 60 + 38 * Math.cos(a), ny = 66 - 38 * Math.sin(a);
    const hot = frac > 0.9;
    return `<svg viewBox="0 0 120 84" class="gauge-svg" role="img" aria-label="Peso ${w} de ${C.LIMITS.weight} gramos">
      <path d="M8 66 A52 52 0 0 1 112 66" fill="#fff" stroke="#2A2833" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M96 30 A52 52 0 0 1 112 66" fill="none" stroke="#E93D82" stroke-width="7" stroke-linecap="round" opacity=".55"/>
      <path d="M14 56l4 1.4M22 40l3.6 2.4M36 28l2.6 3.4M60 18v5M84 28l-2.6 3.4M98 40l-3.6 2.4M106 56l-4 1.4" stroke="#2A2833" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M60 66L${nx.toFixed(1)} ${ny.toFixed(1)}" stroke="${hot ? '#E5484D' : '#2A2833'}" stroke-width="3.6" stroke-linecap="round"/>
      <circle cx="60" cy="66" r="5" fill="#FFC53D" stroke="#2A2833" stroke-width="3"/>
      <rect x="6" y="70" width="108" height="11" rx="4" fill="#E8DFC4" stroke="#2A2833" stroke-width="3"/></svg>`;
  }
  function boardGauge(p) {
    const dots = Array.from({ length: C.LIMITS.pins }, (_, i) => `<circle cx="${26 + i * 17}" cy="46" r="6" fill="${i < p ? '#FFC53D' : '#fff'}" stroke="#2A2833" stroke-width="3"/>${i < p ? `<path d="M${22.5 + i * 17} 46l2.4 2.6 4.6-5" stroke="#2A2833" stroke-width="2.2" fill="none" stroke-linecap="round"/>` : ''}`).join('');
    return `<svg viewBox="0 0 120 84" class="gauge-svg" role="img" aria-label="Pines ${p} de ${C.LIMITS.pins}">
      <rect x="6" y="14" width="108" height="58" rx="8" fill="#5FD3B4" stroke="#2A2833" stroke-width="3.2"/>
      <rect x="10" y="22" width="22" height="16" rx="3" fill="#C9D3E0" stroke="#2A2833" stroke-width="2.6" transform="translate(-6 -12)"/>
      <rect x="40" y="22" width="40" height="12" rx="3" fill="#2A2833"/>
      <path d="M16 62h88" stroke="#2A2833" stroke-width="2.2" stroke-dasharray="3 5" stroke-linecap="round" opacity=".5"/>
      ${dots}</svg>`;
  }

  function tile(group, p, on) {
    const fit = on ? { ok: true } : check({ [group]: p.id });
    const [pro, con] = SHORT[p.id];
    return `<button class="tile ${fit.ok ? '' : 'nofit'}" aria-pressed="${on}" data-part="${group}:${p.id}" aria-label="${esc(p.name)}${fit.ok ? '' : ': no entra'}">
      <canvas data-look="${group}:${p.id}" aria-hidden="true"></canvas>
      <span class="t-info"><b>${esc(p.name)}</b><span class="pro">+ ${pro}</span><span class="con">− ${con}</span></span>
      ${fit.ok ? '' : '<span class="stamp-no">NO ENTRA</span>'}${on ? `<span class="t-ok">${I.svg('check', 20)}</span>` : ''}</button>`;
  }
  function sensorTile(s) {
    const R = App.S.robot, on = R.sensores.includes(s.id);
    const fit = on ? { ok: true } : check({ sensores: [...R.sensores, s.id] });
    return `<button class="tile ${fit.ok ? '' : 'nofit'}" aria-pressed="${on}" data-sensor="${s.id}" aria-label="${esc(s.name)}${fit.ok ? '' : ': no entra'}">
      <canvas data-look="sensor:${s.id}" aria-hidden="true"></canvas>
      <span class="t-info"><b>${esc(s.name)}</b>
      <span class="sees">ve: ${s.sees.map((id) => `<span class="mini-chip" title="${SEE_NAME[id]}">${I.svg(id, 16)}${SEE_NAME[id]}</span>`).join('')}</span>
      <span class="spec">${s.weight} g · ${s.pins} ${s.pins > 1 ? 'pines' : 'pin'}</span></span>
      ${fit.ok ? '' : '<span class="stamp-no">NO ENTRA</span>'}${on ? `<span class="t-ok">${I.svg('check', 20)}</span>` : ''}</button>`;
  }
  function marker(key, c, on) {
    return `<button class="marker ${on ? 'on' : ''}" aria-pressed="${on}" aria-label="Color ${c}" data-color="${key}:${c}"><svg viewBox="0 0 34 70" width="30" height="62" aria-hidden="true"><path d="M5 30h24v32a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" fill="#fff" stroke="#2A2833" stroke-width="3"/><rect x="3" y="3" width="28" height="30" rx="7" fill="${c}" stroke="#2A2833" stroke-width="3"/><path d="M9 9v14" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".5"/></svg></button>`;
  }
  const lookGrid = (key, list) => `<div class="looks">${list.map(([id, name]) => `<button class="look-opt" aria-pressed="${App.S.robot[key] === id}" data-lookopt="${key}:${id}" aria-label="${name}"><canvas data-look="${key}:${id}" aria-hidden="true"></canvas><span>${name}</span></button>`).join('')}</div>`;

  function render(arg) {
    if (arg === 'piezas' || arg === 'pintar') T.tab = arg;
    const R = App.S.robot, st = C.specStats(R), vis = C.visibleMask(R.sensores);
    $('#v-taller').innerHTML = `
      <div class="taller">
        <div class="card tape side-card">
          <div class="bot-stage" id="botStage"><canvas id="bigBot" aria-label="Tu robot visto desde arriba"></canvas></div>
          <div class="bot-name" id="botNameShow">${esc(R.name)}</div>
          <div class="gauges">
            <div class="gauge" id="gW"><div class="g-label">Peso</div>${scaleGauge(st.weight)}<div class="g-num ${st.okW && st.weight > C.LIMITS.weight * 0.9 ? 'warn' : ''}">${st.weight} <small>de ${C.LIMITS.weight} g</small></div></div>
            <div class="gauge" id="gP"><div class="g-label">Pines</div>${boardGauge(st.pins)}<div class="g-num ${st.pins >= C.LIMITS.pins ? 'warn' : ''}">${st.pins} <small>de ${C.LIMITS.pins}</small></div></div>
          </div>
          <div class="sees-row" aria-label="Lo que ve tu robot">${C.FEATURES.map((F, i) => `<span class="dotico ${vis[i] ? '' : 'off'}" title="${esc(F.label)}">${App.SEE[i].icon === 'bat' ? I.battery(1, 22) : I.svg(App.SEE[i].icon, 22)}${vis[i] ? '' : I.svg('lock', 12, 'lk')}</span>`).join('')}</div>
          <button class="btn go big" id="tListo">¡Listo!</button>
        </div>
        <div class="card main-card">
          <div class="tabs2" role="tablist">
            <button role="tab" aria-selected="${T.tab === 'piezas'}" data-ttab="piezas">${I.svg('taller', 24)}Piezas</button>
            <button role="tab" aria-selected="${T.tab === 'pintar'}" data-ttab="pintar">${I.svg('paint', 24)}Pintar</button>
          </div>
          ${T.tab === 'piezas' ? `
            ${GROUPS.map(([g, label]) => `<section class="part-group"><h3>${label}</h3><div class="tiles">${C.PARTS[g].map((p) => tile(g, p, R[g] === p.id)).join('')}</div></section>`).join('')}
            <section class="part-group"><h3>Sensores</h3><div class="tiles">${C.SENSORS.map(sensorTile).join('')}</div></section>` : `
            <section class="part-group name-row"><h3>Nombre</h3><input class="name" id="botName" maxlength="${C.NAME_MAX}" value="${esc(R.name)}" aria-label="Nombre del robot" autocomplete="off"></section>
            <section class="part-group"><h3>Cuerpo</h3><div class="markers">${COLORS.map((c) => marker('body', c, R.body === c)).join('')}</div></section>
            <section class="part-group"><h3>Detalles</h3><div class="markers">${COLORS.map((c) => marker('accent', c, R.accent === c)).join('')}</div></section>
            <section class="part-group"><h3>Cara</h3>${lookGrid('face', FACES)}</section>
            <section class="part-group"><h3>Calco</h3>${lookGrid('calco', CALCOS)}</section>
            <section class="part-group"><h3>Extra</h3>${lookGrid('accesorio', ACCS)}</section>`}
        </div>
      </div>`;
    const stage = $('#bigBot');
    D.portrait(stage, R, { fit: 27, mood: T.wiggle ? 'happy' : 'neutral' });
    if (T.wiggle) { App.wiggle($('#botStage')); T.wiggle = false; }
    $$('#v-taller canvas[data-look]').forEach((cv) => {
      const [k, v] = cv.dataset.look.split(':');
      const look = Object.assign({}, R);
      if (k === 'sensor') look.sensores = [v];
      else look[k] = v;
      D.portrait(cv, look, { fit: 27 });
    });
    bind();
  }

  function refresh() { render(); App.changed(); App.renderNav(); }

  function bind() {
    $('#tListo').addEventListener('click', () => App.Taller.finish());
    $$('[data-ttab]').forEach((b) => b.addEventListener('click', () => { T.tab = b.dataset.ttab; App.Snd.click(); render(); }));
    $$('[data-part]').forEach((b) => b.addEventListener('click', () => {
      const [g, id] = b.dataset.part.split(':');
      if (App.S.robot[g] === id) return;
      if (apply({ [g]: id })) refresh();
    }));
    $$('[data-sensor]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.sensor, cur = App.S.robot.sensores;
      const list = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      if (apply({ sensores: list })) refresh();
    }));
    const nm = $('#botName');
    if (nm) {
      nm.addEventListener('input', () => {
        const v = nm.value.trim();
        App.S.robot.name = v || App.DEFAULT_NAME;
        $('#botNameShow').textContent = App.S.robot.name;
        $('#meName').textContent = App.S.robot.name;
        App.save();
      });
      nm.addEventListener('change', () => {
        const v = App.S.robot.name;
        if (v !== App.DEFAULT_NAME) { App.S.flags.named = true; App.S.flags.pintado = true; }
        T.wiggle = true;
        App.wiggle($('#botStage'));
        App.changed();
        App.renderNav();
      });
    }
    $$('[data-color]').forEach((b) => b.addEventListener('click', () => {
      const [k, c] = b.dataset.color.split(':');
      App.S.robot[k] = c;
      styled();
    }));
    $$('[data-lookopt]').forEach((b) => b.addEventListener('click', () => {
      const [k, v] = b.dataset.lookopt.split(':');
      App.S.robot[k] = v;
      styled();
    }));
  }
  function styled() {
    App.S.flags.styled = true;
    App.S.flags.pintado = true;
    App.Snd.click();
    T.wiggle = true;
    refresh();
  }

  App.Taller = {
    finish() {
      App.S.flags.listo = true;
      App.Snd.ding();
      // The next mission is "Pintalo y ponele nombre": stay in the Taller on the Pintar tab,
      // unless the robot was already painted/named (or the kid chose "después").
      const painted = App.S.flags.pintado || App.S.flags.pintarSkip;
      if (painted) App.go('entrenar');
      else App.go('taller', 'pintar');
    },
  };
  App.views.taller = { render };
})();
