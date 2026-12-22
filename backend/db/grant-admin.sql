-- Utiliser avec psql -v ON_ERROR_STOP=1 -v account=UUID. Réservé au propriétaire de la base.
-- Opération privilégiée : le navigateur ne peut pas attribuer lui-même ce rôle.
BEGIN;
WITH granted AS (
 INSERT INTO market.user_roles(user_id,role)
 SELECT id,'ADMIN' FROM market.users WHERE id=:'account' AND status='ACTIVE'
 ON CONFLICT DO NOTHING RETURNING user_id
), revoked AS (
 UPDATE market_private.auth_sessions SET revoked_at=now()
 WHERE user_id IN (SELECT user_id FROM granted) AND revoked_at IS NULL
)
INSERT INTO market_private.audit_log(action,object_type,object_id,result_code)
SELECT 'grant_admin','user',user_id,'OK' FROM granted;
COMMIT;
