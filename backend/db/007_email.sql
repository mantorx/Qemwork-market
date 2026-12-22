BEGIN;
-- Un seul défi actif par compte et par usage. Jamais de code en clair.
CREATE TABLE market_private.email_codes (
 user_id uuid REFERENCES market.users ON DELETE CASCADE,
 purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
 digest bytea NOT NULL,
 expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
 PRIMARY KEY(user_id,purpose)
);
REVOKE ALL ON market_private.email_codes FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON market_private.email_codes TO qem_web_v1;
GRANT UPDATE(password_hash) ON market_private.credentials TO qem_web_v1;
GRANT UPDATE(email_verified_at) ON market_private.user_contacts TO qem_web_v1;
COMMIT;
