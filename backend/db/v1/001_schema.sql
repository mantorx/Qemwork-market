-- QemWork Market V1.0 — Migration initiale PostgreSQL >= 15, base neuve.
-- Ne pas exécuter contre une base existante. Pas de secrets ni de données réelles.
BEGIN;
CREATE SCHEMA market;
CREATE SCHEMA market_private;
REVOKE ALL ON SCHEMA market, market_private FROM PUBLIC;
SET LOCAL search_path = market, pg_catalog;

CREATE DOMAIN xaf AS bigint CHECK (VALUE BETWEEN 0 AND 1000000000000);
CREATE TYPE listing_mode AS ENUM ('DIRECT','AUCTION');
CREATE TYPE listing_state AS ENUM ('DRAFT','REVIEW','PUBLISHED','RESERVED','CONTACT_UNLOCKED','HANDOVER_DECLARED','RETIRED','EXPIRED','REJECTED');
CREATE TYPE reservation_state AS ENUM ('HELD','RECONCILING','CONTACT_UNLOCKED','EXPIRED','CANCELLED','HANDOVER_DECLARED','EXTERNAL_FAILED');
CREATE TYPE auction_state AS ENUM ('SCHEDULED','OPEN','WINNER_RESERVED','FEE_PAID','EXPIRED','CLOSED_NO_BID','CANCELLED');
CREATE TYPE payment_state AS ENUM ('PENDING','FAILED','CONFIRMED','REFUND_PENDING','REFUNDED');
CREATE TYPE campaign_state AS ENUM ('DRAFT','REVIEW','APPROVED','ACTIVE','PAUSED','ENDED','REJECTED');
CREATE TYPE task_state AS ENUM ('PENDING','PROCESSING','DONE','FAILED','CANCELLED','DEAD');

-- Un compte porte l’identité interne ; ses coordonnées restent dans le schéma privé.
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 locale text NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr','en')),
 status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED','DELETED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Les rôles rattachés au compte servent à distinguer ses permissions.
