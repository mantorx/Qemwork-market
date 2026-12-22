-- Après vérification humaine. psql -v ON_ERROR_STOP=1 -v lot=UUID -v version=NUMERO -f db/approve.sql
-- Décider de la publication dans une transaction pour éviter une validation partielle.
BEGIN;
SET LOCAL search_path=market,pg_catalog;
WITH approved AS (
 UPDATE listings SET status='PUBLISHED',published_at=now()
 WHERE id=:'lot' AND version=:'version'::integer AND status='REVIEW' RETURNING *
)
INSERT INTO auctions(listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id)
 SELECT l.id,l.seller_id,'OPEN',w.asking_price,5000,now(),now()+interval '7 days',p.id
 FROM approved l JOIN web_lots w ON w.listing_id=l.id
 JOIN policy_versions p ON p.kind='AUCTION' AND p.version='web-v1' WHERE l.mode='AUCTION';
COMMIT;
