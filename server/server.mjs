// Entry point: PORT (3000), DATA_DIR (./data), TEACHER_KEY (else generated in DATA_DIR/teacher-key.txt),
// AVISO_MS (5 min), TORNEO_BET_MS (20 s), TORNEO_REVEAL_MS (6 s), TORNEO_GAP_MS (6 s).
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
