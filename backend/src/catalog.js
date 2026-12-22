// Distinguer les valeurs acceptées par le métier du texte libre envoyé par le navigateur.
const modes = new Set(['DIRECT', 'AUCTION']);
// OWASP A05 : la direction SQL ne peut pas être un paramètre de valeur. Seuls ces deux littéraux sont insérés.
const orders = { recent: 'DESC', oldest: 'ASC' };

export const catalog = (db) => ({
  // N’exposer que les catégories actives et les libellés nécessaires à l’interface.
  async categories() {
    const { rows } = await db.query(
      'SELECT slug, label_fr AS label FROM market.categories WHERE active ORDER BY label_fr, slug',
    );
    return rows;
  },

  // Lecture publique : projeter explicitement les colonnes pour ne pas exposer seller_id.
  async listings({ category, mode, sort, page }) {
    // Charger une ligne supplémentaire indique si une page suivante existe sans compter tout le catalogue.
    const size = 12;
    // La vue écarte les brouillons ; les jointures donnent le nom de la ville et la catégorie.
    // OWASP A05 : les valeurs liées restent des données. NULL signifie que le filtre est absent.
    const { rows } = await db.query(
      `
      SELECT l.id, l.title, l.description, l.condition, l.mode,
             l.direct_price_xaf::text AS price_xaf, trim_scale(l.quantity)::text AS quantity,
             l.unit, l.published_at, c.slug AS category, c.label_fr AS category_label,
             city.name AS city
      FROM market.public_listings AS l
      JOIN market.categories AS c ON c.id = l.category_id AND c.active
      JOIN market.cities AS city ON city.id = l.city_id
      WHERE ($1::text IS NULL OR c.slug = $1)
        AND ($2::market.listing_mode IS NULL OR l.mode = $2)
      ORDER BY l.published_at ${orders[sort]} NULLS LAST, l.id ASC
      LIMIT $3 OFFSET $4`,
      [category, mode, size + 1, (page - 1) * size],
    );
    return { items: rows.slice(0, size), page, has_more: rows.length > size };
  },
});

// Écarter paramètres inconnus ou répétés avant la lecture SQL.
export function parseFilters(params) {
  const keys = new Set(['category', 'mode', 'sort', 'page']);
  if ([...params.keys()].some((key) => !keys.has(key) || params.getAll(key).length !== 1))
    return null;
  const category = params.get('category');
  const mode = params.get('mode');
  const sort = params.get('sort') ?? 'recent';
  const page = params.get('page') ?? '1';
  if (
    (category !== null && !/^[a-z0-9][a-z0-9-]{0,79}$/.test(category)) ||
    (mode !== null && !modes.has(mode)) ||
    !Object.hasOwn(orders, sort) ||
    !/^[1-9]\d{0,2}$/.test(page)
  )
    return null;
  return { category, mode, sort, page: Number(page) };
}
