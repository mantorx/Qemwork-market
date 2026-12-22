# QemWork Market — MLD V1.0

Modèle relationnel normalisé, directement dérivé de 001_schema.sql. Date : 22 décembre 2026.
**Notation** : PK = clé primaire ; FK = clé étrangère ; UQ = unicité. Une FK nullable est optionnelle sous réserve des CHECK. Les clés composées ci-dessous interdisent les incohérences entre vendeur, lot, acheteur, devis et paiement.
Les identifiants sont UUID, montants en XAF entiers (domaine xaf), dates UTC (timestamptz), aucune vente marchande encaissée. Les tables préfixées market_private sont réservées au backend et ne sont jamais exposées publiquement.

## Identité et catalogue

### Compte utilisateur — `users`

- PK : `id`
- Attributs : `id : uuid`, `locale : text`, `status : text`, `created_at : timestamptz`.

### Rôle du compte — `user_roles`

- PK : `user_id, role`
- Attributs : `user_id : uuid`, `role : text`.
- FK : `(user_id) → users(id)`

### Profil public — `profiles`

- PK : `user_id`
- Attributs : `user_id : uuid`, `display_name : text`, `bio : text ?`, `avatar_object_key : text ?`, `created_at : timestamptz`.
- FK : `(user_id) → users(id)`

### Coordonnées privées — `market_private.user_contacts`

- PK : `user_id`
- Attributs : `user_id : uuid`, `email_ciphertext : bytea ?`, `phone_ciphertext : bytea ?`, `email_lookup_hmac : bytea ?`, `phone_lookup_hmac : bytea ?`, `key_version : text`, `email_verified_at : timestamptz ?`, `phone_verified_at : timestamptz ?`, `whatsapp_opt_in_at : timestamptz ?`, `whatsapp_opt_out_at : timestamptz ?`.
- UQ : `email_lookup_hmac`
- UQ : `phone_lookup_hmac`
- FK : `(user_id) → users(id)`
- Contraintes de ligne : `CHECK (email_verified_at IS NULL OR email_ciphertext IS NOT NULL)` ; `CHECK (phone_verified_at IS NULL OR phone_ciphertext IS NOT NULL)`

### Session authentifiée — `market_private.auth_sessions`

- PK : `id`
- Attributs : `id : uuid`, `user_id : uuid`, `token_hash : bytea`, `expires_at : timestamptz`, `revoked_at : timestamptz ?`, `created_at : timestamptz`.
- UQ : `token_hash`
- FK : `(user_id) → users(id)`
- Contraintes de ligne : `CHECK (expires_at>created_at)`

### Ville — `cities`

- PK : `id`
- Attributs : `id : uuid`, `name : text`, `country_code : char(2)`.
- UQ : `country_code, name`

### Catégorie — `categories`

- PK : `id`
- Attributs : `id : uuid`, `parent_id : uuid ?`, `slug : text`, `label_fr : text`, `label_en : text`, `required_attributes : jsonb`, `active : boolean`.
- UQ : `slug`
- FK : `(parent_id) → categories(id)`
- Contraintes de ligne : `CHECK (parent_id IS DISTINCT FROM id)`

### Annonce (lot unique) — `listings`

- PK : `id`
- Attributs : `id : uuid`, `seller_id : uuid`, `category_id : uuid`, `city_id : uuid`, `title : text`, `description : text`, `condition : text`, `defects : text ?`, `brand : text ?`, `product_reference : text ?`, `attributes : jsonb`, `quantity : numeric(18,3)`, `unit : text`, `mode : listing_mode`, `direct_price_xaf : xaf ?`, `status : listing_state`, `version : integer`, `photo_exception_reason : text ?`, `published_at : timestamptz ?`, `updated_at : timestamptz`, `created_at : timestamptz`.
- UQ : `id, seller_id`
- UQ : `id, mode`
- FK : `(seller_id) → users(id)`
- FK : `(category_id) → categories(id)`
- FK : `(city_id) → cities(id)`
- Contraintes de ligne : `CHECK ((mode='DIRECT' AND direct_price_xaf>0 AND direct_price_xaf IS NOT NULL) OR (mode='AUCTION' AND direct_price_xaf IS NULL))`

## Vidéo et découverte

### Média annonce — `listing_media`

