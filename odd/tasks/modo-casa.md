# Seguir jugando en casa (modo libre, progreso que no se pierde)

## Objective
The class loved it (2026-12-01: 22 robots, 462 examples taught, 15 robots hit the 25 cap, the Copa ran
end to end). Turn it into a game they can keep playing at home: no timetable, just fun and improvement,
and never lose anyone's progress.

## Constraints (user, 2026-12-01)
- People may be playing: deploy only when nobody (or almost nobody) is online; a restart keeps data
  (SIGTERM flushes, /data volume) but cuts live connections for a few seconds.
- Do not lose today's class (code COPA). Read-only backup: backups/clase-COPA-20261201-172333.json (gitignored).
- Never press/trigger "Clase nueva" for this.

## Scope
1. Progress never lost: full student progress (robot, examples, stickers, flags, stats, league results)
   synced to the server; a personal "código para casa" (e.g. LUNA-472) restores everything on another
   computer as the same player; existing players get codes on load; teacher panel lists codes (copy all).
2. Free mode ("Modo libre"): after the class, no timetable; challenges, votes and ranking always open;
   teacher can still start a Copa by hand. Today's class (phase premios) migrates to libre on load.
3. Budget 25 → 40 and never blocking (most redundant example replaced) — 0640f8d already does the
   non-blocking part at 25.
4. Gameplay for the long run: battery per round (full each round; round 3 "¡media pila!"), energy cost
   shown in the thought bubbles; "Mientras no estabas" summary of challenges received; Liga 2 with
   tougher machine rivals after beating the first 4; more stickers that reward improvement.

## Route / TDD
Delegated direct (server + core + UI). TDD off; RDD off. Old class files must load without loss (test).

## Tasks
- [x] M0 Non-blocking budget fix (0640f8d, not deployed yet)
- [ ] M1 Server: progress sync, home codes, libre phase + migration, budget 40, tests
- [ ] M2 UI: code display/restore, teacher codes list, libre mode, "mientras no estabas"
- [ ] M3 Gameplay: battery per round, cost in bubbles, Liga 2, stickers
- [ ] M4 Deploy when nobody is online; verify the COPA class survived (22 robots, 462 examples)

## Progress
- 2026-12-01 14:30: backup taken; document created.
