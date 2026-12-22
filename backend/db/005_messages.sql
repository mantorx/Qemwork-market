-- Séparer les participants du fil et les messages successifs évite de répéter le contexte de vente.
BEGIN;
CREATE TABLE market_private.threads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 listing uuid NOT NULL REFERENCES market.listings(id),
 buyer uuid NOT NULL REFERENCES market.users(id),
 UNIQUE(listing,buyer));
CREATE TABLE market_private.messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 thread uuid NOT NULL REFERENCES market_private.threads(id),
 sender uuid NOT NULL REFERENCES market.users(id),
 payload bytea NOT NULL,
 sent_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX thread_history ON market_private.messages(thread,id DESC);
REVOKE ALL ON market_private.threads,market_private.messages FROM PUBLIC;
GRANT SELECT,INSERT ON market_private.threads, market_private.messages TO qem_web_v1;
COMMIT;
