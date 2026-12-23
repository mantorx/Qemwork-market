BEGIN;
-- Option 3 exclusivement. Le workflow commercial expire_reservation sanctionne
-- un impayé : il ne convient pas quand aucun encaissement n’est proposé.
CREATE FUNCTION market.expire_unpaid_disabled_web() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record; a market.auctions%ROWTYPE; t timestamptz; n integer:=0;
BEGIN
 -- Même ordre de verrouillage que les workflows financiers. Les autres
 -- instances passent les lots occupés et les retrouveront au prochain cycle.
 FOR r IN
   SELECT x.* FROM market.listings l
   JOIN market.web_lots w ON w.listing_id=l.id
   JOIN market.reservations x ON x.listing_id=l.id
   JOIN market.fee_quotes q ON q.reservation_id=x.id
   JOIN market.users u ON u.id=l.seller_id
   WHERE x.state='HELD' AND x.deadline_at<=now() AND l.status='RESERVED'
     AND x.listing_version=l.version AND u.status='ACTIVE'
     AND NOT EXISTS(SELECT FROM market.fee_payments p WHERE p.quote_id=q.id)
     AND NOT EXISTS(SELECT FROM market.contact_grants g WHERE g.reservation_id=x.id)
   ORDER BY x.deadline_at,x.id LIMIT 20 FOR UPDATE OF l,x SKIP LOCKED
 LOOP
   -- Nouvelle lecture sous verrou : ne jamais arbitrer un paiement même échoué.
   IF EXISTS(SELECT FROM market.fee_payments p JOIN market.fee_quotes q ON q.id=p.quote_id
             WHERE q.reservation_id=r.id)
      OR EXISTS(SELECT FROM market.contact_grants WHERE reservation_id=r.id) THEN CONTINUE; END IF;
   t:=clock_timestamp();
   IF r.mode='AUCTION' THEN
     SELECT * INTO a FROM market.auctions WHERE id=r.auction_id FOR UPDATE;
     IF NOT FOUND OR a.status<>'WINNER_RESERVED' THEN CONTINUE; END IF;
     UPDATE market.auctions SET status='EXPIRED' WHERE id=a.id;
     -- Nouvelle session : conserver le tarif et la durée, jamais les anciennes offres.
     INSERT INTO market.auctions(listing_id,seller_id,status,starting_price_xaf,increment_xaf,
       starts_at,ends_at,policy_id,previous_auction_id)
     VALUES(a.listing_id,a.seller_id,'OPEN',a.starting_price_xaf,a.increment_xaf,
       t,t+(a.ends_at-a.starts_at),a.policy_id,a.id);
   END IF;
   UPDATE market.reservations SET state='EXPIRED' WHERE id=r.id;
   UPDATE market.listings SET status='PUBLISHED' WHERE id=r.listing_id;
   UPDATE market.notifications SET state='CANCELLED' WHERE reservation_id=r.id
     AND event_type='AUCTION_FEE_REMINDER' AND state='PENDING';
   INSERT INTO market.notifications(user_id,reservation_id,channel,event_type,due_at,dedupe_key)
   VALUES(r.buyer_id,r.id,'IN_APP','EXPIRED_NO_PENALTY',t,'free-expiry:'||r.id),
         (r.seller_id,r.id,'IN_APP','LOT_REOPENED',t,'free-reopen:'||r.id);
   n:=n+1;
 END LOOP;
 RETURN n;
END; $$;
REVOKE ALL ON FUNCTION market.expire_unpaid_disabled_web() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION market.expire_unpaid_disabled_web() TO qem_web_v1;
COMMIT;