- PK : `id`
- Attributs : `id : uuid`, `listing_id : uuid`, `kind : text`, `object_key : text`, `checksum_sha256 : bytea ?`, `mime_type : text ?`, `bytes : bigint ?`, `position : integer`, `is_primary : boolean`, `processing_status : task_state`, `moderation_status : text`, `visibility : text`, `created_at : timestamptz`.
- UQ : `object_key`
- UQ : `listing_id, position`
- FK : `(listing_id) → listings(id)`
- Contraintes de ligne : `CHECK(visibility<>'PUBLIC' OR (processing_status='DONE' AND moderation_status='APPROVED'))`

### Variante vidéo — `video_variants`

- PK : `id`
- Attributs : `id : uuid`, `media_id : uuid`, `resolution : integer`, `bitrate_kbps : integer`, `manifest_key : text`, `poster_key : text ?`.
- UQ : `manifest_key`
- UQ : `media_id, resolution`
- FK : `(media_id) → listing_media(id)`

### Tâche média — `media_jobs`

- PK : `id`
- Attributs : `id : uuid`, `media_id : uuid`, `job_type : text`, `status : task_state`, `attempts : integer`, `available_at : timestamptz`, `dedupe_key : text`, `safe_error_code : text ?`.
- UQ : `dedupe_key`
- FK : `(media_id) → listing_media(id)`

### Session Product Tour — `guidance_sessions`

- PK : `id`
- Attributs : `id : uuid`, `listing_id : uuid`, `model_version : text ?`, `steps : jsonb`, `created_at : timestamptz`.
- FK : `(listing_id) → listings(id)`

### Résultat IA à valider — `ai_outputs`

- PK : `id`
- Attributs : `id : uuid`, `session_id : uuid`, `media_id : uuid ?`, `kind : text`, `model_version : text`, `output : jsonb`, `confidence : numeric(5,4) ?`, `reviewed_by : uuid ?`, `reviewed_at : timestamptz ?`, `decision : text`, `created_at : timestamptz`.
- FK : `(session_id) → guidance_sessions(id)`
- FK : `(media_id) → listing_media(id)`
- FK : `(reviewed_by) → users(id)`
- Contraintes de ligne : `CHECK(decision='PENDING' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))`

### Abonnement — `follows`

- PK : `follower_id, followed_id`
- Attributs : `follower_id : uuid`, `followed_id : uuid`, `created_at : timestamptz`.
- FK : `(follower_id) → users(id)`
- FK : `(followed_id) → users(id)`
- Contraintes de ligne : `CHECK(follower_id<>followed_id)`

### Mention J’aime — `likes`

- PK : `user_id, listing_id`
- Attributs : `user_id : uuid`, `listing_id : uuid`, `created_at : timestamptz`.
- FK : `(user_id) → users(id)`
- FK : `(listing_id) → listings(id)`

### Favori — `saves`

- PK : `user_id, listing_id`
- Attributs : `user_id : uuid`, `listing_id : uuid`, `created_at : timestamptz`.
- FK : `(user_id) → users(id)`
- FK : `(listing_id) → listings(id)`

### Commentaire — `comments`

- PK : `id`
- Attributs : `id : uuid`, `author_id : uuid`, `listing_id : uuid`, `body : text`, `status : text`, `created_at : timestamptz`.
- FK : `(author_id) → users(id)`
- FK : `(listing_id) → listings(id)`

### Session de découverte — `feed_sessions`

- PK : `id`
- Attributs : `id : uuid`, `pseudonymous_subject : uuid ?`, `feed_kind : text`, `created_at : timestamptz`, `expires_at : timestamptz`.
- Contraintes de ligne : `CHECK(expires_at>created_at)`

### Événement de découverte — `feed_events`

- PK : `id`
- Attributs : `id : uuid`, `session_id : uuid`, `listing_id : uuid`, `sponsorship_id : uuid ?`, `kind : text`, `occurred_at : timestamptz`, `duration_ms : integer ?`, `bytes_sent : bigint ?`, `request_key : uuid`.
- UQ : `session_id, request_key`
- FK : `(session_id) → feed_sessions(id)`
- FK : `(listing_id) → listings(id)`
- FK : `(sponsorship_id) → sponsorships(id)`

## Mise en relation et revenus

### Version des règles — `policy_versions`

- PK : `id`
- Attributs : `id : uuid`, `kind : text`, `version : text`, `effective_at : timestamptz`, `content_hash : bytea`.
- UQ : `kind, version`

### Acceptation des règles — `policy_acceptances`

- PK : `user_id, policy_id`
- Attributs : `user_id : uuid`, `policy_id : uuid`, `accepted_at : timestamptz`.
- FK : `(user_id) → users(id)`
- FK : `(policy_id) → policy_versions(id)`

