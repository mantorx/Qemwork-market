// Lancement explicite uniquement, sur une base neuve créée par cette recette.
// Créer une base temporaire afin de vérifier les écritures sans toucher aux comptes du site.
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import nodemailer from 'nodemailer';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { vault } from '../src/web.js';
assert.equal(process.env.QEMWORK_TEST_ONLY, '1');
const name = 'qem_web_test_' + randomBytes(8).toString('hex');
const admin = new pg.Client({ database: 'postgres' });
await admin.connect();
await admin.query('CREATE DATABASE ' + name + ' TEMPLATE template0');
let server, db, pool;
try {
  db = new pg.Client({ database: name });
  await db.connect();
  for (const path of [
    'v1/001_schema',
    'v1/002_workflows',
    '003_web',
    '004_permissions',
    '005_messages',
    '006_admin',
    '007_email',
    '008_seller',
    '009_phone',
    '010_operations',
    '011_expiry',
    '012_gallery',
  ])
    await db.query(await readFile(new URL('../db/' + path + '.sql', import.meta.url), 'utf8'));
  pool = new pg.Pool({ database: name, max: 1 });
  await pool.query('SET ROLE qem_web_v1');
  process.env.APP_ORIGIN = 'http://127.0.0.1:3100';
  process.env.DATA_KEY = randomBytes(32).toString('hex');
  delete process.env.GMAIL_USER;
  delete process.env.SMTP_HOST;
  process.env.GOOGLE_CLIENT_ID = randomUUID();
  process.env.GOOGLE_CLIENT_SECRET = randomUUID();
  // Transport capturé en mémoire : aucune livraison extérieure pendant la recette.
  const mailbox = [];
  nodemailer.createTransport = () => ({
    async sendMail(message) {
      mailbox.push(message);
      return { accepted: message.subject.includes('Demande reçue') ? [] : [message.to] };
    },
  });
  process.env.GMAIL_USER = 'sender@example.invalid';
  process.env.GMAIL_APP_PASSWORD = randomUUID();
  // Aucun appel externe : le fournisseur de recette ne voit que des données synthétiques.
  const sid = 'VE' + randomBytes(16).toString('hex');
  const sms = async (path, fields) =>
    path === 'Verifications'
      ? { status: 'pending', to: fields.To, sid }
      : {
          status: fields.Code === '123456' ? 'approved' : 'pending',
          sid: fields.VerificationSid,
          to: '+237600000003',
        };
  server = createApp(pool, { sms });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  // Ne pas suivre la redirection : tester le protocole local sans contacter Google.
  const start = await fetch(base + '/auth/google', { redirect: 'manual' });
  assert.equal(start.status, 303);
  const target = new URL(start.headers.get('location'));
  assert.equal(target.hostname, 'accounts.google.com');
  assert.equal(target.searchParams.get('redirect_uri'), process.env.APP_ORIGIN + '/auth/callback');
  const headers = { cookie: start.headers.get('set-cookie').split(';')[0] };
  assert.equal((await fetch(base + '/auth/callback?state=wrong', { headers })).status, 403);
  const denied = await fetch(
    base + '/auth/callback?error=access_denied&state=' + target.searchParams.get('state'),
    { headers, redirect: 'manual' },
  );
  assert.equal(denied.headers.get('location'), '/?auth=failed');
  assert.match(denied.headers.get('set-cookie'), /Max-Age=0/);
  console.log('OK Google : redirection, état invalide et annulation sans échange externe');
  let cookie = '';
  async function call(path, body, status = 200, origin = process.env.APP_ORIGIN) {
    const res = await fetch(base + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, status, path + ' ' + res.status + ' ' + (data.error || ''));
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return data;
  }
  const person = { first: 'Jeanne', last: "N'Goma", reason: 'Autre', phone: '+237600000001' };
  await call('contact', { ...person, channel: 'callback', area: 'Douala' }, 201);
  await call('contact', { ...person, channel: 'callback', extra: true }, 400);
  await call('contact', { ...person, channel: 'callback' }, 403, 'https://example.invalid');
  const inquiry = {
    ...person,
    channel: 'contact',
    email: 'qa@example.invalid',
    message: 'Besoin d’un outil',
  };
  assert.equal((await call('contact', inquiry, 201)).mailed, false);
  const row = (
    await db.query('SELECT payload FROM market_private.inquiries ORDER BY created_at DESC LIMIT 1')
  ).rows[0];
  assert.deepEqual(JSON.parse(vault(process.env.DATA_KEY).open(row.payload)), inquiry);
  console.log('OK contact, rappel, origine, champs, chiffrement');
  const login = { email: 'qa@example.invalid', password: randomBytes(20).toString('hex') };
  await call('admin', undefined, 401);
  await call('admin/gallery', {}, 401);
  await call('portfolio?side=buy', undefined, 401);
  await call('payments/quote?reservation=' + randomUUID(), undefined, 401);
  await call('payments/attempts', {}, 401);
  assert.equal((await call('register', login)).mailed, true);
  const verification = mailbox.at(-1).text.match(/[0-9]{8}/)[0];
  await call('verify', { code: '00000000' }, 400);
  await call('verify', { code: verification });
  await call('verify', { code: verification }, 400);
  assert.equal((await call('session')).verified, true);
  await call('admin', undefined, 403);
  await call('admin/gallery', {}, 403);
  await call('admin', { action: 'approve', id: randomUUID() }, 403);
  const sellerId = (await call('session')).reference;
  assert.equal((await call('session')).email, login.email);
  const previous = cookie;
  await call('logout', {});
  cookie = previous;
  assert.equal((await call('session')).email, null);
  await call('login', login);
  console.log('OK inscription, session, révocation, connexion');
  const photo = (await readFile(new URL('../../frontend/qemwork.jpeg', import.meta.url))).toString(
    'base64',
  );
  const request = {
    channel: 'qemat',
    message: 'Question sur les conditions',
    reason: 'Assistance',
    files: [{ type: 'jpeg', data: photo }],
  };
  await call('contact', request, 201);
  const saved = (
    await db.query('SELECT payload FROM market_private.inquiries ORDER BY created_at DESC LIMIT 1')
  ).rows[0];
  const payload = JSON.parse(vault(process.env.DATA_KEY).open(saved.payload));
  assert.equal(payload.files[0].format, 'webp');
  assert.equal(payload.email, login.email);
  await call('contact', { ...request, files: Array(4).fill(request.files[0]) }, 400);
  console.log('OK assistance authentifiée, conversion et plafond de trois fichiers');
  const lot = {
    title: 'Lot de test',
    description: 'En bon état',
    category: 'outillage',
    city: 'Douala',
    condition: 'USED',
    quantity: 1,
    unit: 'lot',
    mode: 'AUCTION',
    price: 50000,
    lat: 4.052,
    lng: 9.701,
    photo,
  };
  const { id } = await call('publish', lot, 201);
  assert.equal((await call('activity'))[0].state, 'REVIEW');
  assert.equal((await call('listings')).items.length, 0);
  const sellerSession = cookie;
  await call('register', { email: 'admin@example.invalid', password: login.password });
  const adminId = (await call('session')).reference;
  await db.query("INSERT INTO market.user_roles(user_id,role) VALUES($1,'ADMIN')", [adminId]);
  const adminCookie = cookie;
  // Deux comptes avec le même mot de passe de recette doivent avoir des sels distincts.
  const hashes = (
    await db.query(
      'SELECT password_hash FROM market_private.credentials WHERE user_id=ANY($1::uuid[])',
      [[sellerId, adminId]],
    )
  ).rows;
  assert.equal(hashes.length, 2);
  assert.ok(
    hashes.every(
      (r) =>
        /^[a-f0-9]{64}:[a-f0-9]{128}$/.test(r.password_hash) &&
        !r.password_hash.includes(login.password),
    ),
  );
  assert.ok(hashes[0].password_hash.slice(0, 64) !== hashes[1].password_hash.slice(0, 64));
  assert.equal((await call('admin')).counts.review, '1');
  await call('admin', { action: 'disable', id: adminId }, 409);
  await call('admin', { action: 'approve', id, version: 1 });
  await call('admin', { action: 'approve', id, version: 1 }, 409);
  cookie = sellerSession;
  const [item] = await call('locations');
  assert.equal(item.id, id);
  assert.equal(Number(item.lat), 4.05);
  assert.equal((await fetch(base + '/api/photo/' + id)).status, 200);
  const seller = cookie;
  const offer = { auction: item.auction, amount: 50000, key: randomUUID(), accepted: true };
  await call('bid', offer, 409);
  await call('register', {
    email: 'buyer@example.invalid',
    password: login.password,
    phone: '+237600000002',
  });
  await call('bid', offer, 201);
  await call('bid', offer, 201);
  assert.equal((await call('activity')).length, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(mailbox.filter((m) => m.subject.includes('Nouvelle offre')).length, 1);
  const buyer = cookie;
  const { thread } = await call('messages', { listing: id, body: 'Lot divisible ?' }, 201);
  cookie = seller;
  assert.equal((await call('messages'))[0].id, thread);
  await call('messages', { thread, body: 'Oui, deux lots.' }, 201);
  cookie = buyer;
  assert.equal((await call('messages?id=' + thread))[1].body, 'Oui, deux lots.');
  await call('register', { email: 'third@example.invalid', password: login.password });
  await call('messages?id=' + thread, undefined, 404);
  await call('messages', { thread, body: 'Bonjour' }, 404);
  assert.deepEqual(await call('messages'), []);
  assert.deepEqual(await call('portfolio?side=buy'), []);
  assert.deepEqual(await call('portfolio?side=sell'), []);
  await call('portfolio?side=other', undefined, 400);
  cookie = buyer;
  const [purchase] = await call('portfolio?side=buy');
  assert.equal(purchase.thread, thread);
  assert.equal(Number(purchase.mine), offer.amount);
  assert.equal(purchase.reservation, null);
  cookie = seller;
  const [sale] = await call('portfolio?side=sell');
  assert.equal(sale.thread, thread);
  assert.equal(Number(sale.best), offer.amount);
  assert.equal(sale.mine, null);
  await call('manage-listing', { action: 'retire', id, status: 'PUBLISHED', version: 1 }, 409);
  cookie = adminCookie;
  await call('admin', { action: 'disable', id: sellerId });
  cookie = sellerSession;
  assert.equal((await call('session')).email, null);
  cookie = adminCookie;
  await call('admin', { action: 'enable', id: sellerId });
  const support = (await call('admin')).lists.support[0];
  await call('admin', { action: 'process', id: support.id });
  await call('admin', { action: 'resolve', id: support.id });
  assert.equal((await call('admin')).lists.history.length, 5);
  const ad = await call('contact', { ...request, reason: 'Publicité' }, 201);
  assert.equal((await call('admin')).lists.ads[0].id, ad.id);
  assert.equal((await call('admin/request?id=' + ad.id)).email, undefined);
  await call('admin', { action: 'display', id: ad.id });
  assert.equal((await call('banners'))[0].id, ad.id);
  assert.equal((await fetch(base + '/api/banner?id=' + ad.id)).status, 200);
  await call('admin', { action: 'withdraw', id: ad.id });
  assert.deepEqual(await call('banners'), []);
  assert.equal((await fetch(base + '/api/banner?id=' + ad.id)).status, 404);
  cookie = sellerSession;
  await call('login', login);
  const activeSeller = cookie;
  // Nouvelle fenêtre de quota pour la suite vendeur, sans relever les seuils du serveur.
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  mock.timers.tick(11 * 60 * 1000);
  cookie = adminCookie;
  const add = { action: 'add', area: 'hero', alt: 'Visuel de recette', image: photo };
  await call('admin/gallery', add, 403, 'https://example.invalid');
  await call('admin/gallery', { ...add, image: Buffer.from('<svg/>').toString('base64') }, 400);
  await call('admin/gallery', { ...add, area: 'other' }, 400);
  for (const area of ['hero', 'ad']) {
    const originals = (await call('gallery')).filter((r) => r.area === area);
    assert.equal(originals.length, 5);
    const { id } = await call('admin/gallery', { ...add, area });
    const list = await call('gallery');
    assert.equal(list.filter((r) => r.area === area).length, 6);
    assert.equal(list.find((r) => r.id === id).photo, undefined);
    const visual = await fetch(base + '/api/visual?id=' + id);
    assert.equal(visual.headers.get('content-type'), 'image/webp');
    assert.equal(Buffer.from(await visual.arrayBuffer()).toString('ascii', 8, 12), 'WEBP');
    for (const entry of [{ id }, ...originals])
      await call('admin/gallery', { action: 'remove', id: entry.id });
    assert.equal((await fetch(base + '/api/visual?id=' + id)).status, 404);
    assert.equal((await call('gallery')).filter((r) => r.area === area).length, 0);
  }
  cookie = activeSeller;
  mock.timers.tick(11 * 60 * 1000);
  console.log('OK sels distincts, galerie privée en écriture, ajout et retrait des deux séries');
  const notices = await call('notifications');
  assert.ok(notices.some((n) => n.event_type === 'MESSAGE'));
  assert.equal(notices.filter((n) => n.event_type === 'BID').length, 1);
  cookie = buyer;
  await call('notifications/read', { ids: notices.map((n) => n.id) });
  const report = { listing: id, reason: 'Litige', details: 'Désaccord sur la quantité' };
  await call('reports', report, 201);
  await call('reports', report, 409);
  const dossier = (await call('reports'))[0];
  await call('admin/report?id=' + dossier.id, undefined, 403);
  cookie = adminCookie;
  const stats = (await call('admin')).counts;
  assert.equal(stats.reports, '1');
  assert.equal(stats.bids, '1');
  assert.equal((await call('admin/report?id=' + dossier.id)).details, report.details);
  await call('admin', { action: 'resolveReport', id: dossier.id }, 409);
  await call('admin', { action: 'reviewReport', id: dossier.id });
  await call('admin', { action: 'resolveReport', id: dossier.id });
  cookie = buyer;
  assert.equal((await call('reports'))[0].status, 'RESOLVED');
  assert.ok((await call('notifications')).some((n) => n.event_type === 'REPORT_RESOLVED'));
  cookie = activeSeller;
  assert.equal((await call('session')).unread, notices.length);
  await call('notifications/read', { ids: notices.map((n) => n.id) });
  assert.equal((await call('session')).unread, 0);
  console.log('OK alertes privées, compteur, litige, décisions et statistiques');
  await call('phone/start', { phone: 'invalid' }, 400);
  await call('phone/start', { phone: '600000003' });
  cookie = buyer;
  await call('phone/check', { code: '123456' }, 400);
  cookie = activeSeller;
  await call('phone/check', { code: '000000' }, 400);
  assert.equal((await call('session')).phoneVerified, false);
  await call('phone/check', { code: '123456' });
  assert.equal((await call('session')).phoneVerified, true);
  await call('phone/check', { code: '123456' }, 409);
  console.log('OK SMS isolé : session, refus, confirmation et rejet du rejeu');
  const direct = await call('publish', { ...lot, mode: 'DIRECT', price: 75000 }, 201);
  const summaryPath = 'direct-summary?id=' + direct.id;
  assert.equal(
    (await call('portfolio?side=sell')).find((r) => r.id === direct.id).status,
    'REVIEW',
  );
  cookie = adminCookie;
  await call('admin', { action: 'approve', id: direct.id, version: 1 });
  cookie = activeSeller;
  await call(summaryPath, undefined, 409);
  cookie = buyer;
  const summary = await call(summaryPath);
  assert.equal(Number(summary.total), 78750);
  assert.equal(Number(summary.fee), 3750);
  assert.equal(summary.seller_id, undefined);
  await call('direct-summary?id=' + id, undefined, 409);
  assert.equal(
    Number((await call('locations')).find((r) => r.id === direct.id).estimated_fee),
    3750,
  );
  await call('messages', { listing: direct.id, body: 'Lot disponible ?' }, 201);
  const entry = (await call('portfolio?side=buy')).find((r) => r.id === direct.id);
  assert.equal(entry.mode, 'DIRECT');
  assert.equal(entry.reservation, null);
  const edit = {
    action: 'edit',
    id: direct.id,
    title: 'Lot corrigé',
    description: 'Lot complet',
    unit: 'sacs',
    price: 80000,
    quantity: 12.5,
    status: 'PUBLISHED',
    version: 1,
  };
  await call('manage-listing', edit, 404);
  await call('listing-history?id=' + direct.id, undefined, 404);
  cookie = activeSeller;
  await call('manage-listing', { ...edit, quantity: 0 }, 400);
  await call('manage-listing', edit);
  await call('manage-listing', edit, 409);
  assert.ok(!(await call('locations')).some((r) => r.id === direct.id));
  cookie = buyer;
  await call(summaryPath, undefined, 409);
  cookie = adminCookie;
  await call('admin', { action: 'approve', id: direct.id, version: 1 }, 409);
  await call('admin', { action: 'approve', id: direct.id, version: 2 });
  cookie = activeSeller;
  const revised = (await call('portfolio?side=sell')).find((r) => r.id === direct.id);
  assert.equal(Number(revised.quantity), 12.5);
  assert.equal(Number(revised.direct_price_xaf), 80000);
  await call('manage-listing', {
    action: 'retire',
    id: direct.id,
    status: 'PUBLISHED',
    version: 2,
  });
  await call('manage-listing', { ...edit, status: 'RETIRED', version: 3 });
  const events = await call('listing-history?id=' + direct.id);
  assert.deepEqual(
    events.map((e) => e.status),
    ['REVIEW', 'RETIRED', 'PUBLISHED', 'REVIEW', 'PUBLISHED', 'REVIEW'],
  );
  console.log(
    'OK stock, modération versionnée, retrait, remise en vente, historique privé et enchère protégée',
  );
  // Sans offre, retirer l’annonce doit également fermer l’enchère associée.
  // Réservation créée exclusivement dans la base éphémère, hors de l’API publique.
  cookie = adminCookie;
  await call('admin', { action: 'approve', id: direct.id, version: 4 });
  cookie = buyer;
  const session = await call('session');
  assert.equal(session.payments.enabled, false);
  const reservation = (
    await db.query('SELECT market.reserve_direct($1,$2,4,$3) AS id', [
      direct.id,
      session.reference,
      randomUUID(),
    ])
  ).rows[0].id;
  const urlQuote = 'payments/quote?reservation=' + reservation;
  const quote = await call(urlQuote);
  assert.equal(quote.payable, false);
  assert.equal(quote.eligible, true);
  assert.equal(Number(quote.amount), 4000);
  assert.equal(quote.currency, 'XAF');
  assert.equal(
    (await call('portfolio?side=buy')).find((r) => r.id === direct.id).reservation_id,
    reservation,
  );
  const attempt = { reservation, key: randomUUID() };
  await call('payments/attempts', { ...attempt, amount: 1 }, 400);
  await call('payments/attempts', attempt, 503);
  await call('payments/attempts', attempt, 503);
  cookie = activeSeller;
  await call(urlQuote, undefined, 404);
  await call('payments/attempts', attempt, 404);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM market.fee_payments')).rows[0].n, 0);
  assert.equal(
    (await db.query('SELECT count(*)::int AS n FROM market.contact_grants')).rows[0].n,
    0,
  );
  console.log('OK devis acheteur, refus de paiement, aucun encaissement ni accès au contact');
  const unsold = await call('publish', lot, 201);
  cookie = adminCookie;
  await call('admin', { action: 'approve', id: unsold.id, version: 1 });
  cookie = activeSeller;
  await call('manage-listing', {
    action: 'retire',
    id: unsold.id,
    status: 'PUBLISHED',
    version: 1,
  });
  assert.equal(
    (await db.query('SELECT status FROM market.auctions WHERE listing_id=$1', [unsold.id])).rows[0]
      .status,
    'CANCELLED',
  );
  console.log('OK suivi acheteur et vendeur, tiers exclu, estimation directe sans réservation');
  cookie = activeSeller;
  await call('forgot', { email: 'unknown@example.invalid' }, 202);
  await call('forgot', { email: login.email }, 202);
  await pool.query('SELECT 1');
  const code = mailbox.at(-1).text.match(/[0-9]{8}/)[0];
  const changed = { email: login.email, password: randomBytes(20).toString('hex') };
  await call('reset', { ...changed, code });
  await call('reset', { ...changed, code }, 400);
  assert.equal((await call('session')).email, null);
  await call('login', login, 401);
  await call('login', changed);
  // Deux enchères passées uniquement dans la base éphémère, sans modifier l’horloge SQL.
  for (const withOffer of [false, true]) {
    const listing = randomUUID(),
      auction = randomUUID();
    await db.query(
      `INSERT INTO market.listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,status)
      SELECT $1,seller_id,category_id,city_id,title,condition,quantity,unit,mode,'PUBLISHED'
      FROM market.listings WHERE id=$2`,
      [listing, id],
    );
    await db.query(
      'INSERT INTO market.web_lots(listing_id,lat,lng,asking_price) VALUES($1,4,9,50000)',
      [listing],
    );
    await db.query(
      `INSERT INTO market.auctions(id,listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id)
      SELECT $1,$2,seller_id,'OPEN',50000,5000,now()-interval '2 hours',now()-interval '1 minute',policy_id
      FROM market.auctions WHERE id=$3`,
      [auction, listing, item.auction],
    );
    if (withOffer)
      await db.query(
        `INSERT INTO market.bids(auction_id,seller_id,bidder_id,amount_xaf,request_key,accepted_at)
      VALUES($1,$2,$3,50000,$4,now()-interval '10 minutes')`,
        [auction, sellerId, session.reference, randomUUID()],
      );
    assert.equal((await pool.query('SELECT market.close_due_web() AS n')).rows[0].n, 1);
    assert.equal((await pool.query('SELECT market.close_due_web() AS n')).rows[0].n, 0);
    assert.equal(
      (await db.query('SELECT status FROM market.auctions WHERE id=$1', [auction])).rows[0].status,
      withOffer ? 'WINNER_RESERVED' : 'CLOSED_NO_BID',
    );
  }
  cookie = buyer;
  assert.ok((await call('notifications')).some((n) => n.event_type === 'AUCTION_WINNER'));
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM market.notifications WHERE state='PENDING' AND (channel<>'IN_APP' OR event_type='AUCTION_FEE_REMINDER')",
      )
    ).rows[0].n,
    0,
  );
  assert.equal((await db.query('SELECT count(*)::int AS n FROM market.fee_payments')).rows[0].n, 0);
  console.log('OK clôture rejouable avec et sans offre, aucun paiement ni rappel actif');
  // Avancer les échéances uniquement dans la base éphémère. Le serveur réel
  // n'accepte jamais de date ni d'identifiant pour déclencher une expiration.
  const expire = async () =>
    (await pool.query('SELECT market.expire_unpaid_disabled_web() AS n')).rows[0].n;
  assert.equal(await expire(), 0);
  const due = await db.query(`UPDATE market.reservations SET
    created_at=now()-interval '49 hours',deadline_at=now()-interval '1 minute'
    WHERE state='HELD' RETURNING id,mode,listing_id,auction_id`);
  assert.equal(due.rowCount, 2);
  const winner = due.rows.find((r) => r.mode === 'AUCTION');
  // Une tentative en attente interdit la remise en vente, même si le délai est passé.
  await db.query(
    `INSERT INTO market.fee_payments(payer_id,quote_id,expected_xaf,provider,request_key)
    SELECT $1,id,fee_xaf,'isolated-test',$2 FROM market.fee_quotes WHERE reservation_id=$3`,
    [session.reference, randomUUID(), reservation],
  );
  await db.query('BEGIN');
  try {
    await db.query('SELECT id FROM market.listings WHERE id=$1 FOR UPDATE', [winner.listing_id]);
    assert.equal(await expire(), 0);
  } finally {
    await db.query('ROLLBACK');
  }
  assert.equal(await expire(), 1);
  assert.equal(await expire(), 0);
  const reopened = (
    await db.query(
      `SELECT a.status,l.status AS lot,r.state,
      a.ends_at-a.starts_at=old.ends_at-old.starts_at AS duration,
      a.starting_price_xaf=old.starting_price_xaf AS price
      FROM market.auctions a JOIN market.auctions old ON old.id=a.previous_auction_id
      JOIN market.listings l ON l.id=a.listing_id JOIN market.reservations r ON r.auction_id=old.id
      WHERE old.id=$1`,
      [winner.auction_id],
    )
  ).rows;
  assert.deepEqual(reopened, [
    { status: 'OPEN', lot: 'PUBLISHED', state: 'EXPIRED', duration: true, price: true },
  ]);
  assert.equal(
    (await db.query('SELECT state FROM market.reservations WHERE id=$1', [reservation])).rows[0]
      .state,
    'HELD',
  );
  assert.equal((await db.query('SELECT 1 FROM market.sanctions')).rowCount, 0);
  assert.equal(
    (await call('notifications')).filter((n) => n.event_type === 'EXPIRED_NO_PENALTY').length,
    1,
  );
  // Retirer seulement la tentative synthétique pour tester aussi le chemin direct.
  await db.query("DELETE FROM market.fee_payments WHERE provider='isolated-test'");
  assert.equal(await expire(), 1);
  assert.equal(await expire(), 0);
  assert.ok((await call('locations')).some((l) => l.id === direct.id));
  assert.equal((await call(urlQuote)).eligible, false);
  assert.equal((await db.query('SELECT 1 FROM market.sanctions')).rowCount, 0);
  console.log(
    'OK expirations directes et enchères sans sanction, verrou, tentative protégée et rejeu',
  );
  console.log(
    'OK confirmation, récupération, usage unique, sessions et alerte vendeur sans doublon (transport isolé)',
  );
  console.log('OK publicité : en attente, diffusion, retrait');
  console.log('OK autorisations, approbation, révocation, traitement et audit');
  console.log('OK conversation acheteur/vendeur, tiers exclu');
  console.log('OK publication, modération, carte, photo, auto-enchère refusée, offre idempotente');
} finally {
  mock.timers.reset();
  server?.close();
  await pool?.end();
  await db?.end();
  await admin.query('DROP DATABASE ' + name);
  await admin.end();
}
