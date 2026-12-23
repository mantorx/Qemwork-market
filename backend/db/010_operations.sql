BEGIN;
ALTER TABLE market.notifications ADD COLUMN read_at timestamptz;
CREATE INDEX inbox_by_user ON market.notifications(user_id,due_at DESC) WHERE channel='IN_APP';
GRANT SELECT,INSERT,UPDATE(read_at) ON market.notifications TO qem_web_v1;
ALTER TABLE market.reports ADD COLUMN details bytea;
CREATE INDEX reports_queue ON market.reports(status,created_at);
GRANT SELECT,INSERT,UPDATE(status) ON market.reports TO qem_web_v1;
GRANT INSERT ON market.moderation_actions TO qem_web_v1;

-- Notifications sans contenu personnel ; l’événement suit la transaction métier.
CREATE FUNCTION market_private.notify_market() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog AS $$
DECLARE recipient uuid; kind text;
BEGIN
 IF TG_TABLE_NAME='messages' THEN
   SELECT CASE WHEN NEW.sender=t.buyer THEN l.seller_id ELSE t.buyer END INTO recipient
   FROM market_private.threads t JOIN market.listings l ON l.id=t.listing WHERE t.id=NEW.thread;
   kind:='MESSAGE';
 ELSIF TG_TABLE_NAME='bids' THEN
   recipient:=NEW.seller_id; kind:='BID';
 ELSIF TG_TABLE_NAME='reports' THEN
   recipient:=NEW.reporter_id; kind:='REPORT_'||NEW.status;
 ELSE
   recipient:=NEW.seller_id; kind:='LISTING_'||NEW.status;
 END IF;
 INSERT INTO market.notifications(user_id,channel,event_type,due_at,dedupe_key)
 VALUES(recipient,'IN_APP',kind,clock_timestamp(),gen_random_uuid()::text);
 RETURN NEW;
END; $$;
CREATE TRIGGER notify_message AFTER INSERT ON market_private.messages FOR EACH ROW EXECUTE FUNCTION market_private.notify_market();
CREATE TRIGGER notify_bid AFTER INSERT ON market.bids FOR EACH ROW EXECUTE FUNCTION market_private.notify_market();
CREATE TRIGGER notify_report AFTER UPDATE OF status ON market.reports FOR EACH ROW EXECUTE FUNCTION market_private.notify_market();
CREATE TRIGGER notify_review AFTER UPDATE OF status ON market.listings FOR EACH ROW
 WHEN (OLD.status='REVIEW' AND NEW.status IN ('PUBLISHED','REJECTED')) EXECUTE FUNCTION market_private.notify_market();

-- Pas de droits financiers supplémentaires pour le serveur web. Seuls les lots web
-- publiés arrivés à échéance sont éligibles. Verrou du lot avant celui de l’enchère.
CREATE FUNCTION market.close_due_web() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog AS $$
DECLARE item record; rid uuid; n integer:=0;
BEGIN
 FOR item IN SELECT a.id,l.seller_id FROM market.auctions a
 JOIN market.listings l ON l.id=a.listing_id JOIN market.web_lots w ON w.listing_id=l.id
 WHERE a.status IN ('OPEN','SCHEDULED') AND a.ends_at<=now() AND l.status='PUBLISHED'
 ORDER BY a.ends_at,a.id LIMIT 20 FOR UPDATE OF l SKIP LOCKED LOOP
   rid:=market.close_auction(item.id);
   IF rid IS NULL THEN
     INSERT INTO market.notifications(user_id,channel,event_type,due_at,dedupe_key)
     VALUES(item.seller_id,'IN_APP','NO_BID',now(),'no-bid:'||item.id) ON CONFLICT DO NOTHING;
   ELSE
     -- Option 3 : aucune relance de paiement ni livraison externe, même transitoirement.
     UPDATE market.notifications SET state='CANCELLED' WHERE reservation_id=rid
       AND state='PENDING' AND (channel<>'IN_APP' OR event_type='AUCTION_FEE_REMINDER');
   END IF;
   n:=n+1;
 END LOOP;
 RETURN n;
END; $$;
REVOKE ALL ON FUNCTION market.close_due_web() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION market.close_due_web() TO qem_web_v1;
COMMIT;
