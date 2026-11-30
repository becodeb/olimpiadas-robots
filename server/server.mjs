// Entry point: PORT (default 3000), DATA_DIR (default ./data), FINAL_BET_MS (default 25000).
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
