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
2. Créer une base UTF-8 vide et un rôle de connexion non administrateur nommé qem_web_v1. Définir son secret via la commande interactive de psql. Comme propriétaire, appliquer avec `psql -X -v ON_ERROR_STOP=1 -d NOM_BASE -f CHEMIN`, dans cet ordre : backend/db/v1/001_schema.sql, backend/db/v1/002_workflows.sql, backend/db/003_web.sql, backend/db/004_permissions.sql, backend/db/005_messages.sql, backend/db/006_admin.sql, backend/db/007_email.sql, backend/db/008_seller.sql, backend/db/009_phone.sql, backend/db/010_operations.sql, backend/db/011_expiry.sql, backend/db/012_gallery.sql. Ne pas appliquer le catalogue embarqué à cette base.
3. Copier .env.example vers .env à la racine. Renseigner DATABASE_URL pour qem_web_v1 et DATA_KEY (32 octets aléatoires encodés en 64 caractères hexadécimaux, à sauvegarder séparément). Ne pas régénérer cette clé sur une base existante. Configurer APP_ORIGIN et PORT de façon cohérente.
4. Dans backend : `npm start`. Vérifier /api/health. En production : proxy HTTPS, origine publique exacte et stratégie de limitation adaptée au proxy.
5. Pour Google, enregistrer APP_ORIGIN/auth/callback comme URI de redirection et renseigner les deux variables GOOGLE. Pour le remerciement, renseigner SMTP_HOST, SMTP_PORT (465 ou 587), SMTP_USER, SMTP_PASS et MAIL_FROM. Tester avec une boîte autorisée. Sans SMTP, la demande reste enregistrée et l’interface indique que le mail n’est pas parti.

## Tests reproductibles
Depuis backend : `npm test` (9 contrôles). Pour la recette externe, utiliser les paramètres PG d’un serveur **de test** avec droit de création de base et rôle qem_web_v1 existant. Définir QEMWORK_TEST_ONLY=1 puis lancer séparément `node tests/web.integration.mjs` et `node db/v1/tests/run_postgresql.cjs`. Chacun crée puis supprime sa propre base. Les migrations web sont distinctes du modèle de référence : 46 tables avant les extensions web.

## Exploitation et limites
Les annonces passent en vérification. Un modérateur habilité vérifie photo, description, localisation et absence de coordonnées publiques avant de lancer, depuis backend, `psql -X -v ON_ERROR_STOP=1 -d NOM_BASE -v lot=UUID -v version=NUMERO -f db/approve.sql`. Ce script ouvre les enchères pour sept jours avec un pas de 5 000 FCFA : paramètres techniques à valider avant exploitation. Ne pas ouvrir d’enchère commerciale avant raccordement du paiement et du suivi des expirations.

Les demandes de contact sont conservées chiffrés. Accès opérateur uniquement : fournir SUPPORT_DATABASE_URL séparément avec un rôle limité à la lecture des demandes et la clé autorisée, puis `node --env-file=../.env src/inbox.js` depuis backend, avec un UUID pour lire une demande. Ne jamais exposer cet outil sur le Web.

