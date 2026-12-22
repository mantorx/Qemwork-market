import { writeFile } from 'node:fs/promises';
// Réservé à un opérateur habilité. Ne jamais journaliser la sortie.
import pg from 'pg';
import { vault } from './web.js';
import { z } from 'zod';
// Outil d’exploitation privé : refuser une sortie redirigée vers un journal.
if (!process.stdout.isTTY) throw Error('Terminal privé requis.');
// Utiliser la connexion du support, distincte du serveur public.
const pool = new pg.Pool({ connectionString: process.env.SUPPORT_DATABASE_URL });
if (!process.env.SUPPORT_DATABASE_URL) throw Error('Accès support non configuré.');
try {
  const id = process.argv[2];
  // Sans référence, ne montrer que les métadonnées des demandes.
  if (!id) {
    console.table(
      (
        await pool.query(
          'SELECT id,created_at,mailed_at FROM market_private.inquiries ORDER BY created_at DESC LIMIT 50',
        )
      ).rows,
    );
  } else {
    const { rows } = await pool.query('SELECT payload FROM market_private.inquiries WHERE id=$1', [
      z.uuid().parse(id),
    ]);
    if (rows.length) {
      // Déchiffrer uniquement le dossier demandé par l’opérateur habilité.
      const { files = [], ...request } = JSON.parse(
        vault(process.env.DATA_KEY).open(rows[0].payload),
      );
      console.log(JSON.stringify({ ...request, attachments: files.length }, null, 2));
      if (process.argv[3] === '--export') {
        for (const [index, file] of files.entries()) {
          const ext = z.enum(['txt', 'webp']).parse(file.format);
          // Éviter l’écrasement et ne jamais reprendre un nom de fichier fourni par un tiers.
          await writeFile(id + '-' + (index + 1) + '.' + ext, Buffer.from(file.data, 'base64'), {
            flag: 'wx',
            mode: 0o600,
          });
        }
      }
    }
  }
} finally {
  await pool.end();
}
