BEGIN;
-- Les illustrations initiales restent dans le dépôt. Leur présence à l’écran
-- dépend de ces lignes, comme celle des nouveaux visuels réencodés.
CREATE TABLE market.gallery (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 area text NOT NULL CHECK(area IN ('hero','ad')),
 alt text NOT NULL CHECK(length(alt) BETWEEN 1 AND 120),
 asset smallint CHECK(asset BETWEEN 31 AND 40),
 photo bytea CHECK(octet_length(photo) BETWEEN 1 AND 1500000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(num_nonnulls(asset,photo)=1)
);
INSERT INTO market.gallery(area,alt,asset)
SELECT CASE WHEN n<=5 THEN 'hero' ELSE 'ad' END,label,n+30
FROM unnest(ARRAY['Ingénieure sur un chantier','Stock de briques en terre cuite',
 'Perceuse sur établi','Professionnels consultant une annonce','Pelle mécanique au coucher du soleil',
 'Engins de terrassement','Carrelage et sanitaires','Outillage professionnel',
 'Profilés en acier','Professionnels du bâtiment']) WITH ORDINALITY AS t(label,n);
REVOKE ALL ON market.gallery FROM PUBLIC;
GRANT SELECT,INSERT,DELETE ON market.gallery TO qem_web_v1;
COMMIT;
