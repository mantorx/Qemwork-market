import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

export async function makeDemoDB() {
  const db = new PGlite();
  try {
    for (const file of ['001_catalog.sql', 'demo_seed.sql']) {
      await db.exec(await readFile(new URL(`../db/${file}`, import.meta.url), 'utf8'));
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