### Session d’enchère — `auctions`

- PK : `id`
- Attributs : `id : uuid`, `listing_id : uuid`, `seller_id : uuid`, `mode : listing_mode`, `status : auction_state`, `starting_price_xaf : xaf`, `increment_xaf : xaf`, `starts_at : timestamptz`, `ends_at : timestamptz`, `closed_at : timestamptz ?`, `policy_id : uuid`, `previous_auction_id : uuid ?`.
- UQ : `id, listing_id`
- UQ : `id, seller_id`
- FK : `(policy_id) → policy_versions(id)`
- FK : `(previous_auction_id) → auctions(id)`
- FK : `(listing_id, seller_id) → listings(id, seller_id)`
- FK : `(listing_id, mode) → listings(id, mode)`
- Contraintes de ligne : `CHECK(ends_at>starts_at)` ; `CHECK(previous_auction_id IS DISTINCT FROM id)`

### Offre acceptée — `bids`

- PK : `id`
- Attributs : `id : uuid`, `auction_id : uuid`, `seller_id : uuid`, `bidder_id : uuid`, `amount_xaf : xaf`, `accepted_at : timestamptz`, `request_key : uuid`.
- UQ : `auction_id, bidder_id, request_key`
- UQ : `id, auction_id, bidder_id, amount_xaf`
- FK : `(bidder_id) → users(id)`
- FK : `(auction_id, seller_id) → auctions(id, seller_id)`
- Contraintes de ligne : `CHECK(bidder_id<>seller_id)`

### Réservation nominative — `reservations`

- PK : `id`
- Attributs : `id : uuid`, `listing_id : uuid`, `seller_id : uuid`, `buyer_id : uuid`, `mode : listing_mode`, `auction_id : uuid ?`, `winning_bid_id : uuid ?`, `base_xaf : xaf`, `listing_version : integer`, `state : reservation_state`, `created_at : timestamptz`, `deadline_at : timestamptz`, `request_key : uuid`.
- UQ : `id, listing_id, buyer_id, seller_id`
- UQ : `id, base_xaf`
- UQ : `listing_id, buyer_id, request_key`
- UQ : `auction_id`
- FK : `(buyer_id) → users(id)`
- FK : `(listing_id, seller_id) → listings(id, seller_id)`
- FK : `(listing_id, mode) → listings(id, mode)`
- FK : `(auction_id, listing_id) → auctions(id, listing_id)`
- FK : `(winning_bid_id, auction_id, buyer_id, base_xaf) → bids(id, auction_id, bidder_id, amount_xaf)`
- Contraintes de ligne : `CHECK(buyer_id<>seller_id)` ; `CHECK(deadline_at>created_at)` ; `CHECK((mode='DIRECT' AND auction_id IS NULL AND winning_bid_id IS NULL) OR (mode='AUCTION' AND auction_id IS NOT NULL AND winning_bid_id IS NOT NULL))`

### Devis de frais figé — `fee_quotes`

- PK : `id`
- Attributs : `id : uuid`, `reservation_id : uuid`, `base_xaf : xaf`, `rate_bps : integer`, `fee_xaf : xaf ?`, `tariff_version : text`, `created_at : timestamptz`.
- UQ : `reservation_id`
- UQ : `id, reservation_id, fee_xaf`
- UQ : `id, fee_xaf`
- FK : `(reservation_id, base_xaf) → reservations(id, base_xaf)`

### Tentative et règlement des frais — `fee_payments`

- PK : `id`
- Attributs : `id : uuid`, `payer_id : uuid`, `quote_id : uuid ?`, `sponsorship_id : uuid ?`, `expected_xaf : xaf`, `currency : char(3)`, `provider : text`, `provider_ref : text ?`, `request_key : uuid`, `status : payment_state`, `actual_xaf : xaf ?`, `actual_currency : char(3) ?`, `provider_paid_at : timestamptz ?`, `confirmed_at : timestamptz ?`, `reconciled_at : timestamptz ?`, `reconciliation : text ?`, `created_at : timestamptz`.
- UQ : `provider, provider_ref`
- UQ : `payer_id, request_key`
- UQ : `id, quote_id`
- UQ : `id, sponsorship_id`
- FK : `(payer_id) → users(id)`
- FK : `(quote_id, expected_xaf) → fee_quotes(id, fee_xaf)`
- FK : `(sponsorship_id, expected_xaf) → sponsorships(id, fee_xaf)`
- Contraintes de ligne : `CHECK((quote_id IS NULL)<>(sponsorship_id IS NULL))` ; `CHECK(status NOT IN ('CONFIRMED','REFUND_PENDING','REFUNDED') OR (actual_xaf IS NOT NULL AND actual_currency IS NOT NULL AND provider_paid_at IS NOT NULL AND confirmed_at IS NOT NULL))`