CREATE TABLE user_roles (
 user_id uuid NOT NULL REFERENCES users(id), role text NOT NULL CHECK (role IN ('BUYER','SELLER','MODERATOR','SUPPORT','ADMIN')),
 PRIMARY KEY (user_id, role)
);
-- Le profil décrit le membre sans devoir publier ses moyens de contact.
CREATE TABLE profiles (
 user_id uuid PRIMARY KEY REFERENCES users(id), display_name text NOT NULL,
 bio text, avatar_object_key text, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Données privées : chiffrement AEAD effectué hors base ; clé hors base.
-- OWASP A01 : isoler les coordonnées permet d’en limiter la lecture par des droits SQL.
CREATE TABLE market_private.user_contacts (
 user_id uuid PRIMARY KEY REFERENCES market.users(id),
 email_ciphertext bytea, phone_ciphertext bytea, email_lookup_hmac bytea UNIQUE, phone_lookup_hmac bytea UNIQUE,
 key_version text NOT NULL, email_verified_at timestamptz, phone_verified_at timestamptz,
 whatsapp_opt_in_at timestamptz, whatsapp_opt_out_at timestamptz,
 CHECK (email_verified_at IS NULL OR email_ciphertext IS NOT NULL),
 CHECK (phone_verified_at IS NULL OR phone_ciphertext IS NOT NULL)
);
-- La session relie une authentification temporaire à un compte.
CREATE TABLE market_private.auth_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES market.users(id),
 token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
 expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK (expires_at>created_at)
);
-- Le référentiel des villes évite de comparer des orthographes libres dans les filtres.
CREATE TABLE cities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, country_code char(2) NOT NULL DEFAULT 'CM',
 UNIQUE(country_code,name)
);
-- Le classement partagé permet de filtrer plusieurs annonces par le même identifiant.
CREATE TABLE categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), parent_id uuid REFERENCES categories(id),
 slug text NOT NULL UNIQUE, label_fr text NOT NULL, label_en text NOT NULL,
 required_attributes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(required_attributes)='array'),
 active boolean NOT NULL DEFAULT true, CHECK (parent_id IS DISTINCT FROM id)
);
-- L’annonce relie le vendeur, le lieu et la catégorie ; son état détermine sa visibilité.
CREATE TABLE listings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL REFERENCES users(id),
 category_id uuid NOT NULL REFERENCES categories(id), city_id uuid NOT NULL REFERENCES cities(id),
 title text NOT NULL, description text NOT NULL DEFAULT '', condition text NOT NULL CHECK (condition IN ('NEW','USED')),
 defects text, brand text, product_reference text, attributes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributes)='object'),
 quantity numeric(18,3) NOT NULL CHECK (quantity>0), unit text NOT NULL,
 mode listing_mode NOT NULL, direct_price_xaf xaf,
 status listing_state NOT NULL DEFAULT 'DRAFT', version integer NOT NULL DEFAULT 1 CHECK(version>0),
 photo_exception_reason text, published_at timestamptz, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK ((mode='DIRECT' AND direct_price_xaf>0 AND direct_price_xaf IS NOT NULL) OR (mode='AUCTION' AND direct_price_xaf IS NULL)),
 UNIQUE(id,seller_id), UNIQUE(id,mode)
);
CREATE INDEX listings_feed_idx ON listings(published_at DESC,id) WHERE status='PUBLISHED';
CREATE INDEX listings_filter_idx ON listings(city_id,category_id,mode,status);
-- Les médias sont séparés pour associer plusieurs fichiers à un seul lot.
CREATE TABLE listing_media (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL REFERENCES listings(id),
 kind text NOT NULL CHECK(kind IN ('VIDEO','PHOTO')), object_key text NOT NULL UNIQUE,
 checksum_sha256 bytea CHECK(octet_length(checksum_sha256)=32),
 mime_type text, bytes bigint CHECK(bytes>0), position integer NOT NULL CHECK(position>=0),
 is_primary boolean NOT NULL DEFAULT false, processing_status task_state NOT NULL DEFAULT 'PENDING',
 moderation_status text NOT NULL DEFAULT 'PENDING' CHECK(moderation_status IN ('PENDING','APPROVED','REJECTED')),
 visibility text NOT NULL DEFAULT 'PRIVATE' CHECK(visibility IN ('PRIVATE','PUBLIC','REVOKED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(listing_id,position),
 CHECK(visibility<>'PUBLIC' OR (processing_status='DONE' AND moderation_status='APPROVED'))
);
CREATE UNIQUE INDEX one_primary_media ON listing_media(listing_id) WHERE is_primary;
-- Une même vidéo peut être déclinée en plusieurs formats.
CREATE TABLE video_variants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), media_id uuid NOT NULL REFERENCES listing_media(id),
 resolution integer NOT NULL CHECK(resolution IN (240,360,480,720,1080)), bitrate_kbps integer NOT NULL CHECK(bitrate_kbps>0),
 manifest_key text NOT NULL UNIQUE, poster_key text, UNIQUE(media_id,resolution)
);
-- La tâche mémorise le traitement du média indépendamment de la publication.
CREATE TABLE media_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), media_id uuid NOT NULL REFERENCES listing_media(id),
 job_type text NOT NULL, status task_state NOT NULL DEFAULT 'PENDING', attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 available_at timestamptz NOT NULL DEFAULT clock_timestamp(), dedupe_key text NOT NULL UNIQUE, safe_error_code text
);
-- Une session regroupe les étapes d’accompagnement de l’utilisateur.
CREATE TABLE guidance_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL REFERENCES listings(id),
 model_version text, steps jsonb NOT NULL DEFAULT '[]'::jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Conserver la suggestion séparément évite de la confondre avec la décision de publication.
