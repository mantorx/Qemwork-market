-- Recette complémentaire V1 : transactions fictives, aucune donnée persistante.
-- Vérifier les refus attendus : une opération interdite acceptée constitue une régression.
BEGIN;
SET LOCAL search_path=market,pg_catalog;
DO $$
DECLARE
 seller uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); support_id uuid:=gen_random_uuid();
 city uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid(); pv uuid:=gen_random_uuid();
 lot uuid; aid uuid; r uuid; q uuid; p uuid; e uuid; e2 uuid; g uuid; h uuid; token1 bytea:=decode(repeat('11',32),'hex'); token2 bytea:=decode(repeat('22',32),'hex');
 now_ts timestamptz; paid_ts timestamptz; result text; scenario int; denied boolean;
BEGIN
 INSERT INTO users(id) VALUES(seller),(buyer),(support_id);
 INSERT INTO user_roles VALUES(support_id,'SUPPORT');
 INSERT INTO market_private.user_contacts(user_id,phone_ciphertext,key_version,phone_verified_at) VALUES(seller,decode('ab','hex'),'FAKE-TEST',clock_timestamp());
 INSERT INTO cities(id,name) VALUES(city,'Test limites');
 INSERT INTO categories(id,slug,label_fr,label_en) VALUES(cat,'test-limites-'||cat,'Test','Test');
 -- C1/C2: montant et devise erronés, aucun contact, réconciliation obligatoire.
 FOR scenario IN 1..2 LOOP
  lot:=gen_random_uuid();
  INSERT INTO listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,direct_price_xaf,status)
  VALUES(lot,seller,cat,city,'Test paiement invalide','NEW',1,'lot','DIRECT',100000,'PUBLISHED');
  r:=reserve_direct(lot,buyer,1,gen_random_uuid());
  SELECT id INTO STRICT q FROM fee_quotes WHERE reservation_id=r;
  p:=create_fee_attempt(q,buyer,'FAKE',gen_random_uuid());
  UPDATE fee_payments SET provider_ref='invalid-'||p WHERE id=p;
  INSERT INTO market_private.webhook_events(provider,provider_event_id,payment_id,payload_hash,verified_at)
  VALUES('FAKE','invalid-'||p,p,token1,clock_timestamp()) RETURNING id INTO e;
  IF scenario=1 THEN result:=confirm_fee_payment(e,4999,'XAF',clock_timestamp());
  ELSE result:=confirm_fee_payment(e,5000,'EUR',clock_timestamp()); END IF;
  IF result<>'AMOUNT_OR_CURRENCY_MISMATCH' THEN RAISE EXCEPTION 'C1/C2 résultat: %',result; END IF;
  IF EXISTS(SELECT 1 FROM contact_grants WHERE reservation_id=r) OR NOT EXISTS(SELECT 1 FROM refund_cases WHERE payment_id=p)
     OR (SELECT state FROM reservations WHERE id=r)<>'RECONCILING' THEN RAISE EXCEPTION 'C1/C2 droit ou remboursement invalide'; END IF;
 END LOOP;
 RAISE NOTICE 'OK C1/C2 — montant ou devise non conforme : aucun droit, dossier de remboursement';
 -- C3: devis calculé sur le bon lot, et instantané de prix figé.
 lot:=gen_random_uuid();
 INSERT INTO listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,direct_price_xaf,status)
 VALUES(lot,seller,cat,city,'Test QR et économie','NEW',1,'lot','DIRECT',100000,'PUBLISHED');
 INSERT INTO price_estimates(listing_id,listing_version,quantity,unit,estimate_type,reference_xaf,confidence,method,model_version,sample_size,evaluated_at)
 VALUES(lot,1,1,'lot','ESTIMATED',140000,0.9,'TEST','TEST',2,clock_timestamp()-interval '1 minute'),
       (lot,1,2,'lot','ESTIMATED',280000,0.9,'TEST','TEST',2,clock_timestamp());
 r:=reserve_direct(lot,buyer,1,gen_random_uuid());
 IF (SELECT estimated_net_xaf FROM potential_savings WHERE reservation_id=r) IS DISTINCT FROM 35000::bigint THEN RAISE EXCEPTION 'C3 économie ou unité'; END IF;
 INSERT INTO price_estimates(listing_id,listing_version,quantity,unit,estimate_type,reference_xaf,confidence,method,model_version,sample_size)
 VALUES(lot,1,1,'lot','ESTIMATED',200000,0.9,'TEST','TEST',2);
 IF (SELECT estimated_net_xaf FROM potential_savings WHERE reservation_id=r) IS DISTINCT FROM 35000::bigint THEN RAISE EXCEPTION 'C3 référence non figée'; END IF;
 SELECT id INTO STRICT q FROM fee_quotes WHERE reservation_id=r;
 denied:=false;
 BEGIN UPDATE listings SET direct_price_xaf=1 WHERE id=lot; EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'C3 prix non figé'; END IF;
 p:=create_fee_attempt(q,buyer,'FAKE',gen_random_uuid());
 UPDATE fee_payments SET provider_ref='valid-'||p WHERE id=p;
 INSERT INTO market_private.webhook_events(provider,provider_event_id,payment_id,payload_hash,verified_at)
 VALUES('FAKE','valid-'||p,p,token1,clock_timestamp()) RETURNING id INTO e;
 paid_ts:=clock_timestamp(); result:=confirm_fee_payment(e,5000,'XAF',paid_ts);
 IF result<>'CONTACT_GRANTED' THEN RAISE EXCEPTION 'C3 paiement'; END IF;
 -- C4: nouvel événement PSP pour le même paiement, aucun doublon.
 INSERT INTO market_private.webhook_events(provider,provider_event_id,payment_id,payload_hash,verified_at)
 VALUES('FAKE','replay-'||p,p,token2,clock_timestamp()) RETURNING id INTO e2;
 result:=confirm_fee_payment(e2,5000,'XAF',paid_ts);
 IF result<>'ALREADY_RECORDED' OR (SELECT count(*) FROM contact_grants WHERE reservation_id=r)<>1 THEN RAISE EXCEPTION 'C4 double droit'; END IF;
 SELECT id INTO STRICT g FROM contact_grants WHERE reservation_id=r;
 SELECT id INTO STRICT h FROM handovers WHERE grant_id=g;
 -- C5: la régénération révoque le QR précédent ; un QR expiré est refusé.
 PERFORM issue_qr(h,seller,token1,interval '1 hour');
 PERFORM issue_qr(h,seller,token2,interval '1 hour');
 denied:=false;
 BEGIN PERFORM confirm_qr(h,buyer,token1); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'C5 ancien QR valide'; END IF;
 UPDATE market_private.handover_tokens SET issued_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour' WHERE handover_id=h AND token_hash=token2;
 denied:=false;
 BEGIN PERFORM confirm_qr(h,buyer,token2); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'C5 QR expiré valide'; END IF;
 -- C6: seuls les comptes support autorisés peuvent rouvrir ; révocation et audit.
 denied:=false;
 BEGIN PERFORM reopen_after_external_failure(r,buyer); EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'C6 réouverture non autorisée'; END IF;
 PERFORM reopen_after_external_failure(r,support_id);
 IF (SELECT status FROM listings WHERE id=lot)<>'PUBLISHED' OR (SELECT revoked_at FROM contact_grants WHERE id=g) IS NULL
  OR (SELECT status FROM handovers WHERE id=h)<>'NOT_CONFIRMED' OR NOT EXISTS(SELECT 1 FROM market_private.audit_log WHERE object_id=r AND actor_id=support_id)
  OR EXISTS(SELECT 1 FROM notifications WHERE grant_id=g AND event_type='HANDOVER_REMINDER' AND state='PENDING')
  THEN RAISE EXCEPTION 'C6 réouverture ou audit'; END IF;
 RAISE NOTICE 'OK C3/C4/C5/C6 — référence figée, replay PSP, QR révoqué/expiré, réouverture support';
 -- C7: expiration directe : aucune sanction et nouveau droit de réservation possible.
 lot:=gen_random_uuid();
 INSERT INTO listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,direct_price_xaf,status)
 VALUES(lot,seller,cat,city,'Test expiration directe','NEW',1,'lot','DIRECT',100000,'PUBLISHED');
 r:=reserve_direct(lot,buyer,1,gen_random_uuid());
 -- Fixture historique : horodatage simulé sans attendre 15 min.
 UPDATE reservations SET created_at=clock_timestamp()-interval '20 minutes',deadline_at=clock_timestamp()-interval '5 minutes' WHERE id=r;
 result:=expire_reservation(r,true);
 IF result<>'EXPIRED' OR EXISTS(SELECT 1 FROM sanctions WHERE reservation_id=r) THEN RAISE EXCEPTION 'C7 expiration directe'; END IF;
 PERFORM reserve_direct(lot,buyer,1,gen_random_uuid());
 -- C8: enchère sans aucune offre à clôture.
 lot:=gen_random_uuid(); aid:=gen_random_uuid(); pv:=gen_random_uuid(); now_ts:=clock_timestamp();
 INSERT INTO policy_versions(id,kind,version,effective_at,content_hash) VALUES(pv,'AUCTION','LIMITES-'||pv,now_ts-interval '2 days',token1);
 INSERT INTO listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,status)
 VALUES(lot,seller,cat,city,'Test sans offre','NEW',1,'lot','AUCTION','PUBLISHED');
 INSERT INTO auctions(id,listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id)
 VALUES(aid,lot,seller,'OPEN',100000,1000,now_ts-interval '2 hours',now_ts-interval '1 hour',pv);
 r:=close_auction(aid);
 IF r IS NOT NULL OR (SELECT status FROM auctions WHERE id=aid)<>'CLOSED_NO_BID' OR (SELECT status FROM listings WHERE id=lot)<>'EXPIRED' THEN RAISE EXCEPTION 'C8 sans offre'; END IF;
 RAISE NOTICE 'OK C7/C8 — expiration directe sans sanction et clôture sans offre';
 -- C9: contrôle de cohérence si un vrai règlement à temps est découvert après sanction.
 lot:=gen_random_uuid(); aid:=gen_random_uuid(); now_ts:=clock_timestamp();
 INSERT INTO listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,status)
 VALUES(lot,seller,cat,city,'Test preuve PSP tardive','NEW',1,'lot','AUCTION','PUBLISHED');
 INSERT INTO auctions(id,listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id)
 VALUES(aid,lot,seller,'OPEN',100000,1000,now_ts-interval '3 days',now_ts-interval '49 hours',pv);
 INSERT INTO bids(auction_id,seller_id,bidder_id,amount_xaf,accepted_at,request_key)
 VALUES(aid,seller,buyer,100000,now_ts-interval '50 hours',gen_random_uuid());
 r:=close_auction(aid);
 SELECT id INTO STRICT q FROM fee_quotes WHERE reservation_id=r;
 INSERT INTO fee_payments(payer_id,quote_id,expected_xaf,provider,provider_ref,request_key,reconciled_at,reconciliation)
 VALUES(buyer,q,5000,'FAKE','late-proof-'||q,gen_random_uuid(),clock_timestamp(),'UNPAID') RETURNING id INTO p;
 result:=expire_reservation(r,true);
 IF result<>'EXPIRED' OR NOT EXISTS(SELECT 1 FROM sanctions WHERE reservation_id=r AND revoked_at IS NULL) THEN RAISE EXCEPTION 'C9 expiration'; END IF;
 INSERT INTO market_private.webhook_events(provider,provider_event_id,payment_id,payload_hash,verified_at)
 VALUES('FAKE','proof-'||p,p,token1,clock_timestamp()) RETURNING id INTO e;
 paid_ts:=(SELECT deadline_at-interval '1 hour' FROM reservations WHERE id=r);
 result:=confirm_fee_payment(e,5000,'XAF',paid_ts);
 IF result<>'LATE_OR_DUPLICATE_PAYMENT' OR NOT EXISTS(SELECT 1 FROM sanctions WHERE reservation_id=r AND revoked_at IS NOT NULL) OR EXISTS(SELECT 1 FROM contact_grants WHERE reservation_id=r) THEN RAISE EXCEPTION 'C9 sanction injustifiée ou droit restauré'; END IF;
 RAISE NOTICE 'OK C9 — preuve tardive de paiement à temps : sanction révoquée, aucun droit restauré';
END; $$;
ROLLBACK;