### Événement PSP vérifié — `market_private.webhook_events`

- PK : `id`
- Attributs : `id : uuid`, `provider : text`, `provider_event_id : text`, `payment_id : uuid`, `payload_hash : bytea`, `verified_at : timestamptz`, `processed_at : timestamptz ?`, `result_code : text ?`.
- UQ : `provider, provider_event_id`
- FK : `(payment_id) → fee_payments(id)`

### Droit d’accès au contact — `contact_grants`

- PK : `id`
- Attributs : `id : uuid`, `reservation_id : uuid`, `listing_id : uuid`, `buyer_id : uuid`, `seller_id : uuid`, `quote_id : uuid`, `payment_id : uuid`, `granted_at : timestamptz`, `revoked_at : timestamptz ?`, `fee_xaf : xaf`.
- UQ : `reservation_id`
- UQ : `payment_id`
- UQ : `id, buyer_id, seller_id`
- FK : `(reservation_id, listing_id, buyer_id, seller_id) → reservations(id, listing_id, buyer_id, seller_id)`
- FK : `(quote_id, reservation_id, fee_xaf) → fee_quotes(id, reservation_id, fee_xaf)`
- FK : `(payment_id, quote_id) → fee_payments(id, quote_id)`
- Contraintes de ligne : `CHECK(revoked_at IS NULL OR revoked_at>=granted_at)`

### Déclaration de remise — `handovers`

- PK : `id`
- Attributs : `id : uuid`, `grant_id : uuid`, `buyer_id : uuid`, `seller_id : uuid`, `status : text`, `confirmed_at : timestamptz ?`.
- UQ : `grant_id`
- UQ : `id, buyer_id`
- FK : `(grant_id, buyer_id, seller_id) → contact_grants(id, buyer_id, seller_id)`
- Contraintes de ligne : `CHECK((status='DECLARED')=(confirmed_at IS NOT NULL))`

### Jeton QR à usage unique — `market_private.handover_tokens`

- PK : `id`
- Attributs : `id : uuid`, `handover_id : uuid`, `token_hash : bytea`, `issued_at : timestamptz`, `expires_at : timestamptz`, `revoked_at : timestamptz ?`, `consumed_at : timestamptz ?`.
- UQ : `token_hash`
- FK : `(handover_id) → handovers(id)`
- Contraintes de ligne : `CHECK(expires_at>issued_at)` ; `CHECK(NOT (revoked_at IS NOT NULL AND consumed_at IS NOT NULL))` ; `CHECK(consumed_at IS NULL OR (consumed_at>=issued_at AND consumed_at<expires_at))`

### Prix et coûts déclarés — `declared_costs`

- PK : `handover_id`
- Attributs : `handover_id : uuid`, `buyer_id : uuid`, `external_price_xaf : xaf ?`, `external_costs_xaf : xaf ?`, `costs_complete : boolean`, `declared_at : timestamptz`.
- FK : `(handover_id, buyer_id) → handovers(id, buyer_id)`
- Contraintes de ligne : `CHECK(NOT costs_complete OR (external_price_xaf IS NOT NULL AND external_costs_xaf IS NOT NULL))`

### Campagne sponsorisée — `sponsorships`

- PK : `id`
- Attributs : `id : uuid`, `listing_id : uuid`, `advertiser_id : uuid`, `status : campaign_state`, `fee_xaf : xaf`, `starts_at : timestamptz`, `ends_at : timestamptz`, `targeting : jsonb`, `approved_by : uuid ?`, `approved_at : timestamptz ?`.
- UQ : `id, fee_xaf`
- FK : `(approved_by) → users(id)`
- FK : `(listing_id, advertiser_id) → listings(id, seller_id)`
- Contraintes de ligne : `CHECK(ends_at>starts_at)` ; `CHECK(status NOT IN ('APPROVED','ACTIVE','PAUSED','ENDED') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))`

### Droit publicitaire payé — `sponsored_access`