CREATE TABLE ai_outputs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES guidance_sessions(id),
 media_id uuid REFERENCES listing_media(id), kind text NOT NULL CHECK(kind IN ('CAPTURE_QUALITY','DESCRIPTION','MODERATION')),
 model_version text NOT NULL, output jsonb NOT NULL, confidence numeric(5,4) CHECK(confidence BETWEEN 0 AND 1),
 reviewed_by uuid REFERENCES users(id), reviewed_at timestamptz,
 decision text NOT NULL DEFAULT 'PENDING' CHECK(decision IN ('PENDING','ACCEPTED','CORRECTED','REJECTED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(decision='PENDING' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
-- Chaque version distingue le texte en vigueur des versions antérieures.
CREATE TABLE policy_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL, version text NOT NULL,
 effective_at timestamptz NOT NULL, content_hash bytea NOT NULL CHECK(octet_length(content_hash)=32), UNIQUE(kind,version)
);
-- Une acceptation vise une version précise, pas toutes les modifications futures.
CREATE TABLE policy_acceptances (
 user_id uuid NOT NULL REFERENCES users(id), policy_id uuid NOT NULL REFERENCES policy_versions(id),
 accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(user_id,policy_id)
);
-- Les conditions temporelles de la vente aux enchères complètent l’annonce.
CREATE TABLE auctions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL, seller_id uuid NOT NULL,
 mode listing_mode NOT NULL DEFAULT 'AUCTION' CHECK(mode='AUCTION'),
 status auction_state NOT NULL DEFAULT 'SCHEDULED', starting_price_xaf xaf NOT NULL CHECK(starting_price_xaf>0),
 increment_xaf xaf NOT NULL CHECK(increment_xaf>0),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, closed_at timestamptz,
 policy_id uuid NOT NULL REFERENCES policy_versions(id), previous_auction_id uuid REFERENCES auctions(id),
 FOREIGN KEY(listing_id,seller_id) REFERENCES listings(id,seller_id),
 FOREIGN KEY(listing_id,mode) REFERENCES listings(id,mode), UNIQUE(id,listing_id), UNIQUE(id,seller_id),
 CHECK(ends_at>starts_at), CHECK(previous_auction_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX one_live_auction ON auctions(listing_id) WHERE status IN ('SCHEDULED','OPEN','WINNER_RESERVED','FEE_PAID');
CREATE INDEX auction_due_idx ON auctions(ends_at) WHERE status IN ('OPEN','SCHEDULED');
-- Chaque offre garde son montant et son auteur ; le classement détermine le gagnant.
CREATE TABLE bids (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), auction_id uuid NOT NULL, seller_id uuid NOT NULL,
 bidder_id uuid NOT NULL REFERENCES users(id), amount_xaf xaf NOT NULL CHECK(amount_xaf>0),
 accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(), request_key uuid NOT NULL,
 FOREIGN KEY(auction_id,seller_id) REFERENCES auctions(id,seller_id),
 CHECK(bidder_id<>seller_id),
 UNIQUE(auction_id,bidder_id,request_key), UNIQUE(id,auction_id,bidder_id,amount_xaf)
);
CREATE INDEX bids_winner_idx ON bids(auction_id,amount_xaf DESC,accepted_at,id);
-- La réservation matérialise l’engagement sur un lot, sans prouver sa remise.
CREATE TABLE reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL, seller_id uuid NOT NULL, buyer_id uuid NOT NULL REFERENCES users(id),
 mode listing_mode NOT NULL, auction_id uuid, winning_bid_id uuid,
 base_xaf xaf NOT NULL CHECK(base_xaf>0), listing_version integer NOT NULL,
 state reservation_state NOT NULL DEFAULT 'HELD', created_at timestamptz NOT NULL,
 deadline_at timestamptz NOT NULL, request_key uuid NOT NULL,
 FOREIGN KEY(listing_id,seller_id) REFERENCES listings(id,seller_id),
 FOREIGN KEY(listing_id,mode) REFERENCES listings(id,mode),
 FOREIGN KEY(auction_id,listing_id) REFERENCES auctions(id,listing_id),
 FOREIGN KEY(winning_bid_id,auction_id,buyer_id,base_xaf) REFERENCES bids(id,auction_id,bidder_id,amount_xaf),
 CHECK(buyer_id<>seller_id), CHECK(deadline_at>created_at),
 CHECK((mode='DIRECT' AND auction_id IS NULL AND winning_bid_id IS NULL) OR (mode='AUCTION' AND auction_id IS NOT NULL AND winning_bid_id IS NOT NULL)),
 UNIQUE(id,listing_id,buyer_id,seller_id), UNIQUE(id,base_xaf), UNIQUE(listing_id,buyer_id,request_key), UNIQUE(auction_id)
);
CREATE UNIQUE INDEX one_active_reservation ON reservations(listing_id) WHERE state IN ('HELD','RECONCILING','CONTACT_UNLOCKED');
CREATE INDEX reservation_due_idx ON reservations(deadline_at) WHERE state IN ('HELD','RECONCILING');

