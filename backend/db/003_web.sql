-- Compléter le socle sans le remplacer : identité web, demandes et informations des lots.
BEGIN;
CREATE TABLE market_private.credentials(
 user_id uuid PRIMARY KEY REFERENCES market.users, password_hash text, google_sub text UNIQUE,
 CHECK(password_hash IS NOT NULL OR google_sub IS NOT NULL));
CREATE TABLE market_private.inquiries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payload bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), mailed_at timestamptz);
CREATE TABLE market.web_lots(
 listing_id uuid PRIMARY KEY REFERENCES market.listings,
 lat numeric(6,2) NOT NULL CHECK(lat BETWEEN 1 AND 14),
 lng numeric(6,2) NOT NULL CHECK(lng BETWEEN 8 AND 17),
 asking_price market.xaf NOT NULL, photo bytea, CHECK(octet_length(photo)<=1500000));
INSERT INTO market.categories(slug,label_fr,label_en) VALUES
 ('materiaux','Matériaux','Materials'),('outillage','Outillage','Tools'),('equipements','Équipements','Equipment');
INSERT INTO market.cities(name) VALUES ('Douala'),('Yaoundé'),('Bafoussam'),('Garoua'),('Kribi');
INSERT INTO market.policy_versions(kind,version,effective_at,content_hash)
 VALUES ('AUCTION','web-v1',now(),sha256(convert_to('5% | 48h | 3 jours','UTF8')));
REVOKE ALL ON ALL TABLES IN SCHEMA market,market_private FROM PUBLIC;
COMMIT;
