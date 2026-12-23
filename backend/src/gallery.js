import { z } from 'zod';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';

const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('remove'), id: z.uuid() }),
  z.strictObject({
    action: z.literal('add'),
    area: z.enum(['hero', 'ad']),
    alt: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[^<>\x00-\x1f]+$/u),
    image: z.string().min(4).max(4000000).base64(),
  }),
]);

// Aucun chemin, nom de fichier ou lien distant fourni par le navigateur.
export async function gallery(pool, url, res, json) {
  if (url.pathname === '/api/gallery') {
    const { rows } = await pool.query(`SELECT id,area,alt,asset IS NOT NULL AS illustration
      FROM market.gallery ORDER BY asset NULLS FIRST,created_at DESC,id`);
    return json(200, rows);
  }
  const {
    rows: [item],
  } = await pool.query('SELECT asset,photo FROM market.gallery WHERE id=$1', [
    z.uuid().parse(url.searchParams.get('id')),
  ]);
  if (!item) return json(404, { error: 'Visuel absent.' });
  const bytes =
    item.photo ??
    (await readFile(new URL('../../frontend/media/' + item.asset + '.webp', import.meta.url)));
  res.writeHead(200, { 'Content-Type': 'image/webp' });
  res.end(bytes);
}

// OWASP A08 : décoder le contenu réel avant stockage. La conversion WebP
// supprime les métadonnées (notamment GPS) et interdit les SVG et animations.
export async function prepareImage(data, fail) {
  const input = command.parse(data);
  if (input.action === 'remove') return input;
  try {
    const image = sharp(Buffer.from(input.image, 'base64'), {
      limitInputPixels: 24000000,
      failOn: 'warning',
    });
    const meta = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || meta.pages > 1) throw Error();
    const photo = await image
      .rotate()
      .resize({ width: 1920, height: 1200, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    if (photo.length > 1500000) throw Error();
    return { action: 'add', area: input.area, alt: input.alt, photo };
  } catch {
    fail(400, 'Image illisible ou trop grande. Choisissez un JPEG, PNG ou WebP fixe.');
  }
}

export async function changeGallery(db, user, input, fail) {
  // Revérifier les droits dans la transaction après le décodage de l’image.
  const role = await db.query(
    `SELECT 1 FROM market.user_roles r JOIN market.users u ON u.id=r.user_id
     WHERE r.user_id=$1 AND r.role='ADMIN' AND u.status='ACTIVE'`,
    [user.id],
  );
  if (!role.rowCount) fail(403, 'Accès réservé.');
  let result;
  if (input.action === 'add') {
    // Deux administrateurs peuvent importer simultanément : sérialiser le plafond.
    await db.query('SELECT pg_advisory_xact_lock(12871, $1)', [input.area === 'hero' ? 1 : 2]);
    result = await db.query(
      `INSERT INTO market.gallery(area,alt,photo) SELECT $1,$2,$3
      WHERE (SELECT count(*) FROM market.gallery WHERE area=$1)<12 RETURNING id`,
      [input.area, input.alt, input.photo],
    );
    if (!result.rowCount) fail(409, 'Douze visuels maximum par emplacement.');
  } else {
    result = await db.query('DELETE FROM market.gallery WHERE id=$1 RETURNING id', [input.id]);
    if (!result.rowCount) fail(404, 'Ce visuel a déjà été supprimé.');
  }
  const { id } = result.rows[0];
  await db.query(
    `INSERT INTO market_private.audit_log(actor_id,action,object_type,object_id,result_code)
    VALUES($1,$2,'gallery',$3,'OK')`,
    [user.id, 'gallery_' + input.action, id],
  );
  return { id };
}
