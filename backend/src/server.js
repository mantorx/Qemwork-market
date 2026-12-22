import pg from 'pg';
import { createApp } from './app.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL manquante. Configurez .env à la racine ou lancez npm run demo.');
  process.exit(1);
}

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT invalide.');
const db = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 3000, statement_timeout: 5000 });
db.on('error', (error) => console.error('Connexion PostgreSQL indisponible.', error.code ?? error.name));
const server = createApp(db);
server.listen(port, '127.0.0.1', () => console.log(`QemWork Market : http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.end().catch(() => { process.exitCode = 1; })));
}
