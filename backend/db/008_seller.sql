BEGIN;
-- Le stock V1 est un lot indivisible : zéro disponibilité = retrait, jamais quantité nulle.
GRANT UPDATE(title,description,quantity,unit,direct_price_xaf,version,updated_at)
 ON market.listings TO qem_web_v1;
GRANT UPDATE(asking_price) ON market.web_lots TO qem_web_v1;
CREATE TABLE market_private.listing_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id uuid NOT NULL REFERENCES market.listings,
  version integer NOT NULL,
  status market.listing_state NOT NULL,
  quantity numeric(18,3) NOT NULL,
  unit text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX listing_events_recent ON market_private.listing_events(listing_id,id DESC);
REVOKE ALL ON market_private.listing_events FROM PUBLIC;
GRANT SELECT,INSERT ON market_private.listing_events TO qem_web_v1;
-- État initial observé à la migration, sans inventer d'événements antérieurs.
INSERT INTO market_private.listing_events(listing_id,version,status,quantity,unit)
 SELECT id,version,status,quantity,unit FROM market.listings;
CREATE FUNCTION market_private.track_listing() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='INSERT' OR (OLD.status,OLD.version) IS DISTINCT FROM (NEW.status,NEW.version) THEN
   INSERT INTO market_private.listing_events(listing_id,version,status,quantity,unit)
    VALUES(NEW.id,NEW.version,NEW.status,NEW.quantity,NEW.unit);
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER listing_history AFTER INSERT OR UPDATE ON market.listings
 FOR EACH ROW EXECUTE FUNCTION market_private.track_listing();
COMMIT;
