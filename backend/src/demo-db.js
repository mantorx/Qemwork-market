import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

// PGlite permet de tester les lectures dans une base éphémère indépendante de PostgreSQL local.
export async function makeDemoDB() {
  const db = new PGlite();
  try {
    // Créer le schéma réduit avant les données fictives ; ne pas superposer ces scripts à la V1.
    for (const file of ['001_catalog.sql', 'demo_seed.sql']) {
      await db.exec(await readFile(new URL(`../db/${file}`, import.meta.url), 'utf8'));
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
