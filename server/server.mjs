// Entry point: PORT (3000), DATA_DIR (./data), TEACHER_KEY (else generated in DATA_DIR/teacher-key.txt),
// AVISO_MS (5 min), TORNEO_BET_MS (20 s), TORNEO_REVEAL_MS (6 s), TORNEO_GAP_MS (6 s), TORNEO_LEAD_MS (3 s),
// AUTO_SCHEDULE (on; 0/off turns the automatic timetable off for new classes), SCHEDULE_TICK_MS (5000),
// CLOCK_OFFSET_MS (0; shifts the server clock, only for tests).
import { createServer } from './app.mjs';

const app = createServer();
const port = await app.listen(Number(process.env.PORT) || 3000, '0.0.0.0');
console.log(`Olimpíadas de Robots escuchando en el puerto ${port}`);

let closing = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    await app.close();
    process.exit(0);
  });
}
