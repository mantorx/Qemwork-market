-- Uniquement au premier démarrage d’un volume PostgreSQL vide.
\set ON_ERROR_STOP on
DO $$
BEGIN
  EXECUTE format('CREATE ROLE qem_web_v1 LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
                 pg_read_file('/run/db-private/web'));
END $$;
\i /opt/qemwork/v1/001_schema.sql
\i /opt/qemwork/v1/002_workflows.sql
\i /opt/qemwork/003_web.sql
\i /opt/qemwork/004_permissions.sql
\i /opt/qemwork/005_messages.sql
\i /opt/qemwork/006_admin.sql
\i /opt/qemwork/007_email.sql
\i /opt/qemwork/008_seller.sql
\i /opt/qemwork/009_phone.sql
\i /opt/qemwork/010_operations.sql
\i /opt/qemwork/011_expiry.sql
\i /opt/qemwork/012_gallery.sql