- PK : `sponsorship_id`
- Attributs : `sponsorship_id : uuid`, `payment_id : uuid`, `granted_at : timestamptz`, `revoked_at : timestamptz ?`.
- UQ : `payment_id`
- FK : `(sponsorship_id) → sponsorships(id)`
- FK : `(payment_id, sponsorship_id) → fee_payments(id, sponsorship_id)`

## Intelligence des prix

### Source de prix — `price_sources`

- PK : `id`
- Attributs : `id : uuid`, `name : text`, `source_uri : text ?`, `reuse_basis : text`, `active : boolean`.

### Observation du prix neuf — `price_observations`

- PK : `id`
- Attributs : `id : uuid`, `source_id : uuid`, `city_id : uuid ?`, `category_id : uuid`, `brand : text ?`, `product_reference : text ?`, `comparable_attributes : jsonb`, `quantity : numeric(18,3)`, `unit : text`, `amount_xaf : xaf`, `observed_at : timestamptz`, `condition : text`, `country_code : char(2)`, `quality_status : text`, `external_reference : text ?`.
- FK : `(source_id) → price_sources(id)`
- FK : `(city_id) → cities(id)`
- FK : `(category_id) → categories(id)`

### Référence estimée/observée — `price_estimates`

- PK : `id`
- Attributs : `id : uuid`, `listing_id : uuid`, `listing_version : integer`, `quantity : numeric(18,3)`, `unit : text`, `estimate_type : text`, `reference_xaf : xaf ?`, `low_xaf : xaf ?`, `high_xaf : xaf ?`, `confidence : numeric(5,4) ?`, `method : text`, `model_version : text`, `sample_size : integer`, `evaluated_at : timestamptz`.
- UQ : `id, listing_id`
- FK : `(listing_id) → listings(id)`
- Contraintes de ligne : `CHECK((estimate_type='UNAVAILABLE' AND reference_xaf IS NULL) OR (estimate_type<>'UNAVAILABLE' AND reference_xaf>0 AND reference_xaf IS NOT NULL AND confidence IS NOT NULL AND sample_size>0))` ; `CHECK(low_xaf IS NULL OR reference_xaf>=low_xaf)` ; `CHECK(high_xaf IS NULL OR reference_xaf<=high_xaf)`

### Preuve de référence — `estimate_evidence`

- PK : `estimate_id, observation_id`
- Attributs : `estimate_id : uuid`, `observation_id : uuid`.
- FK : `(estimate_id) → price_estimates(id)`
- FK : `(observation_id) → price_observations(id)`

### Snapshot de référence — `reservation_estimates`

- PK : `reservation_id`
- Attributs : `reservation_id : uuid`, `listing_id : uuid`, `buyer_id : uuid`, `seller_id : uuid`, `estimate_id : uuid`.
- FK : `(reservation_id, listing_id, buyer_id, seller_id) → reservations(id, listing_id, buyer_id, seller_id)`
- FK : `(estimate_id, listing_id) → price_estimates(id, listing_id)`

## Support, modération et exploitation

### Signalement — `reports`

- PK : `id`
- Attributs : `id : uuid`, `reporter_id : uuid`, `listing_id : uuid ?`, `comment_id : uuid ?`, `reported_user_id : uuid ?`, `grant_id : uuid ?`, `reason_code : text`, `private_evidence_ref : text ?`, `status : text`, `created_at : timestamptz`.
- FK : `(reporter_id) → users(id)`
- FK : `(listing_id) → listings(id)`
- FK : `(comment_id) → comments(id)`
- FK : `(reported_user_id) → users(id)`
- FK : `(grant_id) → contact_grants(id)`
- Contraintes de ligne : `CHECK(num_nonnulls(listing_id,comment_id,reported_user_id,grant_id)=1)`

### Décision de modération — `moderation_actions`

- PK : `id`
- Attributs : `id : uuid`, `report_id : uuid ?`, `moderator_id : uuid`, `listing_id : uuid ?`, `comment_id : uuid ?`, `subject_user_id : uuid ?`, `policy_id : uuid ?`, `action : text`, `reason_code : text`, `created_at : timestamptz`.
- FK : `(report_id) → reports(id)`
- FK : `(moderator_id) → users(id)`
- FK : `(listing_id) → listings(id)`
- FK : `(comment_id) → comments(id)`
- FK : `(subject_user_id) → users(id)`
- FK : `(policy_id) → policy_versions(id)`
- Contraintes de ligne : `CHECK(num_nonnulls(listing_id,comment_id,subject_user_id)=1)`

