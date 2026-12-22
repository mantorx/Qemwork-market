# QemWork Market V1.0 — Conception des données
22 décembre 2026 • Dossier de travail pour le premier lancement uniquement.

## 1. Périmètre du modèle
Source : référentiel V1, cahier des charges, architecture, politiques, sécurité/IA et roadmap V1.
Ce dossier réalise le passage du pré-modèle à une proposition concrète MCD → MLD → MPD.
Il ne constitue pas un déploiement, une validation juridique ou une implémentation complète de l'application.

Le vendeur publie un lot unique. L'acheteur peut accéder au contact au prix affiché ou après avoir gagné l'enchère.
Les frais du service = 5 % de la base XAF figée ; le prix du produit est distinct, payé en dehors de QemWork.
Les campagnes sponsorisées sont le seul autre service payant. Aucun portefeuille, séquestre, paiement marchand, versement au vendeur,
commande logistique, assurance ou garantie de vente.

## 2. Livrables
- **MCD** : quatre vues conceptuelles dans `diagrammes/` (PNG et sources Graphviz DOT) ; chaque lien indique `cardinalité source | association | cardinalité cible`. Une flèche est un sens de lecture, pas une dépendance physique. Exemple : Compte 0,N | publie | 1,1 Annonce. Les diagrammes omettent les liens techniques redondants, et le MLD les reprend exhaustivement. La relation de participation suit la sémantique métier ; certains minimums à 1 (devis et remise en attente) sont garantis par les fonctions transactionnelles plutôt que par une FK inverse. Outbox est un journal polymorphe (identifiant d'agrégat), sans FK directe.
- **MLD** : `MLD_V1.md`, tables, types, PK, FK, uniques, contraintes de ligne, 5 domaines.
- **Dictionnaire** : `dictionnaire.csv`, UTF-8 BOM, séparateur point-virgule, directement importable dans Excel.
- **MPD** : `001_schema.sql` (schémas, domaines, tables, index, vue publique) et `002_workflows.sql` (fonctions et triggers métier, vues d'économie).
- **Recette** : `tests/recette.sql`, `tests/cas_limites.sql`, runner concurrent `tests/run_postgresql.cjs` et journal réel de validation. `generate_models.py` vérifie statiquement les PK/FK et régénère les documents.
- **Environnement** : compose.yaml et .env.example, pour une nouvelle base locale isolée.

## 3. MCD — règles essentielles et cardinalités
| Relation | Cardinalités métier | Invariant |
|---|---|---|
| Compte – Annonce | 0,N / 1,1 | Un vendeur par lot. Un même compte peut aussi acheter. |
| Annonce – Enchère | 0,N / 1,1 | Historique des sessions ; au maximum une vivante. |
| Enchère – Offre | 0,N / 1,1 | Offres immuables, ordre déterministe, auto-enchère interdite. |
| Annonce – Réservation | 0,N / 1,1 | Historique, au plus une réservation HELD/RECONCILING/CONTACT_UNLOCKED. |
| Enchère/Offre – Réservation | 0,1 / 0,1 | Exclusivement obligatoires en mode AUCTION ; montants et acheteur liés à l'offre gagnante. |
| Réservation – Devis – Paiement | 1,1 puis 0,N | Devis unique figé, plusieurs tentatives possibles, une seule en attente. |
| Paiement – Droit contact / Droit pub | 0,1 / 1,1 | Exclusivité métier : le paiement référence un devis OU une campagne, jamais les deux. |
| Réservation – Droit contact | 0,1 / 1,1 | Seul le bénéficiaire du droit confirmé peut récupérer le contact privé. |
| Droit – Remise | 1,1 / 1,1 | Dossier de remise en attente créé avec le droit ; sa confirmation est facultative. |
| Remise – QR | 0,N / 1,1 | Un jeton courant, hash seul, régénération révoque le précédent, consommation atomique. |
| Remise – Déclaration coûts | 0,1 / 1,1 | Renseignée par l'acheteur, facultative, sans preuve de paiement externe. |
| Annonce – Source / Estimation | 0,N / 1,1 | Les observations sont sourcées et reliées par estimate_evidence ; référence figée au niveau réservation. |
| Compte – Sanction | 0,N / 1,1 | Restriction 72 h pour impayé d'enchère confirmé ; recours distinct. |

## 4. Transactions et états
### Accès direct
PUBLISHED → RESERVED (15 min proposées) → CONTACT_UNLOCKED → HANDOVER_DECLARED.
`reserve_direct` contrôle version, mode, disponibilité, acheteur distinct, vendeur actif et téléphone vérifié.
Le devis est calculé dans PostgreSQL, en entier, avec la formule (base × 500 + 5 000) / 10 000 (division entière).
Pour 100 000 XAF, QemWork encaisse exactement 5 000 XAF. Le dernier prix de vente externe n'entraîne aucun recalcul.
Le retour navigateur ne débloque rien. `create_fee_attempt` réserve une tentative de service ; l'adaptateur PSP enregistre la référence.
Réservation échouée/abandonnée : `expire_reservation` rend le lot disponible après vérification définitive, sans sanction directe.

### Enchères
Enchère OPEN → WINNER_RESERVED → FEE_PAID ou EXPIRED ; sans offre → CLOSED_NO_BID.
`place_bid` verrouille annonce, enchère et compte enchérisseur, vérifie acceptation des règles, sanction, seuil et échéance.
`close_auction` clôture atomiquement, choisit la meilleure offre (ordre montant DESC, horodatage ASC, id ASC),
crée réservation et devis, notifie les utilisateurs, programme les rappels. Clôture sans offre : lot EXPIRED, remise en vente par vendeur.
T0 = fin programmée de l'enchère ; délais absolus calculés en UTC.

| Échéance | Effet attendu |
|---|---|
| T0 | Gagnant notifié ; priorité temporaire |
| T+2, 8, 14, 20, 26, 32, 38, 44 h | Rappel frais si encore impayés |
| T+48 h | Après réconciliation PSP certaine, expirer et republier le lot ; nouvelle session d'enchère |
| T+48 → T+120 h | Suspension d'enchères 72 h, sauf réconciliation/recours |
| Paiement avant échéance | Droit unique, plus de rappels de frais |
| 24 h après droit créé, sans déclaration | Un rappel par canal autorisé, aucune sanction |

**Rétention et incidents** : les workers doivent dédupliquer leurs tâches, revérifier l'état sous verrou immédiatement avant émission, annuler les rappels périmés et ne pas envoyer de rattrapage massif. Si incident PSP, aucun impayé présumé et aucun rappel/sanction abusif ; conserver RECONCILING jusqu'à résolution.
Si paiement reçu après expiration : aucun droit reconstitué ; dossier de remboursement/réconciliation ; si preuve d'un paiement réellement effectué à temps et annulé à tort, révocation de la sanction. La décision sur le droit et le remboursement est tracée.
Les timestamps sont en UTC, affichage local côté application.

### Remise
Le serveur crée une remise AWAITING lors de l'acquittement du droit. `issue_qr` reçoit le hash SHA-256 d'un jeton opaque
généré par CSPRNG dans le backend, et révoque toute version antérieure. Le vendeur authentifié voit le jeton brut seulement à l'affichage.
`confirm_qr` est appelée uniquement après confirmation explicite de l'acheteur authentifié ; le jeton consommé ne peut être rejoué.
Aucun QR ne certifie l'état, le paiement du produit ou son acquisition juridique.
`reopen_after_external_failure` offre une transaction support autorisée de réouverture après échec externe,
avec révocation, trace et notification à implémenter par le backend ; aucune restitution automatique du prix du bien.

### Sponsoring
`create_ad_attempt` après modération et approbation, montant du service distinct, `confirm_fee_payment` crée le droit publicitaire.
Un worker active les campagnes payées à l'heure prévue ; l'affichage exige simultanément un droit non révoqué, une campagne ACTIVE,
la période active et une annonce publiable. Les impressions sont mesurées séparément.
La première V1 autorise la sponsorisation de ses propres annonces ; tarifs et durée à fixer.

### Market Intelligence
Observations du prix neuf avec source autorisée, date, catégorie, ville, attributs et quantité/unité ; références rejetées/non comparables exclues.
Le pipeline calcule la référence du **lot complet** sur unité équivalente, conserve les justificatifs et ne présente rien si insuffisant.
A la création de réservation, la dernière référence de la version courante est liée à celle-ci.
`potential_savings` = référence − prix proposé − frais (coûts externes inconnus non inclus).
`declared_savings` = référence − prix externe déclaré − frais réellement confirmés − coûts déclarés.
La seconde vue n'affiche aucun résultat lorsque les coûts/prix sont incomplets ou le paiement remboursé.
Les économies sont indicatives/déclaratives. Exemple fictif : 480 000 − 300 000 − 15 000 − 10 000 = 155 000 XAF.

## 5. Sécurité et limites de l'implémentation
Les schémas sont privés par défaut, aucune permission accordée à PUBLIC. La migration est conçue pour être exécutée
sur une base neuve par un rôle de migration, pas par l'identité de service de production.
Le propriétaire de base local n'est PAS le modèle RBAC de production.
L'application (Fastify) sera seule habilitée à appeler les fonctions, via rôles de service restreints explicitement provisionnés.
Tous les paramètres d'identité proviennent de la session authentifiée, jamais d'un identifiant acheteur/vendeur librement fourni par le client.
N'accorder au frontend ni SQL ni accès direct à une table. Créer une séparation effective des permissions API, worker, support et paiement.
La récupération du contact exige contrôle du bénéficiaire, droit non révoqué, accès autorisé au service, déchiffrement serveur et no-store ; ne jamais logguer le numéro.
Le chiffrement AEAD, HMAC de recherche, secrets, OTP/MFA, anti-abus, validation de signature/reference PSP, stockage et CDN privés sont à implémenter par le backend.
`webhook_events` ne doit contenir que des événements authentifiés avec hash et référence contrôlés ; la fonction ne vérifie pas elle-même une signature PSP.
Toute écriture d'identifiants de campagne, média, revue, coût déclaré ou sanction manuelle exige contrôle d'objet, contexte et autorisations.
Le workers PSP doit garder le même ordre de verrouillage que les fonctions (annonce → enchère/réservation → paiement/droit → remise/token).
Les clés uniques et FK ne remplacent pas les règles métier inter-tables et contrôles d'accès. Les actions support et paiements de remboursement restent à intégrer.
Les triggers d'immuabilité ne sont pas une preuve anti-altération face au propriétaire PostgreSQL ; procédures de conservation/purge contrôlées
à définir avec la réglementation et les exigences d'audit. Le propriétaire/migration peut effectuer ces opérations approuvées.
Les filtres d'annonces, commentaires et médias publics doivent empêcher les fuites de contact avant validation.
Les vidéos restent dans un stockage objet ; PostgreSQL enregistre métadonnées et objets, jamais les fichiers lourds.

## 6. Arbitrages techniques proposés (validation avant ouverture)
- PostgreSQL 15+ ; schémas market et market_private ; UUID, XAF entiers plafonnés à 10^12, quantité décimale, UTC, index partiels.
- Arrondi commercial, devis direct valable 15 min ; prix infime générant des frais de 0 bloqué en attente d'arbitrage réel du tarif minimum.
- La confirmation PSP à l'échéance exacte est considérée tardive (intervalle de validité semi-ouvert). A confirmer.
- A l'expiration certaine de l'enchère, nouvelle session automatique sous nouvel UUID, prix de départ et incrément identiques, même durée que l'enchère précédente. Aucun report des offres. Sans offre, l'annonce expire plutôt qu'une boucle infinie de relance. Après échec post-contact, le vendeur reparamètre une session ; on ne promet pas de vente.
- QR : expiration configurable, au plus 24 h par jeton (hypothèse technique), régénération possible ; ce n'est pas le délai de remise.
- La sponsorisation est réservée au propriétaire de l'annonce ; montant/période connus à l'avance.
- Les remboursements, devis zéro, tarifs publicitaires, validation par PSP, délais de rétention, vérification vendeurs, contrats et légalité restent à arbitrer.
- Un changement de mode sur un lot ayant un historique protégé nécessite une nouvelle annonce ; on ne réécrit pas les données de l'ancien mode.

## 7. Mise en route sur machine de développement (Docker / WSL)
Ouvrir le dossier extrait dans VS Code. Docker Desktop avec moteur local et Compose doivent être disponibles.
Ne pas lancer ce projet dans un volume de production.
1. Copier .env.example en .env, remplacer la valeur par un mot de passe local aléatoire (ne jamais commiter .env).
2. Depuis le répertoire extrait, lancer :
```bash
docker compose up -d
docker compose ps
docker compose logs postgres
```
3. Attendre le statut healthy et l'initialisation des deux migrations, puis lancer la recette :
```bash
docker compose exec -T postgres psql -U qemwork_dev -d qemwork_market_v1 -v ON_ERROR_STOP=1 -f /tests/recette.sql
```
4. Inspection interactive :
```bash
docker compose exec postgres psql -U qemwork_dev -d qemwork_market_v1
```
Dans psql : `\dt market.*`, `\dt market_private.*`, `\df market.*`.
Le port hôte est 5433 sur 127.0.0.1. Pour VS Code/pgAdmin, créer une connexion locale avec le mot de passe .env.
Attention : le point d'entrée de PostgreSQL n'exécute les scripts d'initialisation que pour un volume neuf. Sur une base existante,
prévoir des migrations versionnées ; ne pas effacer de volume. Aucune commande destructrice incluse.
Alternative : avec PostgreSQL déjà installé, créer une base **de test vide** puis exécuter les scripts dans leur ordre via psql -v ON_ERROR_STOP=1.

## 8. Recette et statut de vérification — PostgreSQL 15.20
**Exécuté le 22 décembre 2026** sur un vrai serveur PostgreSQL 15.20 natif, avec connexions TCP locales et des bases jetables, sans Docker ni données réelles.

- Les deux migrations sont exécutées avec succès sur une base neuve. Le catalogue PostgreSQL confirme 46 tables et 87 clés étrangères.
- Recette principale corrigée : le résultat de la confirmation de paiement publicitaire est affecté à une variable **avant** de vérifier les écritures. L'évaluation d'une sous-requête dans la même expression pouvait précéder la fonction qui écrit. Même séparation pour la réconciliation. Aucun changement de schéma ni de règle métier.
- `tests/recette.sql` : direct, 5 %, idempotence, réservation unique, payeur invalide, callback, QR tiers/rejeu, rappel, incrément, auto-enchère, gel des conditions, gagnant, huit rappels, PSP incertain, suspension, nouvelle session, paiement tardif, sponsoring. **Réussite.**
- `tests/cas_limites.sql` : montant/devise non conforme, instantané de prix et unité, replay PSP, QR régénéré/expiré, réouverture réservée au support et audit, expiration directe sans sanction, enchère sans offre, révocation de sanction en cas de preuve tardive de paiement à temps. **Réussite.**
- `tests/run_postgresql.cjs` : exécute les migrations et les deux recettes SQL, vérifie le catalogue et les ACL PUBLIC (schémas, tables, vues et fonctions), puis six tests concurrents sur des connexions PostgreSQL distinctes. Les blocages ont été observés via pg_blocking_pids : R1 réservation unique, R2 confirmations PSP, R3 scans QR, R4 offres simultanées, R5 paiement avant expiration traitée, R6 expiration avant preuve PSP. **6/6 réussis.**
- Les deux recettes SQL sont annulées avec ROLLBACK. 0 utilisateur fictif subsiste après ces recettes. Le runner efface uniquement la nouvelle base de recette qu'il a créée ; ne jamais l'exécuter sur un serveur de production.
- Preuve d'exécution : `tests/journal_validation_postgresql.txt`.
- **Limites** : les PSP, l'authentification de leurs webhooks, l'API Fastify/PostgREST, l'envoi réel des notifications, le CDN, les permissions applicatives, la sécurité de bout en bout, le vrai remboursement PSP, les performances, le test de charge et la restauration des sauvegardes n'ont pas été validés. Les événements PSP sont fictifs. L'absence d'ACL PUBLIC ne remplace pas un audit de sécurité. Aucun lancement en production.

### Reproduire la recette complète avec Node.js et le Docker de développement
Sur la machine de développement, démarrer PostgreSQL comme décrit au §7. Dans le dossier extrait, sous WSL/Bash :

```bash
npm install --no-save pg@8
export PGHOST=127.0.0.1 PGPORT=5433 PGUSER=qemwork_dev PGDATABASE=postgres
read -rsp 'Mot de passe PostgreSQL local : ' PGPASSWORD; echo
export PGPASSWORD
QEMWORK_TEST_ONLY=1 node tests/run_postgresql.cjs
unset PGPASSWORD
```

Le rôle local utilisé doit disposer de CREATE DATABASE. Le runner ouvre une base de nom unique sur l'instance de test, réalise les vérifications, ferme ses connexions, puis supprime cette seule base. Le serveur et les autres bases ne sont pas modifiés. On peut aussi exécuter `tests/cas_limites.sql` seul via psql après les migrations.

## 9. Prochaine étape — fondations V1
1. Migrations et recette SQL validées sur PostgreSQL 15.20 ; reproduire sur l’environnement de développement de l’équipe.
2. Ajuster les arbitrages, figer le schéma validé et les migrations Git.
3. Démarrer l'API Fastify TypeScript : authentification/RBAC, catégories, annonces et médias.
4. Mettre en place le parcours vertical direct en PSP sandbox, puis enchères, social, IA et publicité dans le périmètre V1.
