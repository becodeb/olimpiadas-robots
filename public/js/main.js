/* main.js — boot: nav, first-run intro, first screen. */
(function () {
  'use strict';
  const App = window.App;
  window.__olimp = { App };
  App.renderNav();
  const first = App.S.flags.listo ? 'entrenar' : 'taller';
  App.go(first, first === 'taller' ? 'piezas' : undefined);
  App.renderMission();
  if (!App.S.introSeen) App.showIntro(() => App.renderMission());
})();
