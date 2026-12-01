# Horario automático, guía docente y modo muestra

## Objective
The class runs by itself on schedule (the teacher may not be present), the teacher panel guides with a
recommended timeline, and a teacher demo never joins the class.

## Problem / why
User 2026-12-01: a demo robot left on the projector would be challengeable/votable/in the Copa;
wants the schedule guide in the teacher panel with recommendations; the end must be automatic and
always finish by 13:40 (or 2 min before); kids may continue alone; times editable, defaults as recommended.

## Scope
- Server-side schedule (works with the projector closed), timezone America/Argentina/Buenos_Aires.
  Defaults: llegada at class start, 12:50 entrenar, 13:10 desafios, 13:22 aviso (5 min), 13:27 torneo,
  13:38 premios. Auto on by default; editable times; pause/resume; manual "Pasar ahora" still works.
- Copa must fit: everything (reveal + live matches) ends before the premios time; compress bet windows
  and gaps if needed. Premios start when the final ends, never later than the scheduled time.
- Teacher panel: timeline with current step highlighted and a recommendation line.
- Awards reveal auto-advances on the projector when nobody clicks.
- Self-explanatory teacher panel (user 2026-12-01): every control labelled with text, a "¿Qué hago?" card,
  a status line saying what happens next and when; if a press is expected, one loud explicit button.
- Energy cost visible on action buttons (training + replay) as 0–3 bolts from the real drain model,
  in the hover caption, and the scoreboard battery drops during the preview.
- Demo mode: "Hacer una muestra" opens the student app in demo mode; never registers in the class.
- Post-fight training only when there is something to fix (user 2026-12-01): Chispa becomes a little
  torero (waits near the edge, dodges when attacked) so a push-only robot usually loses the first time;
  correcting is ALWAYS possible ("Ver por qué" after any fight, win or loss), but the MANDATORY
  tutorial/mission step to correct appears only after a lost duel or a lost round, opening that exact
  moment; a clean win celebrates and moves on. Same rule for league, classmates and Copa.
- Battery must matter (user 2026-12-01): drain by effort (idle ~0, driving low, pushing in contact high,
  tool use a big chunk, embestida the most), persists across the duel's rounds; chica ≈ 25 s of nonstop
  pushing, grande ≈ 50 s. Below 20 % the robot gets slow/weak; at 0 it barely moves. In the ring: a TALL
  VERTICAL hand-drawn battery on each side of the ring (under each robot's name, ~ring height; yours left,
  rival right; green→yellow→red, big %, blinking red + crossed bolt below 20 %; horizontal bars on narrow
  screens), also in the synced Copa and the projector, small battery over each robot (red + blinking when low), tired face,
  commentator lines. Rebalance machine rivals and keep duels resolving (fewer timeouts).

## Route / TDD
Delegated direct (server + projector + student app). TDD off; RDD off.
Queued after `acciones-claras` (same files: proyector.js, copa.js).

## Tasks
- [x] H1 Server schedule + Copa time budget + tests
- [x] H2 Teacher panel timeline/recommendation/editor + auto awards
- [x] H3 Demo mode in the student app
- [x] H4 Chispa as a beatable-but-tricky sparring + correction only after losses
- [x] H6 Battery that must be rationed + visible in the ring + rival rebalance
- [x] H5 Deploy and live check

## Progress
- 2026-12-01: document created; waiting for the acciones-claras writer to finish.
- 2026-12-01: done — 20c22e5, 0f00170, a4e8e79, 0c6f644, 619b244, 5211626, c78f05e (+ parent fix: yellow caption color); npm test 57/57, e2e-solo 43 ok (parent re-run), e2e-clase 49 ok, e2e-horario 11 ok (writer). Rounds ending on the clock: 71% → 57% (still the most common outcome). Deployed.
