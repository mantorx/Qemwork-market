-- Chargé uniquement dans la base de démo en mémoire.
-- Jeu illustratif réservé à un environnement distinct des ventes réelles.
BEGIN;
INSERT INTO market.users (id) VALUES ('10000000-0000-4000-8000-000000000001');
INSERT INTO market.categories (slug, label_fr, label_en) VALUES
  ('materiaux', 'Matériaux', 'Materials'), ('outillage', 'Outillage', 'Tools'),
  ('equipements', 'Équipements', 'Equipment');
INSERT INTO market.cities (name) VALUES ('Yaoundé'), ('Douala');
INSERT INTO market.listings
  (seller_id, category_id, city_id, title, description, condition, quantity, unit, mode, direct_price_xaf, status, published_at)
SELECT '10000000-0000-4000-8000-000000000001', c.id, ci.id,
       v.title, v.description, v.condition, v.quantity, v.unit,
       v.mode::market.listing_mode, v.price, v.status,
       CASE WHEN v.status = 'PUBLISHED' THEN TIMESTAMPTZ '2026-12-01 10:00:00+00' + make_interval(days => v.day) END
FROM (VALUES
 ('materiaux', 'Yaoundé', 'Lot de parpaings creux', 'Parpaings 15 × 20 × 40 cm. Lot de 120 pièces.', 'NEW', 120, 'pièces', 'DIRECT', 75000, 'PUBLISHED', 2),
 ('outillage', 'Douala', 'Perforateur professionnel', 'Perforateur d’occasion avec coffret et poignée latérale.', 'USED', 1, 'pièce', 'DIRECT', 65000, 'PUBLISHED', 1),
 ('equipements', 'Yaoundé', 'Bétonnière de chantier', 'Cuve de 160 litres, sur roues. Matériel d’occasion.', 'USED', 1, 'pièce', 'DIRECT', 180000, 'PUBLISHED', 0),
 ('outillage', 'Yaoundé', 'Lot non publié', 'Brouillon de test invisible dans le catalogue.', 'NEW', 1, 'pièce', 'DIRECT', 1000, 'DRAFT', 0)
) AS v(slug, city, title, description, condition, quantity, unit, mode, price, status, day)
JOIN market.categories c ON c.slug = v.slug
JOIN market.cities ci ON ci.name = v.city;
COMMIT;
