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
- Demo mode: "Hacer una muestra" opens the student app in demo mode; never registers in the class.

## Route / TDD
Delegated direct (server + projector + student app). TDD off; RDD off.
Queued after `acciones-claras` (same files: proyector.js, copa.js).

## Tasks
- [ ] H1 Server schedule + Copa time budget + tests
- [ ] H2 Teacher panel timeline/recommendation/editor + auto awards
- [ ] H3 Demo mode in the student app
- [ ] H4 Deploy and live check

## Progress
- 2026-12-01: document created; waiting for the acciones-claras writer to finish.
