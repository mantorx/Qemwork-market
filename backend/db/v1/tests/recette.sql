-- Exécuter sur une base de test après 001 et 002. Aucun effet persistant : ROLLBACK.
-- psql -v ON_ERROR_STOP=1 -f tests/recette.sql
-- Suivre les transitions métier dans une transaction isolée du trafic web.
BEGIN;
SET LOCAL search_path=market,pg_catalog;
DO $$
DECLARE
 seller uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); other_buyer uuid:=gen_random_uuid();
 city uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid(); pv uuid:=gen_random_uuid();
 lot uuid:=gen_random_uuid(); lot_a uuid:=gen_random_uuid(); lot_exp uuid:=gen_random_uuid(); lot_late uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); a_exp uuid:=gen_random_uuid(); late_a uuid:=gen_random_uuid();
 r uuid; q uuid; p uuid; e uuid; g uuid; h uuid; bid uuid; key uuid; reversal uuid;
 campaign uuid:=gen_random_uuid(); support_id uuid:=gen_random_uuid(); token bytea:=decode(repeat('ab',32),'hex'); blocked boolean; result text;
 t timestamptz:=clock_timestamp();
BEGIN
 INSERT INTO users(id) VALUES(seller),(buyer),(other_buyer),(support_id);
 INSERT INTO user_roles VALUES(support_id,'SUPPORT');
 INSERT INTO market_private.user_contacts(user_id,phone_ciphertext,key_version,phone_verified_at) VALUES(seller,decode('ab','hex'),'FAKE-TEST',t);
 INSERT INTO cities(id,name) VALUES(city,'Ville fictive');
 INSERT INTO categories(id,slug,label_fr,label_en) VALUES(cat,'test-'||cat,'Test','Test');
 INSERT INTO policy_versions(id,kind,version,effective_at,content_hash) VALUES(pv,'AUCTION','TEST-'||pv,t-interval '2 days',token);
 INSERT INTO policy_acceptances(user_id,policy_id) VALUES(buyer,pv),(other_buyer,pv);
 INSERT INTO listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,direct_price_xaf,status)
 VALUES(lot,seller,cat,city,'Lot direct','NEW',1,'lot','DIRECT',100000,'PUBLISHED'),
       (lot_a,seller,cat,city,'Lot enchère','USED',1,'lot','AUCTION',NULL,'PUBLISHED'),
       (lot_exp,seller,cat,city,'Lot expiré','NEW',1,'lot','AUCTION',NULL,'PUBLISHED'),
       (lot_late,seller,cat,city,'Lot paiement tardif','NEW',1,'lot','AUCTION',NULL,'PUBLISHED');
 -- T03/04 : 5 %, un lot unique, idempotence.
 key:=gen_random_uuid();
 r:=reserve_direct(lot,buyer,1,key);
 IF reserve_direct(lot,buyer,1,key)<>r THEN RAISE EXCEPTION 'T03 idempotence'; END IF;
 SELECT id INTO STRICT q FROM fee_quotes WHERE reservation_id=r AND fee_xaf=5000;
 blocked:=false;
 BEGIN PERFORM reserve_direct(lot,other_buyer,1,gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T04 double réservation'; END IF;
 blocked:=false;
 BEGIN PERFORM create_fee_attempt(q,other_buyer,'FAKE',gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T20 mauvais payeur'; END IF;
 p:=create_fee_attempt(q,buyer,'FAKE',gen_random_uuid());
 UPDATE fee_payments SET provider_ref='direct-'||p WHERE id=p;
 INSERT INTO market_private.webhook_events(provider,provider_event_id,payment_id,payload_hash,verified_at)
 VALUES('FAKE','payment-'||p,p,token,clock_timestamp()) RETURNING id INTO e;
 t:=clock_timestamp();
 result:=confirm_fee_payment(e,5000,'XAF',t);
 IF result<>'CONTACT_GRANTED' OR confirm_fee_payment(e,5000,'XAF',t)<>'CONTACT_GRANTED' THEN RAISE EXCEPTION 'T03 paiement'; END IF;
 SELECT id INTO STRICT g FROM contact_grants WHERE reservation_id=r AND payment_id=p;
 SELECT id INTO STRICT h FROM handovers WHERE grant_id=g;
 IF (SELECT count(*) FROM notifications WHERE grant_id=g AND event_type='HANDOVER_REMINDER' AND channel='EMAIL')<>1 THEN RAISE EXCEPTION 'T12 rappel'; END IF;
 PERFORM issue_qr(h,seller,token,interval '1 hour');
 blocked:=false;
 BEGIN PERFORM confirm_qr(h,other_buyer,token); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T20 accès QR tiers'; END IF;
 IF confirm_qr(h,buyer,token)<>h THEN RAISE EXCEPTION 'T11 déclaration'; END IF;
 blocked:=false;
 BEGIN PERFORM confirm_qr(h,buyer,token); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T11 QR rejoué'; END IF;
 IF EXISTS(SELECT 1 FROM notifications WHERE grant_id=g AND event_type='HANDOVER_REMINDER' AND state='PENDING') THEN RAISE EXCEPTION 'T12 rappel non annulé'; END IF;

 RAISE NOTICE 'OK T03/T04/T11/T12/T20 — direct, 5 %%, idempotence, droits, QR et rappel';

 -- T06/07 : offres et seuil, auto-enchère et gel des conditions.
 INSERT INTO policy_acceptances(user_id,policy_id) VALUES(seller,pv);
 INSERT INTO auctions(id,listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id)
 VALUES(a,lot_a,seller,'OPEN',100000,1000,t-interval '1 hour',t+interval '1 hour',pv),
       (a_exp,lot_exp,seller,'OPEN',100000,1000,t-interval '3 days',t-interval '49 hours',pv),
       (late_a,lot_late,seller,'OPEN',100000,1000,t-interval '3 days',t-interval '49 hours',pv);
 key:=gen_random_uuid(); bid:=place_bid(a,buyer,100000,key);
 IF place_bid(a,buyer,100000,key)<>bid THEN RAISE EXCEPTION 'T06 idempotence offre'; END IF;
 blocked:=false;
 BEGIN PERFORM place_bid(a,other_buyer,100500,gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T07 incrément'; END IF;
 blocked:=false;
 BEGIN PERFORM place_bid(a,seller,110000,gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T07 auto-enchère'; END IF;
 blocked:=false;
 BEGIN UPDATE auctions SET increment_xaf=1 WHERE id=a; EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T07 conditions modifiables'; END IF;
 -- Fixtures historiques : insertion par propriétaire de base TEST, pas par l'API.
 INSERT INTO bids(auction_id,seller_id,bidder_id,amount_xaf,accepted_at,request_key)
 VALUES(a_exp,seller,buyer,100000,t-interval '50 hours',gen_random_uuid()),
       (a_exp,seller,other_buyer,110000,t-interval '50 hours',gen_random_uuid()),
       (late_a,seller,buyer,120000,t-interval '50 hours',gen_random_uuid());
 r:=close_auction(a_exp);
 IF (SELECT buyer_id FROM reservations WHERE id=r)<>other_buyer THEN RAISE EXCEPTION 'T06 gagnant incorrect'; END IF;
 IF (SELECT count(*) FROM notifications WHERE reservation_id=r AND event_type='AUCTION_FEE_REMINDER' AND channel='EMAIL')<>8 THEN RAISE EXCEPTION 'T08 rappels'; END IF;
 IF (SELECT array_agg(extract(epoch from (n.due_at-rs.created_at))/3600 ORDER BY n.due_at) FROM notifications n JOIN reservations rs ON rs.id=n.reservation_id WHERE n.reservation_id=r AND n.event_type='AUCTION_FEE_REMINDER' AND channel='EMAIL') IS DISTINCT FROM ARRAY[2,8,14,20,26,32,38,44]::numeric[] THEN RAISE EXCEPTION 'T08 échéances'; END IF;
 result:=expire_reservation(r,false);
 IF result<>'RECONCILE' OR EXISTS(SELECT 1 FROM sanctions WHERE reservation_id=r) THEN RAISE EXCEPTION 'T10 PSP incertain'; END IF;
 IF expire_reservation(r,true)<>'EXPIRED' THEN RAISE EXCEPTION 'T08 expiration'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auctions WHERE previous_auction_id=a_exp AND status='OPEN') THEN RAISE EXCEPTION 'T08 remise en vente'; END IF;
 IF NOT EXISTS(SELECT 1 FROM sanctions WHERE reservation_id=r AND ends_at-starts_at=interval '72 hours') THEN RAISE EXCEPTION 'T08 suspension 72 h'; END IF;
 blocked:=false;
 BEGIN PERFORM place_bid(a,other_buyer,130000,gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'T18 suspension non respectée'; END IF;

 RAISE NOTICE 'OK T06/T07/T08/T10/T18 — enchère, gagnant, seuil, rappels, expiration, sanction, relance';

 -- T10 : confirmer après expiration = pas d'accès ; cas de remboursement.
 r:=close_auction(late_a);
 SELECT id INTO STRICT q FROM fee_quotes WHERE reservation_id=r AND fee_xaf=6000;
 -- Fixture représentant une tentative passée, PSP a répondu impayé après échéance.
 INSERT INTO fee_payments(payer_id,quote_id,expected_xaf,provider,provider_ref,request_key,reconciled_at,reconciliation)
 VALUES(buyer,q,6000,'FAKE','late-'||q,gen_random_uuid(),clock_timestamp(),'UNPAID') RETURNING id INTO p;
 IF expire_reservation(r,true)<>'EXPIRED' THEN RAISE EXCEPTION 'T10 expiration'; END IF;
 INSERT INTO market_private.webhook_events(provider,provider_event_id,payment_id,payload_hash,verified_at)
 VALUES('FAKE','late-'||p,p,token,clock_timestamp()) RETURNING id INTO e;
 IF confirm_fee_payment(e,6000,'XAF',clock_timestamp())<>'LATE_OR_DUPLICATE_PAYMENT' THEN RAISE EXCEPTION 'T10 retour PSP tardif'; END IF;
 IF EXISTS(SELECT 1 FROM contact_grants WHERE reservation_id=r) OR NOT EXISTS(SELECT 1 FROM refund_cases WHERE payment_id=p) THEN RAISE EXCEPTION 'T10 droit tardif/remboursement'; END IF;
 RAISE NOTICE 'OK T10 — paiement tardif, remboursement, aucun droit';
 -- T14 : paiement dédié à la publicité, sans réservation/contact.
 INSERT INTO sponsorships(id,listing_id,advertiser_id,status,fee_xaf,starts_at,ends_at,approved_by,approved_at)
 VALUES(campaign,lot_a,seller,'APPROVED',2500,t-interval '1 hour',t+interval '2 hours',support_id,t);
 p:=create_ad_attempt(campaign,seller,'FAKE',gen_random_uuid());
 UPDATE fee_payments SET provider_ref='ad-'||p WHERE id=p;
 INSERT INTO market_private.webhook_events(provider,provider_event_id,payment_id,payload_hash,verified_at)
 VALUES('FAKE','ad-'||p,p,token,clock_timestamp()) RETURNING id INTO e;
 result:=confirm_fee_payment(e,2500,'XAF',clock_timestamp());
 IF result<>'SPONSORSHIP_GRANTED' OR NOT EXISTS(SELECT 1 FROM sponsored_access WHERE sponsorship_id=campaign) OR EXISTS(SELECT 1 FROM contact_grants WHERE payment_id=p) THEN RAISE EXCEPTION 'T14 publicité, résultat: %',result; END IF;
 RAISE NOTICE 'OK T14 — sponsorisation payée, accès distinct';
 RAISE NOTICE 'Scénarios SQL directs, enchères, expiration, QR et sponsorisation OK';
END; $$;
ROLLBACK;
