// Tester le contrat HTTP du catalogue indépendamment des gestes de navigation.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { makeDemoDB } from '../src/demo-db.js';
import { createApp } from '../src/app.js';

let db, server, base;
before(async () => {
  db = await makeDemoDB();
  server = createApp(db, { demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (db) await db.close();
});
const get = (path, options) => fetch(base + path, options);

test('la page et ses ressources sont servies par le back-end', async () => {
  for (const [path, type] of [
    ['/', 'text/html'],
    ['/app.js', 'text/javascript'],
    ['/styles.css', 'text/css'],
  ]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), new RegExp(type));
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const policy = response.headers.get('content-security-policy');
    assert.ok(policy.includes("connect-src 'self';") && policy.includes("img-src 'self' data:;"));
    assert.ok((await response.text()).length > 100);
  }
  assert.equal((await get('/PROJECT.md')).status, 404);
  for (const path of ['/.env', '/.git/config', '/backend/src/web.js', '/backend/package-lock.json'])
    assert.equal((await get(path)).status, 404);
});
test('le service SQL et les trois catégories sont disponibles', async () => {
  assert.deepEqual(await (await get('/api/health')).json(), { status: 'ok' });
  assert.equal((await (await get('/api/categories')).json()).items.length, 3);
});
test('le catalogue ne publie ni brouillon ni identifiant de vendeur', async () => {
  const result = await (await get('/api/listings')).json();
  assert.equal(result.demo, true);
  assert.equal(result.items.length, 3);
  assert.equal(result.items[0].title, 'Lot de parpaings creux');
  assert.equal(result.items[0].price_xaf, '75000');
  for (const item of result.items) {
    assert.notEqual(item.title, 'Lot non publié');
    assert.equal(Object.hasOwn(item, 'seller_id'), false);
  }
});
test('filtres, tri et page suivante vide', async () => {
  const read = async (q) => (await (await get('/api/listings?' + q)).json()).items;
  assert.equal((await read('category=outillage'))[0].title, 'Perforateur professionnel');
  assert.equal((await read('sort=oldest'))[0].title, 'Bétonnière de chantier');
  assert.deepEqual(await read('mode=AUCTION'), []);
  assert.deepEqual(await read('page=2'), []);
});
test('filtres hors format et méthode non autorisée', async () => {
  for (const q of [
    'page=0',
    'mode=autre',
    'sort=alternatif',
    'category=',
    'sort=recent&sort=oldest',
  ]) {
    assert.equal((await get('/api/listings?' + q)).status, 400);
  }
  assert.equal((await get('/api/listings', { method: 'POST' })).status, 405);
});
test('la pagination limite et sépare les résultats', async () => {
  await db.query(`
    INSERT INTO market.listings
      (seller_id, category_id, city_id, title, description, condition, quantity, unit, mode, direct_price_xaf, status, published_at)
    SELECT l.seller_id, l.category_id, l.city_id, 'Lot de test ' || n, '', 'NEW', 1, 'pièce', 'DIRECT', 1000, 'PUBLISHED', l.published_at
    FROM market.listings l CROSS JOIN generate_series(1,12) AS n WHERE l.title = 'Lot de parpaings creux'`);
  const first = await (await get('/api/listings?page=1')).json();
  const second = await (await get('/api/listings?page=2')).json();
  assert.deepEqual(
    [first.items.length, first.has_more, second.items.length, second.has_more],
    [12, true, 3, false],
  );
  assert.equal(new Set([...first.items, ...second.items].map(({ id }) => id)).size, 15);
});
