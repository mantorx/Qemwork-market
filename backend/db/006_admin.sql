-- Étendre la modération sans modifier les migrations de référence.
BEGIN;
ALTER TABLE market_private.inquiries
 ADD COLUMN kind text NOT NULL DEFAULT 'Assistance' CHECK(kind IN ('Assistance','Publicité')),
 ADD COLUMN state text NOT NULL DEFAULT 'NEW' CHECK(state IN ('NEW','PROCESSING','RESOLVED','LIVE')),
 ADD COLUMN banner bytea,
 ADD CONSTRAINT active_banner CHECK ((state='LIVE')=(banner IS NOT NULL) AND (state<>'LIVE' OR kind='Publicité'));
GRANT SELECT ON market.user_roles TO qem_web_v1;
GRANT SELECT,UPDATE(state,banner,kind) ON market_private.inquiries TO qem_web_v1;
GRANT INSERT,SELECT ON market_private.audit_log TO qem_web_v1;
GRANT UPDATE(published_at) ON market.listings TO qem_web_v1;
GRANT INSERT ON market.auctions TO qem_web_v1;
GRANT SELECT(user_id) ON market_private.auth_sessions TO qem_web_v1;
COMMIT;
