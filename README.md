# QemWork Market · V1
**Marché local des matériaux et équipements BTP au Cameroun.** Un professionnel propose un surplus, un acheteur compare les lots par ville et choisit entre prix fixe et enchère. QemWork facture la mise en relation, pas le bien.

[Projet et soutenance](PROJECT.md) · [Consignes et prompts](AGENTS.md) · [Sécurité](SECURITY.md) · [Recette PostgreSQL](backend/docs/VALIDATION_V1.md) · [Contrat web](backend/docs/WEB.md)

## Présenter sur ce poste
Ouvrir http://127.0.0.1:3100/ . Si le serveur est arrêté, lancer `start.cmd` depuis la racine. Utiliser cette adresse exacte : les écritures vérifient l’origine. Le serveur écoute uniquement en local. Aucun lot fictif n’est injecté. Ne jamais projeter la configuration privée ou la boîte de réception.

## Pile et organisation
| Couche | Choix et justification |
|---|---|
| Interface | HTML sémantique, CSS responsive, JavaScript natif : pas de compilation. Leaflet avec fond OpenStreetMap. |
| Serveur | Node.js 24, HTTP natif, Zod pour les entrées, pg pour les requêtes paramétrées. Sharp réencode les photos en WebP. |
| Données | PostgreSQL 19, transactions et fonctions PL/pgSQL. PGlite pour les tests du catalogue uniquement. |
| Identité et contact | crypto de Node, google-auth-library pour OAuth, Nodemailer pour SMTP avec TLS. |
| Qualité | node:test, recette HTTP sur PostgreSQL éphémère, tests SQL et six courses concurrentes, Git. |

## Installation sur un autre poste
1. Installer Node.js 24 et PostgreSQL 19. Dans backend : `npm ci`.
2. Créer une base UTF-8 vide et un rôle de connexion non administrateur nommé qem_web_v1. Définir son secret via la commande interactive de psql. Comme propriétaire, appliquer avec `psql -X -v ON_ERROR_STOP=1 -d NOM_BASE -f CHEMIN`, dans cet ordre : backend/db/v1/001_schema.sql, backend/db/v1/002_workflows.sql, backend/db/003_web.sql, backend/db/004_permissions.sql. Ne pas appliquer le catalogue embarqué à cette base.
3. Copier .env.example vers .env à la racine. Renseigner DATABASE_URL pour qem_web_v1 et DATA_KEY (32 octets aléatoires encodés en 64 caractères hexadécimaux, à sauvegarder séparément). Ne pas régénérer cette clé sur une base existante. Configurer APP_ORIGIN et PORT de façon cohérente.
4. Dans backend : `npm start`. Vérifier /api/health. En production : proxy HTTPS, origine publique exacte et stratégie de limitation adaptée au proxy.
5. Pour Google, enregistrer APP_ORIGIN/auth/callback comme URI de redirection et renseigner les deux variables GOOGLE. Pour le remerciement, renseigner SMTP_HOST, SMTP_PORT (465 ou 587), SMTP_USER, SMTP_PASS et MAIL_FROM. Tester avec une boîte autorisée. Sans SMTP, la demande reste enregistrée et l’interface indique que le mail n’est pas parti.

## Tests reproductibles
Depuis backend : `npm test` (8 contrôles). Pour la recette externe, utiliser les paramètres PG d’un serveur **de test** avec droit de création de base et rôle qem_web_v1 existant. Définir QEMWORK_TEST_ONLY=1 puis lancer séparément `node tests/web.integration.mjs` et `node db/v1/tests/run_postgresql.cjs`. Chacun crée puis supprime sa propre base. Les migrations web sont distinctes du modèle de référence : 46 tables avant extension, trois tables supplémentaires après.

## Exploitation et limites
Les annonces passent en vérification. Un modérateur habilité vérifie photo, description, localisation et absence de coordonnées publiques avant de lancer, depuis backend, `psql -X -v ON_ERROR_STOP=1 -d NOM_BASE -v lot=UUID -f db/approve.sql`. Ce script ouvre les enchères pour sept jours avec un pas de 5 000 FCFA : paramètres techniques à valider avant exploitation. Ne pas ouvrir d’enchère commerciale avant raccordement du paiement et des tâches de clôture.

Les rappels sont conservés chiffrés. Accès opérateur uniquement : fournir SUPPORT_DATABASE_URL séparément avec un rôle limité à la lecture des demandes et la clé autorisée, puis `node --env-file=../.env src/inbox.js` depuis backend, avec un UUID pour lire une demande. Ne jamais exposer cet outil sur le Web.

Pas de PSP branché, de coordonnées vendeur débloquées, de scan QR réel ni de tâche de clôture planifiée. Les fonctions SQL correspondantes ne constituent pas une intégration de paiement. La carte interroge le serveur toutes les 15 secondes sur un onglet visible. Le bouton vert est un formulaire guidé interne, pas une connexion WhatsApp Business.