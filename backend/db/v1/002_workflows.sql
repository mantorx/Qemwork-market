-- Fonctions transactionnelles V1. Exécutées uniquement par le backend autorisé.
BEGIN;
SET LOCAL search_path = market, pg_catalog;

-- Préparer une notification dans la transaction.
CREATE FUNCTION enqueue_notice(p_user uuid,p_res uuid,p_grant uuid,p_type text,p_at timestamptz,p_key text)
RETURNS void LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
BEGIN
 INSERT INTO notifications(user_id,reservation_id,grant_id,channel,event_type,due_at,dedupe_key)
 SELECT p_user,p_res,p_grant,c,p_type,p_at,p_key||':'||c
 FROM unnest(ARRAY['EMAIL','IN_APP','WHATSAPP']) AS channels(c)
 WHERE c<>'WHATSAPP' OR EXISTS (
  SELECT 1 FROM market_private.user_contacts u WHERE u.user_id=p_user AND u.phone_verified_at IS NOT NULL
  AND u.whatsapp_opt_in_at IS NOT NULL AND (u.whatsapp_opt_out_at IS NULL OR u.whatsapp_opt_in_at>u.whatsapp_opt_out_at))
 ON CONFLICT(dedupe_key) DO NOTHING;
END; $$;

-- Verrouiller avant de réserver pour départager les acheteurs.
CREATE FUNCTION reserve_direct(p_listing uuid,p_buyer uuid,p_version int,p_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE l listings%ROWTYPE; r reservations%ROWTYPE; t timestamptz; rid uuid;
BEGIN
 SELECT * INTO STRICT l FROM listings WHERE id=p_listing FOR UPDATE;
 SELECT * INTO r FROM reservations WHERE listing_id=p_listing AND buyer_id=p_buyer AND request_key=p_key;
 IF FOUND THEN RETURN r.id; END IF;
 IF l.mode<>'DIRECT' OR l.status<>'PUBLISHED' OR l.seller_id=p_buyer OR l.version<>p_version THEN RAISE EXCEPTION 'LOT_UNAVAILABLE_OR_CHANGED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM users WHERE id=p_buyer AND status='ACTIVE') OR NOT EXISTS(SELECT 1 FROM users WHERE id=l.seller_id AND status='ACTIVE') THEN RAISE EXCEPTION 'USER_UNAVAILABLE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM market_private.user_contacts WHERE user_id=l.seller_id AND phone_verified_at IS NOT NULL) THEN RAISE EXCEPTION 'SELLER_CONTACT_UNVERIFIED'; END IF;
 IF (l.direct_price_xaf*500+5000)/10000=0 THEN RAISE EXCEPTION 'FEE_ZERO_POLICY_NOT_VALIDATED'; END IF;
 t:=clock_timestamp();
 INSERT INTO reservations(listing_id,seller_id,buyer_id,mode,base_xaf,listing_version,created_at,deadline_at,request_key)
 VALUES(l.id,l.seller_id,p_buyer,'DIRECT',l.direct_price_xaf,l.version,t,t+interval '15 minutes',p_key) RETURNING id INTO rid;
 INSERT INTO fee_quotes(reservation_id,base_xaf) VALUES(rid,l.direct_price_xaf);
 INSERT INTO reservation_estimates(reservation_id,listing_id,buyer_id,seller_id,estimate_id)
 SELECT rid,l.id,p_buyer,l.seller_id,e.id FROM price_estimates e WHERE e.listing_id=l.id AND e.listing_version=l.version AND e.quantity=l.quantity AND e.unit=l.unit
 ORDER BY e.evaluated_at DESC,e.id LIMIT 1;
 UPDATE listings SET status='RESERVED' WHERE id=l.id;
 RETURN rid;
END; $$;

