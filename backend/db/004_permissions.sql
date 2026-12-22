-- OWASP A01 : limiter les opérations du rôle applicatif au lieu de lui donner les droits du propriétaire.
BEGIN;
GRANT USAGE ON SCHEMA market,market_private TO qem_web_v1;
SET LOCAL search_path=market,pg_catalog;
GRANT SELECT ON public_listings, users, categories,cities,listings,web_lots,auctions,bids,policy_versions,policy_acceptances,sanctions,reservations,fee_quotes TO qem_web_v1;
GRANT INSERT ON users,listings,web_lots,policy_acceptances,bids TO qem_web_v1;
GRANT UPDATE(status) ON listings,users,auctions TO qem_web_v1;
GRANT SELECT,INSERT ON market_private.credentials,market_private.user_contacts,market_private.auth_sessions TO qem_web_v1;
GRANT UPDATE(revoked_at) ON market_private.auth_sessions TO qem_web_v1;
GRANT INSERT,SELECT(id),UPDATE(mailed_at) ON market_private.inquiries TO qem_web_v1;
GRANT EXECUTE ON FUNCTION place_bid(uuid,uuid,xaf,uuid) TO qem_web_v1;
COMMIT;
