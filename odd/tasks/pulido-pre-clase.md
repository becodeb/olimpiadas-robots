# Pulido antes de la primera clase (2026-12-01, clase 12:45)

## Objective
Fix the risks found in the pre-class analysis so the first real class is fun and fits 12:50–13:40.

## Evidence (measured 2026-12-01)
Average duel 63 s at ×1 (2.5 rounds); 57 % of rounds end on the clock; server computes a 26-robot cup in 0.2 s.

## Tasks (priority order; drop from the bottom if time runs out)
- [x] P1 Rounds 15 s + shrinking ring in the last ~6 s (sudden death) so almost every round ends with someone out; edge sensor uses the current radius; rebalance; target < 25 % rounds on the clock.
- [x] P2 Declutter Entrenar: no duplicated battery/time chips, one hint, everything important above the fold at 1366×768.
- [x] P3 Bigger ring in the projector live match.
- [x] P4 Automatic light mode for slow computers (no line boil, fewer particles, 30 fps cap) + `?liviano`.
- [x] P5 More varied lab situations (themes: rival at the edge, me at the edge, low battery, little time, pushed, side attack), never the same theme twice in a row.
- [x] P6 Correction loop: after one correction the mission becomes "¡Revancha!"; any rematch win moves on.

## Route / TDD
Delegated direct, single writer (shared files), hard deadline 11:50 Buenos Aires (14:50 UTC). TDD off; RDD off.
Checks: npm test, e2e-solo, e2e-clase, e2e-horario.

## Progress
- 2026-12-01 10:45: document created.
- 2026-12-01 11:05: all done — 5047949, 125167b, fa6e97f, 6148561, 9758949, 057a33c; npm test 58/58 (parent spot check); writer: e2e-solo 43, e2e-clase 49, e2e-horario green. Clock-ended rounds 57% → 19%. Deployed.