-- Le devis fixe les frais applicables pour ne pas les recalculer au tarif du jour.
CREATE TABLE fee_quotes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reservation_id uuid NOT NULL UNIQUE, base_xaf xaf NOT NULL,
 rate_bps integer NOT NULL DEFAULT 500 CHECK(rate_bps=500),
 fee_xaf xaf GENERATED ALWAYS AS ((base_xaf*500+5000)/10000) STORED,
 tariff_version text NOT NULL DEFAULT 'V1-5PCT', created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(reservation_id,base_xaf) REFERENCES reservations(id,base_xaf),
 UNIQUE(id,reservation_id,fee_xaf), UNIQUE(id,fee_xaf)
);
-- Le sponsoring est distinct de la vente du bien.
CREATE TABLE sponsorships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL, advertiser_id uuid NOT NULL,
 status campaign_state NOT NULL DEFAULT 'DRAFT', fee_xaf xaf NOT NULL CHECK(fee_xaf>0),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, targeting jsonb NOT NULL DEFAULT '{}'::jsonb,
 approved_by uuid REFERENCES users(id), approved_at timestamptz,
 FOREIGN KEY(listing_id,advertiser_id) REFERENCES listings(id,seller_id),
 CHECK(ends_at>starts_at), CHECK(status NOT IN ('APPROVED','ACTIVE','PAUSED','ENDED') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
 UNIQUE(id,fee_xaf)
);
-- Paiements uniquement pour les DEUX services QemWork. Aucun champ de paiement du produit.
-- Une tentative de règlement des frais ne prouve pas le paiement du lot entre particuliers.
CREATE TABLE fee_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payer_id uuid NOT NULL REFERENCES users(id),
 quote_id uuid, sponsorship_id uuid,
 expected_xaf xaf NOT NULL CHECK(expected_xaf>0), currency char(3) NOT NULL DEFAULT 'XAF' CHECK(currency='XAF'),
 provider text NOT NULL, provider_ref text, request_key uuid NOT NULL,
 status payment_state NOT NULL DEFAULT 'PENDING', actual_xaf xaf, actual_currency char(3), provider_paid_at timestamptz,
 confirmed_at timestamptz, reconciled_at timestamptz,
 reconciliation text CHECK(reconciliation IN ('UNPAID','PAID','UNKNOWN')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(quote_id,expected_xaf) REFERENCES fee_quotes(id,fee_xaf),
 FOREIGN KEY(sponsorship_id,expected_xaf) REFERENCES sponsorships(id,fee_xaf),
 CHECK((quote_id IS NULL)<>(sponsorship_id IS NULL)),
 CHECK(status NOT IN ('CONFIRMED','REFUND_PENDING','REFUNDED') OR (actual_xaf IS NOT NULL AND actual_currency IS NOT NULL AND provider_paid_at IS NOT NULL AND confirmed_at IS NOT NULL)),
 UNIQUE(provider,provider_ref), UNIQUE(payer_id,request_key), UNIQUE(id,quote_id), UNIQUE(id,sponsorship_id)
);
CREATE UNIQUE INDEX one_pending_contact_payment ON fee_payments(quote_id) WHERE quote_id IS NOT NULL AND status='PENDING';
CREATE UNIQUE INDEX one_pending_ad_payment ON fee_payments(sponsorship_id) WHERE sponsorship_id IS NOT NULL AND status='PENDING';
-- Les événements du prestataire permettent de reconnaître une notification déjà traitée.
CREATE TABLE market_private.webhook_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider text NOT NULL, provider_event_id text NOT NULL,
 payment_id uuid NOT NULL REFERENCES market.fee_payments(id), payload_hash bytea NOT NULL CHECK(octet_length(payload_hash)=32),
 verified_at timestamptz NOT NULL, processed_at timestamptz, result_code text,
 UNIQUE(provider,provider_event_id)
);
-- Un paiement applicable unique ; possibilité de journaliser et rembourser un double débit.
-- Le droit de consulter les coordonnées est distinct du droit de lire une annonce.
CREATE TABLE contact_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reservation_id uuid NOT NULL UNIQUE, listing_id uuid NOT NULL,
 buyer_id uuid NOT NULL, seller_id uuid NOT NULL, quote_id uuid NOT NULL, payment_id uuid NOT NULL UNIQUE,
 granted_at timestamptz NOT NULL, revoked_at timestamptz, fee_xaf xaf NOT NULL,
 FOREIGN KEY(reservation_id,listing_id,buyer_id,seller_id) REFERENCES reservations(id,listing_id,buyer_id,seller_id),
 FOREIGN KEY(quote_id,reservation_id,fee_xaf) REFERENCES fee_quotes(id,reservation_id,fee_xaf),
 FOREIGN KEY(payment_id,quote_id) REFERENCES fee_payments(id,quote_id),
 UNIQUE(id,buyer_id,seller_id), CHECK(revoked_at IS NULL OR revoked_at>=granted_at)
);
-- L’accès sponsorisé conserve sa propre trace pour distinguer ce parcours de la réservation.
CREATE TABLE sponsored_access (
 sponsorship_id uuid PRIMARY KEY REFERENCES sponsorships(id), payment_id uuid NOT NULL UNIQUE,
 granted_at timestamptz NOT NULL, revoked_at timestamptz,
 FOREIGN KEY(payment_id,sponsorship_id) REFERENCES fee_payments(id,sponsorship_id)
);
-- La remise du bien constitue une étape distincte du règlement des frais.
CREATE TABLE handovers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), grant_id uuid NOT NULL UNIQUE, buyer_id uuid NOT NULL, seller_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'AWAITING' CHECK(status IN ('AWAITING','DECLARED','NOT_CONFIRMED')),
 confirmed_at timestamptz,
 FOREIGN KEY(grant_id,buyer_id,seller_id) REFERENCES contact_grants(id,buyer_id,seller_id),
 CHECK((status='DECLARED')=(confirmed_at IS NOT NULL)), UNIQUE(id,buyer_id)
);
-- Le secret de remise ne doit pas figurer dans le catalogue public.
CREATE TABLE market_private.handover_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), handover_id uuid NOT NULL REFERENCES market.handovers(id),
 token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
 issued_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz, consumed_at timestamptz,
 CHECK(expires_at>issued_at), CHECK(NOT (revoked_at IS NOT NULL AND consumed_at IS NOT NULL)),
 CHECK(consumed_at IS NULL OR (consumed_at>=issued_at AND consumed_at<expires_at))
);
CREATE UNIQUE INDEX one_current_qr ON market_private.handover_tokens(handover_id) WHERE revoked_at IS NULL AND consumed_at IS NULL;
-- Les coûts déclarés ne sont pas un prix de marché vérifié.
CREATE TABLE declared_costs (
 handover_id uuid PRIMARY KEY, buyer_id uuid NOT NULL, external_price_xaf xaf, external_costs_xaf xaf,
 costs_complete boolean NOT NULL DEFAULT false, declared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(handover_id,buyer_id) REFERENCES handovers(id,buyer_id),
 CHECK(NOT costs_complete OR (external_price_xaf IS NOT NULL AND external_costs_xaf IS NOT NULL))
);
-- La provenance permet d’interpréter les prix relevés.
CREATE TABLE price_sources (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, source_uri text, reuse_basis text NOT NULL, active boolean NOT NULL DEFAULT true
);
-- Une observation décrit une mesure, pas encore une estimation.
CREATE TABLE price_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid NOT NULL REFERENCES price_sources(id), city_id uuid REFERENCES cities(id),
 category_id uuid NOT NULL REFERENCES categories(id), brand text, product_reference text, comparable_attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
 quantity numeric(18,3) NOT NULL CHECK(quantity>0), unit text NOT NULL,
 amount_xaf xaf NOT NULL CHECK(amount_xaf>0), observed_at timestamptz NOT NULL,
 condition text NOT NULL DEFAULT 'NEW' CHECK(condition='NEW'), country_code char(2) NOT NULL DEFAULT 'CM',
 quality_status text NOT NULL CHECK(quality_status IN ('PENDING','ACCEPTED','REJECTED')), external_reference text
);
-- L’estimation est indicative et ne remplace pas le montant contractuel.
CREATE TABLE price_estimates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL REFERENCES listings(id),
 listing_version integer NOT NULL, quantity numeric(18,3) NOT NULL CHECK(quantity>0), unit text NOT NULL,
 estimate_type text NOT NULL CHECK(estimate_type IN ('OBSERVED','ESTIMATED','UNAVAILABLE')),
 reference_xaf xaf, low_xaf xaf, high_xaf xaf, confidence numeric(5,4) CHECK(confidence BETWEEN 0 AND 1),
 method text NOT NULL, model_version text NOT NULL, sample_size integer NOT NULL CHECK(sample_size>=0),
 evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(id,listing_id),
 CHECK((estimate_type='UNAVAILABLE' AND reference_xaf IS NULL) OR (estimate_type<>'UNAVAILABLE' AND reference_xaf>0 AND reference_xaf IS NOT NULL AND confidence IS NOT NULL AND sample_size>0)),
 CHECK(low_xaf IS NULL OR reference_xaf>=low_xaf), CHECK(high_xaf IS NULL OR reference_xaf<=high_xaf)
);
-- La liaison conserve les observations qui justifient le calcul.
CREATE TABLE estimate_evidence (
 estimate_id uuid NOT NULL REFERENCES price_estimates(id), observation_id uuid NOT NULL REFERENCES price_observations(id),
 PRIMARY KEY(estimate_id,observation_id)
);
-- Relier le calcul à la réservation permet de retrouver son contexte.
CREATE TABLE reservation_estimates (
 reservation_id uuid PRIMARY KEY, listing_id uuid NOT NULL, buyer_id uuid NOT NULL,seller_id uuid NOT NULL, estimate_id uuid NOT NULL,
 FOREIGN KEY(reservation_id,listing_id,buyer_id,seller_id) REFERENCES reservations(id,listing_id,buyer_id,seller_id),
 FOREIGN KEY(estimate_id,listing_id) REFERENCES price_estimates(id,listing_id)
);

