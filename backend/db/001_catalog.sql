-- Migration de départ, à appliquer exclusivement sur une base neuve isolée.
-- Catalogue réduit : ne pas le confondre avec les 46 tables du socle V1.
BEGIN;
CREATE SCHEMA market;
REVOKE ALL ON SCHEMA market FROM PUBLIC;
CREATE TYPE market.listing_mode AS ENUM ('DIRECT', 'AUCTION');
CREATE TABLE market.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);
CREATE TABLE market.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  label_fr text NOT NULL,
  label_en text NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE market.cities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);
CREATE TABLE market.listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES market.users(id),
  category_id uuid NOT NULL REFERENCES market.categories(id),
  city_id uuid NOT NULL REFERENCES market.cities(id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text NOT NULL CHECK (char_length(description) <= 5000),
  condition text NOT NULL CHECK (condition IN ('NEW', 'USED')),
  quantity numeric(18,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL,
  mode market.listing_mode NOT NULL,
  direct_price_xaf bigint CHECK (direct_price_xaf BETWEEN 1 AND 1000000000000),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  published_at timestamptz,
  CHECK ((mode = 'DIRECT') = (direct_price_xaf IS NOT NULL)),
  CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
);
CREATE INDEX catalog_feed_idx ON market.listings(published_at DESC, id) WHERE status = 'PUBLISHED';
CREATE VIEW market.public_listings WITH (security_barrier = true) AS
  SELECT id, category_id, city_id, title, description, condition, quantity, unit,
         mode, direct_price_xaf, published_at
  FROM market.listings
  WHERE status = 'PUBLISHED';
REVOKE ALL ON ALL TABLES IN SCHEMA market FROM PUBLIC;
COMMIT;
