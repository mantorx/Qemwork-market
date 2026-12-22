# Validation PostgreSQL V1 — 22 décembre 2026

Source : QemWork_Market_V1_PostgreSQL_Teste.zip, extraite dans [db/v1](../db/v1) sans remplacer le catalogue de démo. Le journal fourni dans l’archive est historique ; les résultats ci-dessous proviennent des exécutions locales.

PostgreSQL 19.0 Windows, localhost:5432. Base dédiée conservée : qemwork_v1_validation_20261222. Création à partir de template0 en UTF-8. Migrations 001_schema.sql puis 002_workflows.sql réussies sans correction.

| Contrôle | Résultat |
|---|---|
| Schémas market et market_private | 46 tables, 87 contraintes de clé étrangère |
| Dictionnaire | 362 couples table/colonne uniques, zéro écart de type, nullabilité, PK ou cible FK, y compris les clés composites |
| recette.sql | Succès : T03, T04, T06, T07, T08, T10, T11, T12, T14, T18, T20 |
| cas_limites.sql | C1 à C9 réussis |
| Contrôles du runner | Aucun privilège PUBLIC détecté sur les objets contrôlés ; zéro utilisateur après les annulations SQL |
| npm test, Node 24.14.0 | 6 réussites, 0 échec, 0 ignoré sur la démo embarquée |

Le [runner](../db/v1/tests/run_postgresql.cjs) a recréé le modèle et rejoué les deux suites dans une seconde base temporaire, supprimée en fin de test. Pour chaque course, pg_blocking_pids a confirmé le blocage et les assertions finales ont réussi :

1. R1 : deux acheteurs pour un lot.
2. R2 : deux confirmations PSP, un seul droit.
3. R3 : deux scans, une consommation du QR.
4. R4 : offres simultanées et recalcul du seuil.
5. R5 : paiement à temps traité avant expiration.
6. R6 : expiration traitée avant la preuve PSP.

## Rejouer

Utiliser une instance de test et les paramètres de connexion PostgreSQL hors dépôt. Depuis db/v1, sur une base vide uniquement, lancer `psql -X -v ON_ERROR_STOP=1 -f 001_schema.sql -f 002_workflows.sql -f tests/recette.sql -f tests/cas_limites.sql`. Sur la base déjà migrée, utiliser seulement `psql -X -v ON_ERROR_STOP=1 -f tests/dictionnaire.sql` pour la comparaison CSV.

Depuis backend, après npm ci, exécuter `node db/v1/tests/run_postgresql.cjs` avec QEMWORK_TEST_ONLY=1 et un rôle autorisé à créer une base. Lancer séparément `npm test`. Aucun changement d’API ou d’interface.