-- Le suivi relie le membre qui suit et le compte suivi.
CREATE TABLE follows (
 follower_id uuid NOT NULL REFERENCES users(id), followed_id uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(follower_id,followed_id), CHECK(follower_id<>followed_id)
);
-- Une réaction est enregistrée séparément du contenu de l’annonce.
CREATE TABLE likes (
 user_id uuid NOT NULL REFERENCES users(id), listing_id uuid NOT NULL REFERENCES listings(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(user_id,listing_id)
);
-- Un favori permet de retrouver un lot sans le réserver.
CREATE TABLE saves (
 user_id uuid NOT NULL REFERENCES users(id), listing_id uuid NOT NULL REFERENCES listings(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(user_id,listing_id)
);
-- Le commentaire garde son auteur afin de permettre la modération.
CREATE TABLE comments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), author_id uuid NOT NULL REFERENCES users(id),
 listing_id uuid NOT NULL REFERENCES listings(id), body text NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','VISIBLE','HIDDEN','DELETED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Une session délimite une consultation du fil.
CREATE TABLE feed_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pseudonymous_subject uuid, feed_kind text NOT NULL CHECK(feed_kind IN ('DISCOVER','FOLLOWING','SEARCH')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL, CHECK(expires_at>created_at)
);
-- Les événements décrivent les interactions au cours de cette consultation.
CREATE TABLE feed_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES feed_sessions(id),
 listing_id uuid NOT NULL REFERENCES listings(id), sponsorship_id uuid REFERENCES sponsorships(id),
 kind text NOT NULL CHECK(kind IN ('IMPRESSION','VIEW','PLAY','BUFFER','ERROR','SHARE','CTA')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), duration_ms integer CHECK(duration_ms>=0),
 bytes_sent bigint CHECK(bytes_sent>=0), request_key uuid NOT NULL, UNIQUE(session_id,request_key)
);
CREATE INDEX feed_events_listing_idx ON feed_events(listing_id,occurred_at);
-- Le signalement ouvre un examen, sans valoir sanction.
CREATE TABLE reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid NOT NULL REFERENCES users(id),
 listing_id uuid REFERENCES listings(id), comment_id uuid REFERENCES comments(id), reported_user_id uuid REFERENCES users(id),
 grant_id uuid REFERENCES contact_grants(id), reason_code text NOT NULL, private_evidence_ref text,
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','IN_REVIEW','RESOLVED','DISMISSED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(num_nonnulls(listing_id,comment_id,reported_user_id,grant_id)=1)
);
-- La décision du modérateur reste distincte de la plainte initiale.
CREATE TABLE moderation_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_id uuid REFERENCES reports(id), moderator_id uuid NOT NULL REFERENCES users(id),
 listing_id uuid REFERENCES listings(id), comment_id uuid REFERENCES comments(id), subject_user_id uuid REFERENCES users(id),
 policy_id uuid REFERENCES policy_versions(id), action text NOT NULL, reason_code text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(num_nonnulls(listing_id,comment_id,subject_user_id)=1)
);
-- La sanction matérialise une restriction appliquée à un compte.
CREATE TABLE sanctions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), reservation_id uuid UNIQUE REFERENCES reservations(id),
 moderation_action_id uuid REFERENCES moderation_actions(id), kind text NOT NULL CHECK(kind IN ('AUCTION_BLOCK','ACCOUNT_BLOCK')),
 reason_code text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, revoked_at timestamptz,
 CHECK(ends_at>starts_at),
 CHECK(num_nonnulls(reservation_id,moderation_action_id)=1),
 CHECK(reservation_id IS NULL OR (kind='AUCTION_BLOCK' AND ends_at=starts_at+interval '72 hours'))
);
CREATE INDEX sanctions_user_idx ON sanctions(user_id,ends_at) WHERE revoked_at IS NULL;
-- Le recours permet de contester une décision sans effacer son historique.
CREATE TABLE appeals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), appellant_id uuid NOT NULL REFERENCES users(id),
 sanction_id uuid REFERENCES sanctions(id), moderation_action_id uuid REFERENCES moderation_actions(id),
 reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','UPHELD','REVERSED','DISMISSED')),
 reviewed_by uuid REFERENCES users(id), reviewed_at timestamptz,
 CHECK(num_nonnulls(sanction_id,moderation_action_id)=1),
 CHECK(status='OPEN' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
-- Un dossier de remboursement ne signifie pas que les fonds ont été reversés.
CREATE TABLE refund_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL UNIQUE REFERENCES fee_payments(id), reason_code text NOT NULL,
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','APPROVED','REJECTED','PROCESSING','REFUNDED')),
 requested_xaf xaf NOT NULL, approved_xaf xaf, reviewed_by uuid REFERENCES users(id), approved_by uuid REFERENCES users(id),
 provider_refund_ref text UNIQUE, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(approved_xaf IS NULL OR approved_xaf<=requested_xaf),
 CHECK(approved_by IS NULL OR (reviewed_by IS NOT NULL AND reviewed_by<>approved_by))
);
-- La notification représente le message destiné au membre.
CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 reservation_id uuid REFERENCES reservations(id), grant_id uuid REFERENCES contact_grants(id),
 channel text NOT NULL CHECK(channel IN ('EMAIL','WHATSAPP','IN_APP')), event_type text NOT NULL,
 due_at timestamptz NOT NULL, state task_state NOT NULL DEFAULT 'PENDING', dedupe_key text NOT NULL UNIQUE,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), delivered_at timestamptz
);
CREATE INDEX notification_due_idx ON notifications(due_at) WHERE state='PENDING';
-- La file de sortie sépare l’écriture transactionnelle de la livraison externe.
CREATE TABLE outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_type text NOT NULL, aggregate_id uuid NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}'::jsonb, dedupe_key text NOT NULL UNIQUE,
 state task_state NOT NULL DEFAULT 'PENDING', available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), locked_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX outbox_due_idx ON outbox(available_at) WHERE state='PENDING';
-- OWASP A09 : la trace privée sert à reconstituer les actions ; elle ne déclenche pas seule une alerte.
CREATE TABLE market_private.audit_log (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid REFERENCES market.users(id), action text NOT NULL,
 object_type text NOT NULL, object_id uuid, result_code text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Frontend : ne jamais donner d'accès SQL direct. Vue sans contact ni données privées.
CREATE VIEW public_listings WITH (security_barrier=true) AS
 SELECT l.id,l.seller_id,l.category_id,l.city_id,l.title,l.description,l.condition,l.defects,l.brand,l.product_reference,l.attributes,
 l.quantity,l.unit,l.mode,l.direct_price_xaf,l.published_at,l.version
 FROM listings l WHERE l.status='PUBLISHED';
REVOKE ALL ON ALL TABLES IN SCHEMA market, market_private FROM PUBLIC;
COMMIT;
