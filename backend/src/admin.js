import { z } from 'zod';
// Seules les décisions énumérées sont acceptées ; aucune commande SQL ne vient du client.
const command = z.strictObject({
  version: z.number().int().positive().optional(),
  id: z.uuid(),
  action: z.enum([
    'approve',
    'reject',
    'disable',
    'enable',
    'process',
    'resolve',
    'display',
    'withdraw',
    'reviewReport',
    'resolveReport',
    'dismissReport',
  ]),
});
const conflict = () => {
  throw Object.assign(Error('Action indisponible. Actualisez la console.'), { status: 409 });
};
// Compter toutes les lignes pertinentes, puis charger uniquement la page demandée pour chaque rubrique.
export async function overview(pool, url) {
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .parse(url.searchParams.get('page') ?? 1);
  const rows = async (sql) =>
    (await pool.query(sql + ' LIMIT 26 OFFSET $1', [(page - 1) * 25])).rows;
  const counts = (
    await pool.query(`SELECT
 (SELECT count(*) FROM market.users WHERE status='ACTIVE') AS active,
 (SELECT count(*) FROM market.public_listings WHERE mode='DIRECT') AS direct,
 (SELECT count(*) FROM market.auctions WHERE status='OPEN' AND starts_at<=now() AND ends_at>now()) AS auctions,
 (SELECT count(*) FROM market.bids) AS bids,
 (SELECT count(*) FROM market.reports WHERE listing_id IS NOT NULL AND status IN ('OPEN','IN_REVIEW')) AS reports,
 (SELECT count(*) FROM market.listings WHERE status='REVIEW') AS review,
 (SELECT count(*) FROM market_private.inquiries WHERE kind='Assistance' AND state IN ('NEW','PROCESSING')) AS pending,
 (SELECT count(*) FROM market_private.inquiries WHERE state='LIVE') AS live`)
  ).rows[0];
  // Ne pas joindre les coordonnées et pièces des dossiers à la réponse générale.
  const lists = {
    reports: await rows(`SELECT r.id,r.status,r.reason_code,r.created_at,l.title,l.id AS listing
      FROM market.reports r JOIN market.listings l ON l.id=r.listing_id
      ORDER BY (r.status IN ('OPEN','IN_REVIEW')) DESC,r.created_at DESC,r.id`),
    listings:
      await rows(`SELECT l.id,l.version,l.title,l.status,l.mode,l.condition,l.quantity,l.unit,l.description,w.asking_price,c.name AS city,l.created_at
   FROM market.listings l JOIN market.web_lots w ON l.id=w.listing_id JOIN market.cities c ON c.id=l.city_id
   ORDER BY (l.status='REVIEW') DESC,l.created_at DESC,l.id`),
    accounts:
      await rows(`SELECT u.id,u.status,u.created_at,EXISTS(SELECT FROM market.user_roles WHERE user_id=u.id AND role='ADMIN') AS admin
   FROM market.users u ORDER BY u.created_at DESC,u.id`),
    support: await rows(
      "SELECT id,state,created_at,mailed_at FROM market_private.inquiries WHERE kind='Assistance' ORDER BY (state='RESOLVED'),created_at DESC,id",
    ),
    ads: await rows(
      "SELECT id,state,created_at,mailed_at FROM market_private.inquiries WHERE kind='Publicité' ORDER BY (state='RESOLVED'),created_at DESC,id",
    ),
    history: await rows(
      'SELECT action,object_type,object_id,occurred_at FROM market_private.audit_log ORDER BY occurred_at DESC,id',
    ),
  };
  return { counts, lists, page };
}
// L’appelant contrôle le rôle ADMIN et fournit une transaction commune à la décision et à son audit.
export async function decision(db, user, data, open) {
  const { id, action, version } = command.parse(data);
  let type;
  if (action.endsWith('Report')) {
    type = 'report';
    const state = {
      reviewReport: 'IN_REVIEW',
      resolveReport: 'RESOLVED',
      dismissReport: 'DISMISSED',
    }[action];
    const result = await db.query(
      `UPDATE market.reports r SET status=$2 FROM market.listings l
      WHERE r.id=$1 AND l.id=r.listing_id AND r.status=$3 AND r.reporter_id<>$4 AND l.seller_id<>$4
      RETURNING r.listing_id,r.reason_code`,
      [id, state, state === 'IN_REVIEW' ? 'OPEN' : 'IN_REVIEW', user.id],
    );
    if (!result.rowCount) conflict();
    const row = result.rows[0];
    await db.query(
      'INSERT INTO market.moderation_actions(report_id,moderator_id,listing_id,action,reason_code) VALUES($1,$2,$3,$4,$5)',
      [id, user.id, row.listing_id, action, row.reason_code],
    );
  } else if (action === 'approve' || action === 'reject') {
    type = 'listing';
    const state = action === 'approve' ? 'PUBLISHED' : 'REJECTED';
    // OWASP A01 : limiter la décision aux lots en attente et interdire l’auto-approbation.
    const lot = (
      await db.query(
        `UPDATE market.listings SET status=$2::market.listing_state,published_at=CASE WHEN $2::text='PUBLISHED' THEN now() END
   WHERE id=$1 AND status='REVIEW' AND seller_id<>$3 AND version=$4
   AND EXISTS(SELECT FROM market.users u WHERE u.id=seller_id AND u.status='ACTIVE') RETURNING mode`,
        [id, state, user.id, version],
      )
    ).rows[0];
    if (!lot) conflict();
    // La publication et l’ouverture de l’enchère doivent réussir ensemble.
    if (action === 'approve' && lot.mode === 'AUCTION') {
      const result = await db.query(
        `INSERT INTO market.auctions(listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id)
    SELECT l.id,l.seller_id,'OPEN',w.asking_price,5000,now(),now()+interval '7 days',p.id
    FROM market.listings l JOIN market.web_lots w ON w.listing_id=l.id
    JOIN market.policy_versions p ON p.kind='AUCTION' AND p.version='web-v1' WHERE l.id=$1`,
        [id],
      );
      if (result.rowCount !== 1) conflict();
    }
  } else if (action === 'disable' || action === 'enable') {
    type = 'user';
    // Empêcher la suspension du compte courant et des autres administrateurs.
    const disable = action === 'disable';
    const result = await db.query(
      `UPDATE market.users SET status=$2 WHERE id=$1 AND id<>$3 AND status=$4
   AND NOT EXISTS(SELECT FROM market.user_roles WHERE user_id=$1 AND role='ADMIN')`,
      [id, disable ? 'DISABLED' : 'ACTIVE', user.id, disable ? 'ACTIVE' : 'DISABLED'],
    );
    if (!result.rowCount) conflict();
    // Invalider les sessions existantes pour qu’une réactivation ne restaure pas les anciens accès.
    if (disable)
      await db.query(
        'UPDATE market_private.auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [id],
      );
  } else {
    type = 'inquiry';
    // Verrouiller la demande pour empêcher deux décisions concurrentes incompatibles.
    const row = (
      await db.query(
        'SELECT state,kind,payload FROM market_private.inquiries WHERE id=$1 FOR UPDATE',
        [id],
      )
    ).rows[0];
    if (!row) conflict();
    // OWASP A06 : chaque action possède des états de départ autorisés.
    const states = {
      process: ['NEW'],
      resolve: ['NEW', 'PROCESSING'],
      display: ['NEW', 'PROCESSING'],
      withdraw: ['LIVE'],
    };
    if (!states[action].includes(row.state)) conflict();
    let banner = null;
    // Seule une image réencodée issue d’une demande publicitaire peut devenir publique.
    if (action === 'display') {
      const image = JSON.parse(open(row.payload)).files?.find((f) => f.format === 'webp');
      if (row.kind !== 'Publicité' || !image) conflict();
      banner = Buffer.from(image.data, 'base64');
    }
    await db.query('UPDATE market_private.inquiries SET state=$2,banner=$3 WHERE id=$1', [
      id,
      { process: 'PROCESSING', resolve: 'RESOLVED', display: 'LIVE', withdraw: 'RESOLVED' }[action],
      banner,
    ]);
  }
  // OWASP A09 : inscrire acteur, cible et décision dans la transaction, sans contenu personnel.
  await db.query(
    "INSERT INTO market_private.audit_log(actor_id,action,object_type,object_id,result_code) VALUES($1,$2,$3,$4,'OK')",
    [user.id, action, type, id],
  );
  return { ok: true };
}
// Distinguer la diffusion publique des images validées et la consultation privée des dossiers.
export async function adminRead(pool, url, json, res, open) {
  const path = url.pathname;
  if (path === '/api/admin') return json(200, await overview(pool, url));
  if (path === '/api/banners')
    return json(
      200,
      (
        await pool.query(
          "SELECT id FROM market_private.inquiries WHERE state='LIVE' ORDER BY created_at DESC",
        )
      ).rows,
    );
  const id = z.uuid().parse(url.searchParams.get('id'));
  if (path === '/api/admin/request') {
    const row = (await pool.query('SELECT payload FROM market_private.inquiries WHERE id=$1', [id]))
      .rows[0];
    if (!row) return json(404, { error: 'Demande absente.' });
    const { reason, message, files = [] } = JSON.parse(open(row.payload));
    return json(200, { reason, message, files });
  }
  const sql =
    path === '/api/banner'
      ? "SELECT banner AS photo FROM market_private.inquiries WHERE id=$1 AND state='LIVE'"
      : 'SELECT photo FROM market.web_lots WHERE listing_id=$1';
  const item = (await pool.query(sql, [id])).rows[0];
  if (!item?.photo) return json(404, { error: 'Visuel absent.' });
  res.writeHead(200, { 'Content-Type': 'image/webp' });
  res.end(item.photo);
}
