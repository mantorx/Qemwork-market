import { createApp } from './app.js';
import { makeDemoDB } from './demo-db.js';

const db = await makeDemoDB();
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT invalide.');
const server = createApp(db, { demo: true });
server.listen(port, '127.0.0.1', () => console.log(`QemWork Market (démo) : http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.close().catch(() => { process.exitCode = 1; })));
}
