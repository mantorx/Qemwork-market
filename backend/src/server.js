// Point d’entrée de npm start. Le pilote pg relie Node.js à PostgreSQL.
import pg from 'pg';
import { createApp } from './app.js';
import { paymentPolicy } from './payments.js';

// OWASP A02 : lire la configuration privée côté serveur et refuser le démarrage sans base configurée.
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL manquante. Configurez .env à la racine ou lancez npm run demo.');
  process.exit(1);
}

// Valider la plage autorisée avant d’ouvrir le port.
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT invalide.');
// Partager cinq connexions au maximum et borner les délais pour préserver les ressources.
const db = new pg.Pool({
  connectionString,
  max: 5,
  connectionTimeoutMillis: 3000,
  statement_timeout: 5000,
});
// OWASP A09 : journaliser un code technique, pas la chaîne de connexion ni la requête.
db.on('error', (error) =>
  console.error('Connexion PostgreSQL indisponible.', error.code ?? error.name),
);
// Injecter le pool dans le routeur permet de substituer une base isolée pour les tests.
const server = createApp(db);
// Relire les échéances au démarrage puis toutes les minutes, sans chevauchement local.
let closing = false;
async function closeDue() {
  if (closing) return;
  closing = true;
  try {
    await db.query('SELECT market.close_due_web()');
    if (!paymentPolicy.enabled && paymentPolicy.reason === 'NO_PROVIDER')
      await db.query('SELECT market.expire_unpaid_disabled_web()');
  } catch (error) {
    console.error('Traitement des échéances différé', error.code ?? error.name);
  } finally {
    closing = false;
  }
}
server.once('listening', closeDue);
const clock = setInterval(closeDue, 60000);
clock.unref();
server.once('close', () => clearInterval(clock));
// Dans Compose, seul Caddy publie des ports sur le poste. Hors conteneur : boucle locale.
const host = process.env.CONTAINER_PROXY === 'caddy' ? '0.0.0.0' : '127.0.0.1';
server.listen(port, host, () => console.log('QemWork Market : serveur prêt sur le port', port));
// Fermer le serveur avant le pool pour laisser finir les requêtes en cours.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () =>
    server.close(() =>
      db.end().catch(() => {
        process.exitCode = 1;
      }),
    ),
  );
}
