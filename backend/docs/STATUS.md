# État serveur V1
PostgreSQL 19.0 : modèle de référence validé séparément, extensions web appliquées à qem_market_web_v1. Neuf tests node:test réussis. Recette tests/web.integration.mjs sur une base PostgreSQL éphémère avec rôle restreint : contact, rappel, origine, champs, déchiffrement, inscription, session, révocation, connexion, dépôt, modération, photo, zone, auto-enchère et idempotence réussis. Google et SMTP non vérifiés auprès des fournisseurs. PSP et automatisation de clôture non raccordés.

Migration 005 appliquée. Neuf tests automatisés réussis. Échange acheteur-vendeur et refus des tiers contrôlés sur PostgreSQL isolé. Pas de test Gmail ou OAuth externe.

Qemat : confirmation et pièce JPEG vérifiées sur PostgreSQL isolé, quatrième pièce refusée. Conversion de documents synthétiques DOCX et PDF en texte vérifiée, PDF déclaré JPEG rejeté. Pas de garantie antivirus ni de test d’envoi Gmail.

Migration 006 appliquée. Recette isolée : refus 401/403, approbation unique, révocation des sessions, traitement Qemat, audit et affichage/retrait de publicité vérifiés. Aucun compte réel promu.

### 23 décembre 2026 — lecture du code
Annotations de la V1, sans changement de contrat. PostgreSQL 19 : migrations 001/002, recettes métier et limites, six courses avec blocage vérifié, dictionnaire conforme (362 attributs). Neuf tests Node réussis et intégration web sur base temporaire réussie. Aucun paiement externe, envoi Gmail ou OAuth réel attesté par cette recette.

### 23 décembre 2026 — compte et courriels
GET /api/session ajoute mail (transport configuré, pas forcément disponible) et verified. POST /api/register renvoie mailed ; la session reste utilisable sans confirmation. POST /api/resend {} et /api/verify {code} nécessitent la session. POST /api/forgot {email} répond 202 sans confirmer l’existence du compte ; /api/reset {email,code,password} change le mot de passe, confirme l’adresse et révoque les sessions. Codes à huit chiffres séparés par usage, dix minutes, cinq essais, renvoi après une minute. Les comptes Google seuls utilisent la récupération Google. Une offre nouvelle peut déclencher une alerte au vendeur confirmé après validation, sans reprise automatique en cas de panne.
Migration 007 appliquée localement. 9 tests Node réussis et intégration PostgreSQL isolée : redirection Google, refus et état invalide, codes à usage unique, révocation, une seule alerte au rejeu. Transport capturé en mémoire ; ni livraison Gmail ni échange de jeton Google réel vérifiés.
Configuration locale Google : contrôle de fusion en mémoire et construction Windows vérifiés. Authentification SMTP, OAuth et livraison à confirmer avec les paramètres privés.

### Suivi acheteur et vendeur V1
GET /api/portfolio?side=buy ou sell : session obligatoire, 50 lots récents par rôle, annonces, offres, fils et éventuelle réservation avec devis. Le compte vient de la session. Une nouvelle enchère sur le même lot affiche la session la plus récente. GET /api/locations ajoute estimated_fee en FCFA pour la vente directe. Aucun blocage de lot par message. Réservation commerciale à raccorder après vérification du téléphone vendeur et intégration du paiement avec gestion des expirations.
Recette : 9 tests Node réussis, intégration PostgreSQL temporaire (tiers exclu, offres, discussion directe, frais 3 750 sur 75 000). Affichage vide et rempli vérifié à 375 et 1440 px avec réponses interceptées uniquement dans le navigateur de test.

### Gestion vendeur V1 — migration 008
Mon compte → Mes ventes : modifier le titre, la description, le prix du lot, la quantité et l’unité. Photo, catégorie, lieu et mode restent inchangés. Stock indivisible : retirer si épuisé. Retrait sans suppression ; remise en vente et correction repassent en vérification. Pas de modification après offre ou réservation active.
GET /api/portfolio?side=sell fournit les champs de gestion. POST /api/manage-listing : id, version, status et action retire ou edit ; pour edit ajouter title, description, price, quantity et unit. Session propriétaire obligatoire, 404 hors périmètre, 409 si état ou version périmés. GET /api/listing-history?id=UUID : 50 derniers états, versions et quantités depuis la migration. POST /api/admin : approve et reject exigent la version affichée.
Migration 008 appliquée localement. 9 tests Node réussis ; recette PostgreSQL isolée : tiers refusé, versions concurrentes, retrait avec et sans offre, stock, remise et historique. Formulaire et confirmation vérifiés à 375 et 1440 px avec lectures interceptées dans le navigateur de test uniquement.

### Téléphone vendeur et budget direct — migration 009
GET /api/session : sms (configuration disponible) et phoneVerified. POST /api/phone/start {phone} puis POST /api/phone/check {code} dans la même session. Mobile camerounais, trois demandes par compte et numéro en dix minutes, cinq essais par défi, dix minutes maximum. Numéro chiffré, jamais publié. Aucun remplacement automatique après confirmation. Défis et quotas en mémoire sur une seule instance ; un redémarrage invalide les demandes. Le statut pending ne prouve pas la livraison.
GET /api/direct-summary?id=UUID : acheteur connecté, vente directe publiée, vendeur actif distinct. Prix, frais à 5 % et total indicatif recalculés en base. Aucune réservation, écriture de paiement ou communication de coordonnées.
Migration 009 appliquée. 9 tests Node réussis et intégration PostgreSQL isolée : refus intersession, mauvais code, succès et rejeu avec fournisseur de recette, total 78 750 pour 75 000, refus vendeur et lot retiré. Contrôles interface 375/1440 px sur session interceptée, saisie absente sans SMS. Aucun SMS réel, réservation ou paiement testé auprès de tiers.

### Paiements V1 — option 3, aucun prestataire
GET /api/session → payments.enabled=false, currency=XAF, reason=NO_PROVIDER. Pour une réservation existante seulement, Mes achats → Détail des frais consulte GET /api/payments/quote?reservation=UUID. Réponse : base, amount (frais en XAF), rate (points de base), deadline, state, eligible (conditions de la réservation uniquement), payable=false. Lecture réservée à l’acheteur ; 401 sans session, 404 hors périmètre. Aucun reçu ni saisie Mobile Money.
POST /api/payments/attempts {reservation,key} : deux UUID, aucun montant client. Refus 400 si format invalide, 404 si devis inaccessible, 409 si réservation inéligible, 503 sans prestataire. Aucune écriture financière. La réservation commerciale et les callbacks demeurent fermés.
Recette : neuf tests Node et intégration PostgreSQL temporaire réussis. Base 80 000, frais 4 000, accès vendeur refusé, montants injectés refusés, deux demandes refusées, zéro paiement et zéro droit créé. Contrôle du devis à 375 et 1440 px sur réponses interceptées uniquement en test, aucun champ de paiement. Pas de transaction réelle.
