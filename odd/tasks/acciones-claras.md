# Acciones claras y batería/tiempo a la vista

## Objective
Make it obvious what each action does, and give battery and remaining time a prominent place.

## Problem / why
User feedback 2026-12-01: "no se entiende bien qué hace cada acción"; battery and time are among the
most important variables and should be visible somewhere else besides the chip row.

## Scope
- Action preview: hover/focus (and long-press on touch) on an action button plays a ~1.5 s ghost of
  YOUR robot doing that action in the current situation, simulated with the real core physics
  (rival keeps its motion). One-line caption under the buttons.
- First-time tour: before the first question, the robot shows its 6 moves one by one (no long text).
- Battery + time scoreboard: big drawn battery and pie clock above the ring in Entrenar, with a tiny
  "why it matters" line; same for both robots in duels, the synced Copa matches and the replay.

## Route / TDD
Delegated direct (2+ non-trivial files: core.js preview API, entrenar.js, ring.js, CSS). TDD off; RDD off.
Checks: npm test, e2e-solo, e2e-clase, a new unit test for the preview API.

## Tasks
- [x] A1 Core preview API + test (645c7fd)
- [x] A2 Entrenar: preview on hover/focus/long-press + caption + first-time tour
- [x] A3 Battery/time scoreboard in Entrenar, duels, Copa and replay
- [x] A4 Deploy (tools/deploy.sh) and live check

## Progress
- 2026-12-01: document created.
- 2026-12-01: done — 645c7fd, bc24744, f1a958d, 475e8ad; npm test 33/33 (parent spot check), e2e-solo + e2e-clase 36/36 green; deployed.
