// HTTP natif : ce module oriente les requêtes, les modules métier interrogent PostgreSQL.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { catalog, parseFilters } from './catalog.js';
import { web } from './web.js';
import { tileService } from './tiles.js';

// OWASP A02 : liste fermée des ressources publiques. Une URL ne devient jamais directement un chemin disque.
const assets = new Map([
  ['/admin', ['admin.html', 'text/html; charset=utf-8']],
  ['/admin.js', ['admin.js', 'text/javascript; charset=utf-8']],
  ['/admin.css', ['admin.css', 'text/css; charset=utf-8']],
  ['/qemat.js', ['qemat.js', 'text/javascript; charset=utf-8']],
  ['/experience.js', ['experience.js', 'text/javascript; charset=utf-8']],
  // Les illustrations locales sont aussi utilisées dans les articles et services.
  ...Array.from({ length: 41 }, (_, i) => [
    '/media/' + i + '.webp',
    ['media/' + i + '.webp', 'image/webp'],
  ]),
  ['/journal.js', ['journal.js', 'text/javascript; charset=utf-8']],
  ['/securite', ['index.html', 'text/html; charset=utf-8']],
  ['/journal', ['index.html', 'text/html; charset=utf-8']],
  ['/politiques', ['index.html', 'text/html; charset=utf-8']],
  ['/leaflet.js', ['../backend/node_modules/leaflet/dist/leaflet.js', 'text/javascript']],
  ['/leaflet.css', ['../backend/node_modules/leaflet/dist/leaflet.css', 'text/css']],
  ['/qemwork.jpeg', ['qemwork.jpeg', 'image/jpeg']],
  ['/lots.png', ['lots.png', 'image/png']],
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
]);

// Même routeur pour la recette du catalogue et le serveur réel ; les écritures sont absentes du mode isolé.
export function createApp(db, { demo = false, log = console.error, sms } = {}) {
  const data = catalog(db);
  const service = demo ? null : web(db, sms);
  const tiles = tileService();
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    // OWASP A02 : restreindre les sources de scripts, les images et l’intégration dans un cadre tiers.
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'",
    );
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    // Un seul format de réponse simplifie le traitement des succès et des erreurs côté client.
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    // OWASP A10 : rejeter une URL illisible avant de tenter le routage.
    let route;
    try {
      route = new URL(req.url, 'http://localhost');
    } catch {
      return json(400, { error: 'URL invalide.' });
    }
    if (route.pathname.startsWith('/api/tiles/')) {
      if (req.method !== 'GET') return json(405, { error: 'Lecture uniquement.' });
      return tiles(route, res, json);
    }
    // Déléguer les routes de session et d’écriture avant le bloc réservé aux lectures publiques.
    if (
      service &&
      (route.pathname.startsWith('/auth/') ||
        (route.pathname.startsWith('/api/') &&
          !['/api/listings', '/api/categories', '/api/health'].includes(route.pathname)))
    )
      return service(req, res, route, json);

    // Toutes les autres ressources sont en lecture seule.
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return json(405, { error: 'Méthode non autorisée.' });
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/health') {
        await db.query('SELECT 1 FROM market.public_listings LIMIT 0');
        return json(200, { status: 'ok' });
      }
      if (url.pathname === '/api/categories') return json(200, { items: await data.categories() });
      // Valider les paramètres avant de construire la requête de catalogue.
      if (url.pathname === '/api/listings') {
        const filters = parseFilters(url.searchParams);
        if (!filters) return json(400, { error: 'Filtres invalides.' });
        return json(200, { ...(await data.listings(filters)), demo });
      }
      // Un fichier présent dans le dépôt n’est pas nécessairement public.
      const asset = assets.get(url.pathname);
      if (!asset) return json(404, { error: 'Page introuvable.' });
      const [filename, type] = asset;
      const body = await readFile(new URL(`../../frontend/${filename}`, import.meta.url));
      res.writeHead(200, { 'Content-Type': type });
      res.end(body);
    } catch (error) {
      // OWASP A09 : conserver un indice de diagnostic sans renvoyer le détail de l’exception au client.
      log('Erreur serveur', error.code ?? error.name);
      json(503, { error: 'Service temporairement indisponible.' });
    }
  });
}
