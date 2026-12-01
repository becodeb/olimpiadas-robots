# Olimpíadas de Robots — versión para clase (multijugador, intuitiva, hecha a mano)

## Objective
Turn the artifact prototype into a real web app deployed at `https://olimpiadas.becode.com.ar`
(Coolify of becode), where a whole class (≈24 students, one computer each) plays together.

## Problem / why
User feedback on the prototype (2026-11-30): liked it, but "too much text and too many buttons,
you can't tell what to do or which button to press". Wants more interaction between students
and a hand-drawn, pretty, unique look.

## Scope
- Intuitive flow: a persistent "mission" bar that always says what to do now, with ONE big action.
  Advanced brain views (map, influence, code, example list) hidden behind "Ver su cerebro".
- Hand-drawn visual system: squared-notebook paper, marker colors, wobbly ink strokes ("line boil"),
  masking-tape panels, handwritten fonts. Legible on a washed-out projector.
- Class mode (anonymous: robot names only, no real names):
  teacher creates a class → 4-letter code; students join with code + robot name; brains sync to server;
  challenge classmates' robots asynchronously (server simulates, sends a recording everyone replays
  identically); defenses show up as notifications; class ranking; best-design vote; live final started
  from the projector page, same match on every screen, bets with analyst points and cheers.
- Solo mode keeps working without a class (and if the network fails).
- Projector page for the teacher: big join code, live ranking, feed, final controls, bets bar, cheers.

## Class session design (user input 2026-11-30)
Play time ≈ 12:50–13:40 (~45–50 min), ~26 students, must be fun for everyone (girls, non-gamers):
characters with personality, rich customization, sticker album of non-winning achievements,
losing leads straight to "teach me this", social features (vote, cheer, class goal), pictures over text.
Teacher-controlled phases from the projector page: Llegada → Entrenar → Desafíos → "últimos 5 minutos"
countdown → Torneo (brains frozen, server plays the whole cup instantly, semis + final shown live with
bets and cheers, each student sees how far their robot got) → Premios. Teacher can advance any phase early.

## Single class, no join code (user decision 2026-11-30)
Only ONE class plays it. No class code: students open the site, name their robot and are in.
The server auto-creates a single class on startup; the teacher authenticates on `/proyector` with a
secret `TEACHER_KEY` (Coolify env var). "Empezar una clase nueva" archives the current one and resets.
Class creation through the public API is disabled.

## Constraints
- No real student names stored. Teacher can remove/rename an inappropriate robot name.
- Never depends on the projector: everything is visible on each student's screen.
- Code lives in the PRIVATE repo becodeb/olimpiadas-robots (user approved 2026-12-01); Coolify builds
  branch feat/clase-multijugador with the root Dockerfile using its own deploy key.
- Node 22, no npm dependencies on the server (http + fs only). Shared `core.js` runs in browser and server.

## Route / TDD
- TDD: off (no project configuration, not requested). Ordinary functional checks: `node --test` for
  the server and a Playwright run of the full flow (Chromium at /usr/bin/chromium, NODE_PATH=/tmp/pw/node_modules).
- RDD: off globally (user decision 2026-09-23) → no native review.

## Tasks
- [x] T1 Server + recordings (delegated writer: 2+ non-trivial files) — done: 6a8c8b5, 40f2b52, 5e97494; `npm test` 17/17 (parent spot check) — `server/`, `public/core.js` recording API, `node --test`.
- [x] T2 Hand-drawn visual system + intuitive solo flow (delegated writer) — done: 56dead8, 3d0f5d9; e2e-solo 17/17 ok (parent re-ran with real fonts: only 2 console 404s, to fix in T3); npm test 17/17.
- [x] T3 Class features in the student app + projector page (delegated writer) — done: 772b9d4..0b9d599; npm test 29/29 (parent spot check); e2e-clase 36/36, e2e-solo ok.
- [x] T4 Dockerfile + Coolify deploy at olimpiadas.becode.com.ar (inline: deploy actions). App created 2026-11-30 (uuid qgfwouphbkieqh3tarkvjtyo, /data volume, labels fixed to port 3000); placeholder live, healthz 200. Redeploy: `tools/deploy.sh`. Coolify caps the Dockerfile at ~98 KB (one shell arg, base64'd): bundle is esbuild-minified + brotli + Z85 → 96 KB, right at the limit; e2e-solo and e2e-clase pass against that exact minified tree (deploy/app). → Superseded 2026-12-01: new git-based app `olimpiadas` uuid jxt7n1dtcq0odvgqot5daces (deploy key my5ukdxtt8bzmdaew26vqa3j, /data volume, TEACHER_KEY env, labels on port 3000); old app qgfwouphbkieqh3tarkvjtyo stopped, domain moved to an sslip placeholder (not deleted). `tools/deploy.sh` = push + deploy.
- [~] T5 Live verification — partial: live smoke OK (student joins class, teacher key 200 / bad key 403, no console errors), then class reset to a clean `llegada`. Full class flow verified only locally on the deployed bundle; not yet with real students.

## Acceptance criteria
- A first-time student can go Taller → Entrenar → Ring → Repetición following only the mission bar.
- Two browsers in the same class: B challenges A, both see the same replay; A gets a notification.
- Projector starts a final; every student sees the same match, can bet and cheer; bets settle.
- No console errors; no horizontal scroll at 390 px; works offline in solo mode.

## Progress
- 2026-11-30: repo created, prototype imported as baseline (adc893f), branch `feat/clase-multijugador`.
- Engram mirror `odd/clase-multijugador/tasks`: PENDING (mem_save returned ambiguous_project for olimpiadas-robots).

## Next step
User tries it in class. Optional: delete the stopped old Coolify app (user decision).