### Suspension — `sanctions`

- PK : `id`
- Attributs : `id : uuid`, `user_id : uuid`, `reservation_id : uuid ?`, `moderation_action_id : uuid ?`, `kind : text`, `reason_code : text`, `starts_at : timestamptz`, `ends_at : timestamptz`, `revoked_at : timestamptz ?`.
- UQ : `reservation_id`
- FK : `(user_id) → users(id)`
- FK : `(reservation_id) → reservations(id)`
- FK : `(moderation_action_id) → moderation_actions(id)`
- Contraintes de ligne : `CHECK(ends_at>starts_at)` ; `CHECK(num_nonnulls(reservation_id,moderation_action_id)=1)` ; `CHECK(reservation_id IS NULL OR (kind='AUCTION_BLOCK' AND ends_at=starts_at+interval '72 hours'))`

### Recours — `appeals`

- PK : `id`
- Attributs : `id : uuid`, `appellant_id : uuid`, `sanction_id : uuid ?`, `moderation_action_id : uuid ?`, `reason : text`, `created_at : timestamptz`, `status : text`, `reviewed_by : uuid ?`, `reviewed_at : timestamptz ?`.
- FK : `(appellant_id) → users(id)`
- FK : `(sanction_id) → sanctions(id)`
- FK : `(moderation_action_id) → moderation_actions(id)`
- FK : `(reviewed_by) → users(id)`
- Contraintes de ligne : `CHECK(num_nonnulls(sanction_id,moderation_action_id)=1)` ; `CHECK(status='OPEN' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))`

### Dossier de remboursement des frais — `refund_cases`

- PK : `id`
- Attributs : `id : uuid`, `payment_id : uuid`, `reason_code : text`, `status : text`, `requested_xaf : xaf`, `approved_xaf : xaf ?`, `reviewed_by : uuid ?`, `approved_by : uuid ?`, `provider_refund_ref : text ?`, `created_at : timestamptz`.
- UQ : `payment_id`
- UQ : `provider_refund_ref`
- FK : `(payment_id) → fee_payments(id)`
- FK : `(reviewed_by) → users(id)`
- FK : `(approved_by) → users(id)`
- Contraintes de ligne : `CHECK(approved_xaf IS NULL OR approved_xaf<=requested_xaf)` ; `CHECK(approved_by IS NULL OR (reviewed_by IS NOT NULL AND reviewed_by<>approved_by))`

### Notification — `notifications`

- PK : `id`
- Attributs : `id : uuid`, `user_id : uuid`, `reservation_id : uuid ?`, `grant_id : uuid ?`, `channel : text`, `event_type : text`, `due_at : timestamptz`, `state : task_state`, `dedupe_key : text`, `attempts : integer`, `delivered_at : timestamptz ?`.
- UQ : `dedupe_key`
- FK : `(user_id) → users(id)`
- FK : `(reservation_id) → reservations(id)`
- FK : `(grant_id) → contact_grants(id)`

### Événement transactionnel — `outbox`

- PK : `id`
- Attributs : `id : uuid`, `event_type : text`, `aggregate_id : uuid`, `payload : jsonb`, `dedupe_key : text`, `state : task_state`, `available_at : timestamptz`, `attempts : integer`, `locked_until : timestamptz ?`, `created_at : timestamptz`.
- UQ : `dedupe_key`

### Journal d’audit — `market_private.audit_log`

- PK : `id`
- Attributs : `id : uuid`, `actor_id : uuid ?`, `action : text`, `object_type : text`, `object_id : uuid ?`, `result_code : text`, `occurred_at : timestamptz`.
- FK : `(actor_id) → users(id)`

## Unicités partielles et règles procédurales

- Un seul média principal par annonce ; une seule enchère vivante ; une seule réservation active par annonce ; une seule tentative de paiement en attente par service ; un seul QR courant par remise. Voir les index uniques partiels SQL.
- Les droits d’accès et les droits publicitaires sont indépendants, chacun rattaché à un paiement distinct. Les FK composées interdisent le rattachement au mauvais devis, lot ou bénéficiaire.
- Une offre acceptée et un devis restent immuables ; les conditions d’enchère sont figées après première offre. La publication, la modération, les permissions et la réconciliation exigent également le service applicatif.
- Les instantanés de prix sont immuables ; la preuve de comparaison et la cohérence des unités sont contrôlées par le pipeline IA/données.

Voir CONCEPTION.md pour les arbitrages, la couverture et les limites de vérification.