-- Comparer au seuil après acquisition du verrou.
CREATE FUNCTION place_bid(p_auction uuid,p_bidder uuid,p_amount xaf,p_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE a auctions%ROWTYPE; l listings%ROWTYPE; b bids%ROWTYPE; t timestamptz; min_amount bigint; bidid uuid;
BEGIN
 SELECT * INTO STRICT l FROM listings WHERE id=(SELECT listing_id FROM auctions WHERE id=p_auction) FOR UPDATE;
 SELECT * INTO STRICT a FROM auctions WHERE id=p_auction FOR UPDATE;
 SELECT * INTO b FROM bids WHERE auction_id=a.id AND bidder_id=p_bidder AND request_key=p_key;
 IF FOUND THEN
  IF b.amount_xaf<>p_amount THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
  RETURN b.id;
 END IF;
 -- Sérialise le contrôle de sanction avec l'expiration d'une autre enchère pour cet acheteur.
 PERFORM 1 FROM users WHERE id=p_bidder AND status='ACTIVE' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'BIDDER_UNAVAILABLE'; END IF;
 t:=clock_timestamp();
 IF a.status NOT IN ('SCHEDULED','OPEN') OR l.status<>'PUBLISHED' OR t<a.starts_at OR t>=a.ends_at OR a.seller_id=p_bidder THEN RAISE EXCEPTION 'BID_NOT_ALLOWED'; END IF;
 IF EXISTS(SELECT 1 FROM sanctions WHERE user_id=p_bidder AND kind IN ('AUCTION_BLOCK','ACCOUNT_BLOCK') AND revoked_at IS NULL AND starts_at<=t AND ends_at>t) THEN RAISE EXCEPTION 'BIDDER_SUSPENDED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM policy_acceptances WHERE user_id=p_bidder AND policy_id=a.policy_id AND accepted_at<=t) THEN RAISE EXCEPTION 'POLICY_NOT_ACCEPTED'; END IF;
 SELECT COALESCE(max(amount_xaf)+a.increment_xaf,a.starting_price_xaf) INTO min_amount FROM bids WHERE auction_id=a.id;
 IF p_amount IS NULL OR p_amount<min_amount OR (p_amount*500+5000)/10000=0 THEN RAISE EXCEPTION 'BID_TOO_LOW_OR_ZERO_FEE'; END IF;
 INSERT INTO bids(auction_id,seller_id,bidder_id,amount_xaf,accepted_at,request_key) VALUES(a.id,a.seller_id,p_bidder,p_amount,t,p_key) RETURNING id INTO bidid;
 UPDATE auctions SET status='OPEN' WHERE id=a.id;
 RETURN bidid;
END; $$;

-- Clôturer à partir des offres enregistrées.
CREATE FUNCTION close_auction(p_auction uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE a auctions%ROWTYPE; l listings%ROWTYPE; b bids%ROWTYPE; rid uuid; h int; u uuid;
BEGIN
 SELECT * INTO STRICT l FROM listings WHERE id=(SELECT listing_id FROM auctions WHERE id=p_auction) FOR UPDATE;
 SELECT * INTO STRICT a FROM auctions WHERE id=p_auction FOR UPDATE;
 IF a.status NOT IN ('SCHEDULED','OPEN') THEN
  SELECT id INTO rid FROM reservations WHERE auction_id=a.id;
  RETURN rid;
 END IF;
 IF clock_timestamp()<a.ends_at OR l.status<>'PUBLISHED' THEN RAISE EXCEPTION 'AUCTION_NOT_CLOSABLE'; END IF;
 SELECT * INTO b FROM bids WHERE auction_id=a.id ORDER BY amount_xaf DESC,accepted_at,id LIMIT 1;
 IF NOT FOUND THEN
  UPDATE auctions SET status='CLOSED_NO_BID',closed_at=clock_timestamp() WHERE id=a.id;
  UPDATE listings SET status='EXPIRED' WHERE id=l.id;
  RETURN NULL;
 END IF;
 INSERT INTO reservations(listing_id,seller_id,buyer_id,mode,auction_id,winning_bid_id,base_xaf,listing_version,created_at,deadline_at,request_key)
 VALUES(l.id,l.seller_id,b.bidder_id,'AUCTION',a.id,b.id,b.amount_xaf,l.version,a.ends_at,a.ends_at+interval '48 hours',gen_random_uuid()) RETURNING id INTO rid;
 INSERT INTO fee_quotes(reservation_id,base_xaf) VALUES(rid,b.amount_xaf);
 INSERT INTO reservation_estimates(reservation_id,listing_id,buyer_id,seller_id,estimate_id)
 SELECT rid,l.id,b.bidder_id,l.seller_id,e.id FROM price_estimates e WHERE e.listing_id=l.id AND e.listing_version=l.version AND e.quantity=l.quantity AND e.unit=l.unit
 ORDER BY e.evaluated_at DESC,e.id LIMIT 1;
 UPDATE auctions SET status='WINNER_RESERVED',closed_at=clock_timestamp() WHERE id=a.id;
 UPDATE listings SET status='RESERVED' WHERE id=l.id;
 PERFORM enqueue_notice(b.bidder_id,rid,NULL,'AUCTION_WINNER',clock_timestamp(),'winner:'||rid);
 PERFORM enqueue_notice(l.seller_id,rid,NULL,'AUCTION_CLOSED',clock_timestamp(),'seller-closed:'||rid);
 FOR u IN SELECT DISTINCT bidder_id FROM bids WHERE auction_id=a.id AND bidder_id<>b.bidder_id LOOP
  PERFORM enqueue_notice(u,rid,NULL,'AUCTION_NOT_WON',clock_timestamp(),'not-won:'||rid||':'||u);
 END LOOP;
 FOREACH h IN ARRAY ARRAY[2,8,14,20,26,32,38,44] LOOP
  PERFORM enqueue_notice(b.bidder_id,rid,NULL,'AUCTION_FEE_REMINDER',a.ends_at+h*interval '1 hour','fee-reminder:'||rid||':'||h);
 END LOOP;
 RETURN rid;
END; $$;

-- Cohérence du payeur avec le droit ou la campagne ; le montant attendu est garanti par FK.
-- Vérifier le payeur.
CREATE FUNCTION check_payment_payer() RETURNS trigger LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE owner_id uuid;
BEGIN
 IF NEW.quote_id IS NOT NULL THEN
  SELECT r.buyer_id INTO STRICT owner_id FROM fee_quotes q JOIN reservations r ON r.id=q.reservation_id WHERE q.id=NEW.quote_id;
 ELSE SELECT advertiser_id INTO STRICT owner_id FROM sponsorships WHERE id=NEW.sponsorship_id;
 END IF;
 IF NEW.payer_id<>owner_id THEN RAISE EXCEPTION 'WRONG_PAYER'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER payment_payer BEFORE INSERT OR UPDATE OF payer_id,quote_id,sponsorship_id ON fee_payments
 FOR EACH ROW EXECUTE FUNCTION check_payment_payer();

-- Le backend appelle cette fonction avant d'ouvrir un paiement PSP.
-- Une tentative ne prouve pas le règlement.
CREATE FUNCTION create_fee_attempt(p_quote uuid,p_payer uuid,p_provider text,p_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE q fee_quotes%ROWTYPE; r reservations%ROWTYPE; l listings%ROWTYPE; pid uuid;
BEGIN
 SELECT * INTO STRICT q FROM fee_quotes WHERE id=p_quote;
 SELECT * INTO STRICT l FROM listings WHERE id=(SELECT listing_id FROM reservations WHERE id=q.reservation_id) FOR UPDATE;
 SELECT * INTO STRICT r FROM reservations WHERE id=q.reservation_id FOR UPDATE;
 IF r.buyer_id<>p_payer THEN RAISE EXCEPTION 'WRONG_PAYER'; END IF;
 SELECT id INTO pid FROM fee_payments WHERE payer_id=p_payer AND request_key=p_key AND quote_id=q.id;
 IF FOUND THEN RETURN pid; END IF;
 IF r.state<>'HELD' OR clock_timestamp()>=r.deadline_at OR l.status<>'RESERVED' THEN RAISE EXCEPTION 'RESERVATION_UNAVAILABLE'; END IF;
 INSERT INTO fee_payments(payer_id,quote_id,expected_xaf,provider,request_key)
 VALUES(p_payer,q.id,q.fee_xaf,p_provider,p_key) RETURNING id INTO pid;
 RETURN pid;
END; $$;

-- Seulement après authentification du callback, contrôle de sa référence et interrogation serveur PSP si doute.
-- L'événement enregistré, dédupliqué et vérifié par l'adaptateur est verrouillé.
-- Éviter de traiter deux fois le même événement de paiement.
CREATE FUNCTION confirm_fee_payment(p_event uuid,p_actual xaf,p_currency char(3),p_paid_at timestamptz)
RETURNS text LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE e market_private.webhook_events%ROWTYPE; p fee_payments%ROWTYPE; q fee_quotes%ROWTYPE;
 r reservations%ROWTYPE; l listings%ROWTYPE; c sponsorships%ROWTYPE; gid uuid; t timestamptz; outcome text;
BEGIN
 SELECT * INTO STRICT e FROM market_private.webhook_events WHERE id=p_event FOR UPDATE;
 IF e.processed_at IS NOT NULL THEN RETURN e.result_code; END IF;
 SELECT * INTO STRICT p FROM fee_payments WHERE id=e.payment_id;
 IF e.provider<>p.provider OR p.provider_ref IS NULL OR p_paid_at IS NULL OR p_actual IS NULL OR p_currency IS NULL OR p_paid_at>clock_timestamp() THEN RAISE EXCEPTION 'INVALID_PSP_EVIDENCE'; END IF;
 IF p.quote_id IS NOT NULL THEN
  SELECT * INTO STRICT q FROM fee_quotes WHERE id=p.quote_id;
  SELECT * INTO STRICT l FROM listings WHERE id=(SELECT listing_id FROM reservations WHERE id=q.reservation_id) FOR UPDATE;
  SELECT * INTO STRICT r FROM reservations WHERE id=q.reservation_id FOR UPDATE;
 ELSE
  SELECT * INTO STRICT c FROM sponsorships WHERE id=p.sponsorship_id FOR UPDATE;
 END IF;
 SELECT * INTO STRICT p FROM fee_payments WHERE id=e.payment_id FOR UPDATE;
 t:=clock_timestamp();
 IF p.status IN ('CONFIRMED','REFUND_PENDING','REFUNDED') THEN
  IF p.actual_xaf IS DISTINCT FROM p_actual OR p.actual_currency IS DISTINCT FROM p_currency OR p.provider_paid_at IS DISTINCT FROM p_paid_at THEN RAISE EXCEPTION 'PSP_EVENT_CONFLICT'; END IF;
  outcome:='ALREADY_RECORDED';
 ELSE
  UPDATE fee_payments SET status='CONFIRMED',actual_xaf=p_actual,actual_currency=p_currency,provider_paid_at=p_paid_at,confirmed_at=t,reconciled_at=t,reconciliation='PAID' WHERE id=p.id;
  IF p_actual<>p.expected_xaf OR p_currency<>'XAF' THEN outcome:='AMOUNT_OR_CURRENCY_MISMATCH';
  ELSIF p.quote_id IS NOT NULL THEN
   IF r.state NOT IN ('HELD','RECONCILING') OR l.status<>'RESERVED' OR p_paid_at>=r.deadline_at OR p_paid_at<r.created_at OR EXISTS(SELECT 1 FROM contact_grants WHERE reservation_id=r.id) THEN
    outcome:='LATE_OR_DUPLICATE_PAYMENT';
   ELSE
    INSERT INTO contact_grants(reservation_id,listing_id,buyer_id,seller_id,quote_id,payment_id,granted_at,fee_xaf)
    VALUES(r.id,r.listing_id,r.buyer_id,r.seller_id,q.id,p.id,t,q.fee_xaf) RETURNING id INTO gid;
    INSERT INTO handovers(grant_id,buyer_id,seller_id) VALUES(gid,r.buyer_id,r.seller_id);
    UPDATE reservations SET state='CONTACT_UNLOCKED' WHERE id=r.id;
    UPDATE listings SET status='CONTACT_UNLOCKED' WHERE id=l.id;
    IF r.auction_id IS NOT NULL THEN UPDATE auctions SET status='FEE_PAID' WHERE id=r.auction_id; END IF;
    UPDATE notifications SET state='CANCELLED' WHERE reservation_id=r.id AND event_type='AUCTION_FEE_REMINDER' AND state='PENDING';
    PERFORM enqueue_notice(r.buyer_id,r.id,gid,'CONTACT_GRANTED',t,'contact:'||gid);
    PERFORM enqueue_notice(r.buyer_id,r.id,gid,'HANDOVER_REMINDER',t+interval '24 hours','handover-reminder:'||gid);
    INSERT INTO outbox(event_type,aggregate_id,dedupe_key) VALUES('FEE_RECEIPT',p.id,'receipt:'||p.id) ON CONFLICT DO NOTHING;
    outcome:='CONTACT_GRANTED';
   END IF;
  ELSE
   IF c.status NOT IN ('APPROVED','ACTIVE') OR t>=c.ends_at OR EXISTS(SELECT 1 FROM sponsored_access WHERE sponsorship_id=c.id) THEN outcome:='INVALID_OR_DUPLICATE_CAMPAIGN';
   ELSE
    INSERT INTO sponsored_access(sponsorship_id,payment_id,granted_at) VALUES(c.id,p.id,t);
    IF t>=c.starts_at THEN UPDATE sponsorships SET status='ACTIVE' WHERE id=c.id; END IF;
    INSERT INTO outbox(event_type,aggregate_id,dedupe_key) VALUES('FEE_RECEIPT',p.id,'receipt:'||p.id) ON CONFLICT DO NOTHING;
    outcome:='SPONSORSHIP_GRANTED';
   END IF;
  END IF;
  IF outcome NOT IN ('CONTACT_GRANTED','SPONSORSHIP_GRANTED') THEN
   -- Mauvaise devise : ne pas assimiler le montant étranger à du XAF. Revue manuelle.
   INSERT INTO refund_cases(payment_id,reason_code,requested_xaf)
   VALUES(p.id,outcome,CASE WHEN p_currency='XAF' THEN p_actual ELSE 0 END) ON CONFLICT(payment_id) DO NOTHING;
   IF r.id IS NOT NULL AND r.state='EXPIRED' AND p_actual=p.expected_xaf AND p_currency='XAF' AND p_paid_at>=r.created_at AND p_paid_at<r.deadline_at THEN
    -- Preuve tardive d'un paiement à l'heure : révoquer une sanction injustifiée, sans restaurer le droit expiré.
    UPDATE sanctions SET revoked_at=t WHERE reservation_id=r.id AND revoked_at IS NULL;
   END IF;
   IF r.id IS NOT NULL AND r.state IN ('HELD','RECONCILING') AND l.status='RESERVED' AND outcome='AMOUNT_OR_CURRENCY_MISMATCH' THEN
    UPDATE reservations SET state='RECONCILING' WHERE id=r.id;
   END IF;
  END IF;
 END IF;
 UPDATE market_private.webhook_events SET processed_at=t,result_code=outcome WHERE id=e.id;
 RETURN outcome;
END; $$;

-- Worker : vérifier TOUS les paiements auprès du PSP, puis enregistrer le résultat horodaté.
-- Ne jamais conclure à l'impayé si un paiement est incertain ou si l'intégration est indisponible.
-- Vérifier le délai avant de libérer le lot.
CREATE FUNCTION expire_reservation(p_res uuid,p_psp_available boolean)
RETURNS text LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE r reservations%ROWTYPE; l listings%ROWTYPE; a auctions%ROWTYPE; t timestamptz;
BEGIN
 SELECT * INTO STRICT l FROM listings WHERE id=(SELECT listing_id FROM reservations WHERE id=p_res) FOR UPDATE;
 SELECT * INTO STRICT r FROM reservations WHERE id=p_res FOR UPDATE;
 IF r.state NOT IN ('HELD','RECONCILING') THEN RETURN 'NOOP'; END IF;
 t:=clock_timestamp();
 IF t<r.deadline_at THEN RETURN 'NOT_DUE'; END IF;
 IF l.status<>'RESERVED' OR p_psp_available IS DISTINCT FROM true OR EXISTS(
  SELECT 1 FROM fee_payments p JOIN fee_quotes q ON q.id=p.quote_id WHERE q.reservation_id=r.id AND
   (p.status IN ('CONFIRMED','REFUND_PENDING') OR
    (p.status IN ('PENDING','FAILED') AND (p.reconciliation IS DISTINCT FROM 'UNPAID' OR p.reconciled_at IS NULL OR p.reconciled_at<r.deadline_at)))
 ) THEN UPDATE reservations SET state='RECONCILING' WHERE id=r.id; RETURN 'RECONCILE'; END IF;
 PERFORM 1 FROM users WHERE id=r.buyer_id FOR UPDATE;
 UPDATE reservations SET state='EXPIRED' WHERE id=r.id;
 UPDATE notifications SET state='CANCELLED' WHERE reservation_id=r.id AND event_type='AUCTION_FEE_REMINDER' AND state='PENDING';
 IF r.mode='AUCTION' THEN
  SELECT * INTO STRICT a FROM auctions WHERE id=r.auction_id FOR UPDATE;
  UPDATE auctions SET status='EXPIRED' WHERE id=r.auction_id;
  -- Nouvelle session distincte : mêmes conditions, nouvelle période de même durée (proposition V1).
  INSERT INTO auctions(listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id,previous_auction_id)
  VALUES(a.listing_id,a.seller_id,'OPEN',a.starting_price_xaf,a.increment_xaf,t,t+(a.ends_at-a.starts_at),a.policy_id,a.id);
  INSERT INTO sanctions(user_id,reservation_id,kind,reason_code,starts_at,ends_at)
  VALUES(r.buyer_id,r.id,'AUCTION_BLOCK','UNPAID_WINNER',r.deadline_at,r.deadline_at+interval '72 hours') ON CONFLICT(reservation_id) DO NOTHING;
  PERFORM enqueue_notice(r.seller_id,r.id,NULL,'RELIST_AUCTION',t,'relist:'||r.id);
 END IF;
 UPDATE listings SET status='PUBLISHED' WHERE id=l.id;
 PERFORM enqueue_notice(r.buyer_id,r.id,NULL,'RESERVATION_EXPIRED',t,'expired:'||r.id);
 RETURN 'EXPIRED';
END; $$;

-- QR : le backend génère un secret cryptographiquement aléatoire et fournit uniquement SHA-256.
-- L'expiration choisie est configurable ; limite technique proposée de 24 h par jeton.
-- Émettre le justificatif de remise.
CREATE FUNCTION issue_qr(p_handover uuid,p_seller uuid,p_hash bytea,p_ttl interval)
RETURNS uuid LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE h handovers%ROWTYPE; g contact_grants%ROWTYPE; tid uuid; t timestamptz;
BEGIN
 SELECT * INTO STRICT g FROM contact_grants WHERE id=(SELECT grant_id FROM handovers WHERE id=p_handover) FOR UPDATE;
 SELECT * INTO STRICT h FROM handovers WHERE id=p_handover FOR UPDATE;
 IF h.seller_id<>p_seller OR g.revoked_at IS NOT NULL OR h.status<>'AWAITING' OR p_ttl IS NULL OR p_ttl<=interval '0 seconds' OR p_ttl>interval '24 hours' THEN RAISE EXCEPTION 'QR_NOT_ALLOWED'; END IF;
 t:=clock_timestamp();
 UPDATE market_private.handover_tokens SET revoked_at=t WHERE handover_id=h.id AND revoked_at IS NULL AND consumed_at IS NULL;
 INSERT INTO market_private.handover_tokens(handover_id,token_hash,issued_at,expires_at) VALUES(h.id,p_hash,t,t+p_ttl) RETURNING id INTO tid;
 RETURN tid;
END; $$;
-- Valider le justificatif avant de confirmer la remise.
CREATE FUNCTION confirm_qr(p_handover uuid,p_buyer uuid,p_hash bytea)
RETURNS uuid LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE h handovers%ROWTYPE; g contact_grants%ROWTYPE; l listings%ROWTYPE; t timestamptz;
BEGIN
 SELECT * INTO STRICT l FROM listings WHERE id=(SELECT g2.listing_id FROM contact_grants g2 JOIN handovers h2 ON h2.grant_id=g2.id WHERE h2.id=p_handover) FOR UPDATE;
 PERFORM 1 FROM reservations WHERE id=(SELECT g2.reservation_id FROM contact_grants g2 JOIN handovers h2 ON h2.grant_id=g2.id WHERE h2.id=p_handover) FOR UPDATE;
 SELECT * INTO STRICT g FROM contact_grants WHERE id=(SELECT grant_id FROM handovers WHERE id=p_handover) FOR UPDATE;
 SELECT * INTO STRICT h FROM handovers WHERE id=p_handover FOR UPDATE;
 IF h.buyer_id<>p_buyer OR g.revoked_at IS NOT NULL OR h.status<>'AWAITING' OR l.status<>'CONTACT_UNLOCKED' THEN RAISE EXCEPTION 'QR_NOT_ALLOWED'; END IF;
 t:=clock_timestamp();
 UPDATE market_private.handover_tokens SET consumed_at=t WHERE handover_id=h.id AND token_hash=p_hash AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>t;
 IF NOT FOUND THEN RAISE EXCEPTION 'QR_INVALID_OR_EXPIRED'; END IF;
 UPDATE handovers SET status='DECLARED',confirmed_at=t WHERE id=h.id;
 UPDATE reservations SET state='HANDOVER_DECLARED' WHERE id=g.reservation_id;
 UPDATE listings SET status='HANDOVER_DECLARED' WHERE id=l.id;
 UPDATE notifications SET state='CANCELLED' WHERE grant_id=g.id AND event_type='HANDOVER_REMINDER' AND state='PENDING';
 PERFORM enqueue_notice(h.buyer_id,g.reservation_id,g.id,'HANDOVER_DECLARED',t,'handover-buyer:'||h.id);
 PERFORM enqueue_notice(h.seller_id,g.reservation_id,g.id,'HANDOVER_DECLARED',t,'handover-seller:'||h.id);
 RETURN h.id;
END; $$;

-- Empêcher la modification des conditions après la première offre (même via une autre voie API).
-- Figer les conditions de mise en concurrence.
CREATE FUNCTION protect_auction_terms() RETURNS trigger LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
BEGIN
 IF (NEW.listing_id,NEW.seller_id,NEW.starting_price_xaf,NEW.increment_xaf,NEW.starts_at,NEW.ends_at,NEW.policy_id)
    IS DISTINCT FROM (OLD.listing_id,OLD.seller_id,OLD.starting_price_xaf,OLD.increment_xaf,OLD.starts_at,OLD.ends_at,OLD.policy_id)
    AND EXISTS(SELECT 1 FROM bids WHERE auction_id=OLD.id) THEN RAISE EXCEPTION 'AUCTION_TERMS_FROZEN'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER auction_terms_frozen BEFORE UPDATE ON auctions FOR EACH ROW EXECUTE FUNCTION protect_auction_terms();

-- Préserver les termes de la vente engagée.
CREATE FUNCTION protect_listing_terms() RETURNS trigger LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
BEGIN
 IF (NEW.seller_id,NEW.category_id,NEW.city_id,NEW.title,NEW.description,NEW.condition,NEW.defects,NEW.brand,NEW.product_reference,NEW.attributes,NEW.quantity,NEW.unit,NEW.mode,NEW.direct_price_xaf)
    IS DISTINCT FROM (OLD.seller_id,OLD.category_id,OLD.city_id,OLD.title,OLD.description,OLD.condition,OLD.defects,OLD.brand,OLD.product_reference,OLD.attributes,OLD.quantity,OLD.unit,OLD.mode,OLD.direct_price_xaf) THEN
  IF OLD.status IN ('RESERVED','CONTACT_UNLOCKED','HANDOVER_DECLARED')
   OR EXISTS(SELECT 1 FROM auctions a JOIN bids b ON b.auction_id=a.id WHERE a.listing_id=OLD.id AND a.status IN ('OPEN','WINNER_RESERVED','FEE_PAID'))
   THEN RAISE EXCEPTION 'LISTING_TERMS_FROZEN'; END IF;
  NEW.version:=OLD.version+1; NEW.updated_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER listing_terms_frozen BEFORE UPDATE ON listings FOR EACH ROW EXECUTE FUNCTION protect_listing_terms();

-- Refuser les modifications des traces protégées.
CREATE FUNCTION protect_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_HISTORY'; END; $$;
CREATE TRIGGER bid_immutable BEFORE UPDATE OR DELETE ON bids FOR EACH ROW EXECUTE FUNCTION protect_immutable();
CREATE TRIGGER quote_immutable BEFORE UPDATE OR DELETE ON fee_quotes FOR EACH ROW EXECUTE FUNCTION protect_immutable();
CREATE TRIGGER observation_snapshot_immutable BEFORE UPDATE OR DELETE ON price_estimates FOR EACH ROW EXECUTE FUNCTION protect_immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON market_private.audit_log FOR EACH ROW EXECUTE FUNCTION protect_immutable();

-- Distinguer frais publicitaires et frais de réservation.
CREATE FUNCTION create_ad_attempt(p_campaign uuid,p_payer uuid,p_provider text,p_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE c sponsorships%ROWTYPE; pid uuid;
BEGIN
 SELECT * INTO STRICT c FROM sponsorships WHERE id=p_campaign FOR UPDATE;
 IF c.advertiser_id<>p_payer THEN RAISE EXCEPTION 'WRONG_PAYER'; END IF;
 SELECT id INTO pid FROM fee_payments WHERE payer_id=p_payer AND request_key=p_key AND sponsorship_id=c.id;
 IF FOUND THEN RETURN pid; END IF;
 IF c.status<>'APPROVED' OR clock_timestamp()>=c.ends_at OR EXISTS(SELECT 1 FROM sponsored_access WHERE sponsorship_id=c.id) THEN RAISE EXCEPTION 'CAMPAIGN_UNAVAILABLE'; END IF;
 INSERT INTO fee_payments(payer_id,sponsorship_id,expected_xaf,provider,request_key)
 VALUES(p_payer,c.id,c.fee_xaf,p_provider,p_key) RETURNING id INTO pid;
 RETURN pid;
END; $$;

-- Réouverture après échec externe, seulement après décision support tracée.
-- Cette opération n'est ni un remboursement automatique ni un jugement sur la vente.
-- Encadrer la réouverture après un échec externe.
CREATE FUNCTION reopen_after_external_failure(p_res uuid,p_support uuid)
RETURNS void LANGUAGE plpgsql SET search_path=market,pg_catalog AS $$
DECLARE r reservations%ROWTYPE; l listings%ROWTYPE; g contact_grants%ROWTYPE; t timestamptz;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id=p_support AND ur.role IN ('SUPPORT','ADMIN') AND u.status='ACTIVE') THEN RAISE EXCEPTION 'SUPPORT_REQUIRED'; END IF;
 SELECT * INTO STRICT l FROM listings WHERE id=(SELECT listing_id FROM reservations WHERE id=p_res) FOR UPDATE;
 SELECT * INTO STRICT r FROM reservations WHERE id=p_res FOR UPDATE;
 IF r.state<>'CONTACT_UNLOCKED' THEN RAISE EXCEPTION 'RESERVATION_NOT_UNLOCKED'; END IF;
 SELECT * INTO STRICT g FROM contact_grants WHERE reservation_id=r.id FOR UPDATE;
 t:=clock_timestamp();
 UPDATE contact_grants SET revoked_at=t WHERE id=g.id AND revoked_at IS NULL;
 UPDATE handovers SET status='NOT_CONFIRMED' WHERE grant_id=g.id AND status='AWAITING';
 UPDATE market_private.handover_tokens SET revoked_at=t WHERE handover_id IN (SELECT id FROM handovers WHERE grant_id=g.id) AND revoked_at IS NULL AND consumed_at IS NULL;
 UPDATE notifications SET state='CANCELLED' WHERE grant_id=g.id AND event_type='HANDOVER_REMINDER' AND state='PENDING';
 UPDATE reservations SET state='EXTERNAL_FAILED' WHERE id=r.id;
 IF r.auction_id IS NOT NULL THEN UPDATE auctions SET status='EXPIRED' WHERE id=r.auction_id; END IF;
 UPDATE listings SET status='PUBLISHED' WHERE id=l.id;
 INSERT INTO market_private.audit_log(actor_id,action,object_type,object_id,result_code)
 VALUES(p_support,'EXTERNAL_FAILURE_REOPEN','reservation',r.id,'REOPENED');
END; $$;

-- Les politiques de remboursement, d'annulation externe et de retrait imposent
-- une transaction backend avec revue support et révocation du droit/QR si applicable.
-- Aucun rôle public n'obtient l'accès automatique à ces fonctions.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA market FROM PUBLIC;

-- Vues indicatives, jamais une preuve de vente ni un prix marchand encaissé.
CREATE VIEW potential_savings AS
 SELECT r.id AS reservation_id,e.reference_xaf,q.base_xaf,q.fee_xaf,
 (e.reference_xaf-q.base_xaf-q.fee_xaf)::bigint AS estimated_net_xaf,e.confidence,e.evaluated_at
 FROM reservations r JOIN fee_quotes q ON q.reservation_id=r.id
 JOIN reservation_estimates re ON re.reservation_id=r.id JOIN price_estimates e ON e.id=re.estimate_id
 WHERE e.reference_xaf IS NOT NULL AND e.estimate_type<>'UNAVAILABLE';

CREATE VIEW declared_savings AS
 SELECT h.id AS handover_id,e.reference_xaf,d.external_price_xaf,d.external_costs_xaf,
 g.fee_xaf, (e.reference_xaf-d.external_price_xaf-d.external_costs_xaf-g.fee_xaf)::bigint AS declared_net_xaf
 FROM handovers h JOIN contact_grants g ON g.id=h.grant_id
 JOIN fee_payments p ON p.id=g.payment_id
 JOIN declared_costs d ON d.handover_id=h.id JOIN reservation_estimates re ON re.reservation_id=g.reservation_id
 JOIN price_estimates e ON e.id=re.estimate_id
 WHERE h.status='DECLARED' AND d.costs_complete AND e.reference_xaf IS NOT NULL AND e.estimate_type<>'UNAVAILABLE' AND p.status='CONFIRMED';
REVOKE ALL ON ALL TABLES IN SCHEMA market, market_private FROM PUBLIC;
COMMIT;