Pas de PSP branché, de coordonnées vendeur débloquées, de scan QR réel ni de rapprochement financier automatique. Les fonctions SQL correspondantes ne constituent pas une intégration de paiement. La carte interroge le serveur toutes les 15 secondes sur un onglet visible. Le bouton vert est un formulaire guidé interne, pas une connexion WhatsApp Business.
## Navigation, échanges et Gmail
- [Journal BTP](http://127.0.0.1:3100/journal), [sécurité](http://127.0.0.1:3100/securite) et [politiques](http://127.0.0.1:3100/politiques). Les 21 fiches pédagogiques ne sont pas des annonces commerciales.
- [Messagerie](backend/docs/MESSAGES.md) : fil privé acheteur-vendeur par annonce, mise à jour toutes les huit secondes quand le fil est ouvert. Aucun envoi de messages privés par Gmail.
- La carte regroupe les zones publiées et filtrées, pas les exemples. Le GPS facultatif calcule la distance à vol d’oiseau localement. Le lien externe ouvre Google Maps avec la destination arrondie, sans joindre les coordonnées GPS de départ.
- La documentation SQL initiale est conservée dans [la conception V1](backend/db/v1/CONCEPTION.md). Les règles des deux blocs figurent dans [AGENTS.md](AGENTS.md).
- Gmail : renseigner GMAIL_USER et GMAIL_APP_PASSWORD dans la configuration privée, puis redémarrer. Utiliser un mot de passe d’application Google et non celui du compte. Cette option prime sur le SMTP générique. La connexion Google est distincte : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET, redirection locale http://127.0.0.1:3100/auth/callback. Le bouton apparaît uniquement quand ces deux paramètres sont fournis.

Qemat répond localement sur les sujets couverts par la V1. Il exploite les annonces publiques et le contexte de la discussion, sans service génératif ni stockage des questions. Le contact passe par Qemat, sans formulaire séparé.


## Assistance et publicité
Qemat reste dans un panneau non bloquant. Les demandes confirmées sont chiffrées en base. [Contrat et limites](backend/docs/QEMAT.md). Depuis un terminal privé hors dépôt, l’opérateur habilité peut ajouter --export après la référence dans la commande inbox pour extraire les copies converties dans le répertoire courant. Ne jamais les versionner. La bannière montre cinq illustrations et propose une demande de campagne, sans activation payante automatique.


## Administration
[Console locale](http://127.0.0.1:3100/admin) · [Contrat](backend/docs/ADMIN.md). Créer un compte ordinaire, puis relever sa référence dans Mon compte. Après vérification du titulaire, le propriétaire de la base exécute depuis la racine : `psql -X -v ON_ERROR_STOP=1 -d NOM_BASE -v account=UUID -f backend/db/grant-admin.sql`. Cette attribution révoque les sessions existantes. Se reconnecter, puis ouvrir Mon compte → Administration. Aucun rôle attribué par inscription.

La console permet de suspendre et réactiver les comptes ordinaires, examiner et publier ou refuser les lots en attente, traiter les demandes et diffuser ou retirer le premier visuel publicitaire approuvé. Vérifier les droits et l’absence de données privées avant diffusion. Aucun règlement automatique. Les demandes antérieures à la migration restent classées en assistance. La réponse personnelle relève du support habilité.

## Présenter le code

[Parcours de soutenance : du bouton à PostgreSQL](SOUTENANCE.md) · [Risques OWASP et limites](SECURITY.md)

### 23 décembre 2026 — compte et courriels
GET /api/session ajoute mail (transport configuré, pas forcément disponible) et verified. POST /api/register renvoie mailed ; la session reste utilisable sans confirmation. POST /api/resend {} et /api/verify {code} nécessitent la session. POST /api/forgot {email} répond 202 sans confirmer l’existence du compte ; /api/reset {email,code,password} change le mot de passe, confirme l’adresse et révoque les sessions. Codes à huit chiffres séparés par usage, dix minutes, cinq essais, renvoi après une minute. Les comptes Google seuls utilisent la récupération Google. Une offre nouvelle peut déclencher une alerte au vendeur confirmé après validation, sans reprise automatique en cas de panne.

Configuration privée : compléter les variables Google et Gmail indiquées plus haut dans .env à la racine, puis redémarrer. Ne pas modifier DATA_KEY. Sur une installation déjà migrée jusqu’à 006, appliquer uniquement 007. Recette réelle : connecter un compte Google autorisé, confirmer une adresse de test, vérifier la réception du code de récupération et la fermeture des sessions. Un accord SMTP ne garantit pas la livraison.

### Configuration Windows de Google et Gmail
[Configurer-Google.ps1](Configurer-Google.ps1) ouvre une fenêtre locale avec les quatre champs masqués. Nécessite le Node portable dans .tools/node et les dépendances backend installées. Créer un client OAuth Web avec la redirection exacte http://127.0.0.1:3100/auth/callback. Utiliser uniquement un mot de passe application Gmail. Le formulaire vérifie le transport SMTP sans envoyer de message, puis remplace ces quatre paramètres dans .env. Redémarrer le serveur et tester la connexion Google séparément. Le contrôle de format du client ne valide pas ses identifiants. Aucun changement de contrat HTTP.

### Suivi acheteur et vendeur V1
GET /api/portfolio?side=buy ou sell : session obligatoire, 50 lots récents par rôle, annonces, offres, fils et éventuelle réservation avec devis. Le compte vient de la session. Une nouvelle enchère sur le même lot affiche la session la plus récente. GET /api/locations ajoute estimated_fee en FCFA pour la vente directe. Aucun blocage de lot par message. Réservation commerciale à raccorder après vérification du téléphone vendeur et intégration du paiement avec gestion des expirations.
Recette : 9 tests Node réussis, intégration PostgreSQL temporaire (tiers exclu, offres, discussion directe, frais 3 750 sur 75 000). Affichage vide et rempli vérifié à 375 et 1440 px avec réponses interceptées uniquement dans le navigateur de test.

### Gestion vendeur V1 — migration 008
Mon compte → Mes ventes : modifier le titre, la description, le prix du lot, la quantité et l’unité. Photo, catégorie, lieu et mode restent inchangés. Stock indivisible : retirer si épuisé. Retrait sans suppression ; remise en vente et correction repassent en vérification. Pas de modification après offre ou réservation active.
GET /api/portfolio?side=sell fournit les champs de gestion. POST /api/manage-listing : id, version, status et action retire ou edit ; pour edit ajouter title, description, price, quantity et unit. Session propriétaire obligatoire, 404 hors périmètre, 409 si état ou version périmés. GET /api/listing-history?id=UUID : 50 derniers états, versions et quantités depuis la migration. POST /api/admin : approve et reject exigent la version affichée.

### Téléphone vendeur et budget direct — migration 009
GET /api/session : sms (configuration disponible) et phoneVerified. POST /api/phone/start {phone} puis POST /api/phone/check {code} dans la même session. Mobile camerounais, trois demandes par compte et numéro en dix minutes, cinq essais par défi, dix minutes maximum. Numéro chiffré, jamais publié. Aucun remplacement automatique après confirmation. Défis et quotas en mémoire sur une seule instance ; un redémarrage invalide les demandes. Le statut pending ne prouve pas la livraison.
GET /api/direct-summary?id=UUID : acheteur connecté, vente directe publiée, vendeur actif distinct. Prix, frais à 5 % et total indicatif recalculés en base. Aucune réservation, écriture de paiement ou communication de coordonnées.
Option Twilio Verify inactive sans TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN et TWILIO_VERIFY_SERVICE_SID dans la configuration privée. Avant activation : confirmer le fournisseur, les coûts et la couverture, limiter les destinations et tester avec un mobile autorisé. Aucun prestataire de paiement sélectionné.

### Paiements V1 — option 3, aucun prestataire
GET /api/session → payments.enabled=false, currency=XAF, reason=NO_PROVIDER. Pour une réservation existante seulement, Mes achats → Détail des frais consulte GET /api/payments/quote?reservation=UUID. Réponse : base, amount (frais en XAF), rate (points de base), deadline, state, eligible (conditions de la réservation uniquement), payable=false. Lecture réservée à l’acheteur ; 401 sans session, 404 hors périmètre. Aucun reçu ni saisie Mobile Money.
POST /api/payments/attempts {reservation,key} : deux UUID, aucun montant client. Refus 400 si format invalide, 404 si devis inaccessible, 409 si réservation inéligible, 503 sans prestataire. Aucune écriture financière. La réservation commerciale et les callbacks demeurent fermés.
Recette : neuf tests Node et intégration PostgreSQL temporaire réussis. Base 80 000, frais 4 000, accès vendeur refusé, montants injectés refusés, deux demandes refusées, zéro paiement et zéro droit créé. Contrôle du devis à 375 et 1440 px sur réponses interceptées uniquement en test, aucun champ de paiement. Pas de transaction réelle.
Architecture et conditions de raccordement : [paiements V1](backend/docs/PAYMENTS.md).

### Exploitation V1 — migration 010
GET /api/session : unread, actualisé toutes les 15 s sur page visible. GET /api/notifications : 50 alertes internes, non lues en premier. POST /api/notifications/read {ids} : lecture personnelle.
POST /api/reports {listing,reason,details} : signalement ou litige, description chiffrée, une demande ouverte par membre et lot. GET /api/reports : suivi personnel. GET /api/admin/report?id=UUID : détail réservé à un administrateur non impliqué. POST /api/admin {id,action} : reviewReport, puis resolveReport ou dismissReport. Décision tracée sans retrait ni remboursement automatique.
GET /api/admin : huit indicateurs SQL globaux dont ventes directes publiées, enchères ouvertes, offres cumulées et dossiers ouverts.
Au démarrage puis toutes les minutes, market.close_due_web traite au plus 20 enchères web échues. Sans offre : expiration. Avec offre : réservation du gagnant et devis V1. Résultats internes uniquement ; rappels de frais et envois externes liés à la clôture annulés dans la transaction. Aucun débit, sanction ou déblocage de contact. Le mode sans prestataire est couvert par la migration 011 ci-dessous. Ne pas ouvrir les enchères commerciales.

### Expiration hors paiement — migration 011, recette du 23 décembre 2026
Après la clôture, au démarrage puis toutes les minutes, le serveur en mode NO_PROVIDER traite au maximum 20 réservations web échues. Seuls les lots réservés à version inchangée, vendeur actif, réservation HELD avec devis, sans tentative de paiement ni droit de contact, sont remis en vente. Un verrou occupé reporte le lot au cycle suivant. Les cas en rapprochement restent en attente. Aucun appel au workflow commercial de sanction.
Vente directe : republication. Enchère : nouvelle session liée à la précédente, même durée et mêmes conditions, sans reprendre les offres. GET /api/portfolio expose la réservation EXPIRED et la nouvelle session. GET /api/notifications : EXPIRED_NO_PENALTY pour le bénéficiaire et LOT_REOPENED pour le vendeur. Aucun appel externe ni nouvelle route publique.
Validation PostgreSQL 19 sur bases isolées : 46 tables et 87 FK du socle, 362 attributs conformes, recettes métier et limites, 6 concurrences avec blocages observés. 9 tests Node réussis. Intégration web : échéance future, lot verrouillé, tentative en attente protégée, expiration directe et enchère, relance unique, alerte unique et zéro sanction. Aucune réservation locale échue à la migration.
HTTP 200 sans débordement horizontal à 375 et 1440 px : accueil, sécurité, journal, politiques, accès admin. Catalogue vide réel ; panne 503 et alerte testées par interception navigateur seulement. Services Google, Gmail, SMS et encaissement non validés en conditions réelles. Aucun déploiement.

### Galerie et frontière réseau — migration 012
Administration → Photos de l’accueil : ajouter un JPEG, PNG ou WebP fixe de 3 Mo maximum, renseigner la description, prévisualiser puis publier. Supprimer après confirmation. Chaque emplacement accepte 12 visuels manuels, illustrations initiales comprises. Actualiser le marché pour voir le résultat. Les campagnes Qemat en diffusion se retirent séparément dans Publicités. Supprimer une illustration d’origine la retire du carrousel, pas des articles ni des fichiers partagés. Une photo importée est supprimée de la table.
GET /api/gallery : métadonnées publiques des deux séries. GET /api/visual?id=UUID : image WebP. POST /api/admin/gallery : {action:add,area:hero ou ad,alt,image en base64} ou {action:remove,id}. Session ADMIN active et origine contrôlées ; conversion sans métadonnées, suppression et journalisation transactionnelles. GET /api/tiles/{z}/{x}/{y}.png : fond de carte via serveur, pas de destination personnalisable.

## Préproduction Docker locale — V1
Sous Windows avec Docker Desktop (conteneurs Linux) et Node 24, double-cliquer sur [Preproduction.cmd](Preproduction.cmd). Le lanceur construit les images, attend les services, vérifie le certificat et ouvre Edge ou Chrome dans un profil temporaire. Fermer la fenêtre efface ce profil ; les comptes créés restent dans la base Docker. Aucune autorité installée dans Windows. Le navigateur habituel peut afficher un avertissement : utiliser le lanceur plutôt que désactiver la sécurité TLS.

Depuis la racine :
- Démarrer ou reconstruire : docker compose up --build -d --wait --wait-timeout 120
- Vérifier : docker compose ps ; node deploy/smoke.mjs
- Ouvrir sous Windows : node deploy/preview.mjs
- Arrêter en gardant les données : docker compose stop
- Reprendre sans reconstruire : docker compose up -d --wait

Caddy publie uniquement sur la boucle locale : http://127.0.0.1:8080 redirige vers https://localhost:8443. Le serveur Node non privilégié et PostgreSQL 19 ne publient aucun port. Le proxy écrase l’en-tête de limitation de débit ; ne jamais exposer directement le serveur en mode CONTAINER_PROXY=caddy. Le contrat HTTP reste inchangé. Les cookies sont Secure. Aucun prestataire de paiement ni identifiant externe de développement importé.

Le service keys se termine normalement avec le code 0. Les volumes pgdata, db_private, web_private et tls doivent être conservés ensemble. Ne pas supprimer les volumes : perte des données ou des clés. Les scripts SQL 001 à 012 ne sont exécutés que sur un volume neuf ; une reconstruction ne migre pas une base existante. Aucun compte précréé. Pour un essai d’administration, suivre la procédure d’habilitation V1 sur la base qem_preprod du conteneur db, jamais sur celle du poste. Cette installation locale ne constitue ni une sauvegarde ni un déploiement Internet.
