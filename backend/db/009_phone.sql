BEGIN;
-- Le pilote de vérification ne doit modifier ni l’identité ni les consentements.
GRANT UPDATE(phone_ciphertext,phone_lookup_hmac,phone_verified_at)
 ON market_private.user_contacts TO qem_web_v1;
COMMIT;
