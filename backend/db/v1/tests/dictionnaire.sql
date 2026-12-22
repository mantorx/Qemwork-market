-- Lancer avec psql depuis db/v1. Les objets de test sont temporaires.
-- Comparer les attributs documentés aux colonnes réelles plutôt que seulement compter les lignes.
BEGIN;
SET LOCAL search_path = market, pg_catalog;
CREATE TEMP TABLE attendu (
 domaine text, tbl text, entite text, col text, typ text, nullable text,
 pk text, fk text, ddl text, PRIMARY KEY(tbl,col)
);
\copy attendu FROM 'dictionnaire.csv' WITH (FORMAT csv, HEADER, DELIMITER ';', ENCODING 'UTF8')
CREATE TEMP VIEW reel AS
SELECT c.oid::regclass::text tbl, a.attname::text col,
 replace(replace(format_type(a.atttypid,a.atttypmod),'timestamp with time zone','timestamptz'),'character(','char(') typ,
 CASE WHEN a.attnotnull THEN 'Non' ELSE 'Oui' END nullable,
 CASE WHEN EXISTS (SELECT FROM pg_constraint k WHERE k.conrelid=c.oid AND k.contype='p' AND a.attnum=ANY(k.conkey)) THEN 'Oui' END pk,
 (SELECT string_agg(k.confrelid::regclass::text||'.'||b.attname, ', ' ORDER BY k.confrelid::regclass::text,b.attname)
 FROM pg_constraint k CROSS JOIN LATERAL unnest(k.conkey,k.confkey) u(src,dst)
 JOIN pg_attribute b ON b.attrelid=k.confrelid AND b.attnum=u.dst
 WHERE k.conrelid=c.oid AND k.contype='f' AND u.src=a.attnum) fk
FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
WHERE c.relnamespace IN ('market'::regnamespace,'market_private'::regnamespace)
 AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped;
CREATE TEMP VIEW ecarts AS
SELECT tbl,col,d.typ attendu,r.typ observe,d.nullable,d.pk,d.fk,r.nullable n,r.pk cle,r.fk cible
FROM attendu d FULL JOIN reel r USING(tbl,col)
WHERE (d.typ,d.nullable,d.pk,(SELECT string_agg(x,', ' ORDER BY x) FROM unnest(string_to_array(d.fk,', ')) x))
 IS DISTINCT FROM (r.typ,r.nullable,r.pk,r.fk);
TABLE ecarts;
DO $$
BEGIN
 IF (SELECT count(*) FROM attendu) <> 362 OR EXISTS(TABLE ecarts) THEN
  RAISE EXCEPTION 'Dictionnaire non conforme';
 END IF;
 RAISE NOTICE '362 attributs conformes';
END $$;
ROLLBACK;
