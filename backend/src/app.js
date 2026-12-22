import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { catalog, parseFilters } from './catalog.js';

const assets = new Map([
  ['/qemwork.jpeg', ['qemwork.jpeg', 'image/jpeg']],
  ['/lots.png', ['lots.png', 'image/png']],
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']]
]);

export function createApp(db, { demo = false, log = console.error } = {}) {
  const data = catalog(db);
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const preview = demo ? "img-src 'self' blob:; media-src 'self' blob:;" : '';
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; " + preview);
    res.setHeader('Cache-Control', 'no-store');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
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
      if (url.pathname === '/api/listings') {
        const filters = parseFilters(url.searchParams);
        if (!filters) return json(400, { error: 'Filtres invalides.' });
        return json(200, { ...(await data.listings(filters)), demo });
      }
      const asset = assets.get(url.pathname);
      if (!asset) return json(404, { error: 'Page introuvable.' });
      const [filename, type] = asset;
      const body = await readFile(new URL(`../../frontend/${filename}`, import.meta.url));
      res.writeHead(200, { 'Content-Type': type });
      res.end(body);
    } catch (error) {
      log('Erreur serveur', error.code ?? error.name);
      json(503, { error: 'Service temporairement indisponible.' });
    }
  });
}

