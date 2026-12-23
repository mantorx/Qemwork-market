# État client V1
Catalogue, carte Leaflet, compte, dépôt avec photo et zone approximative, enchères, activité, formulaire et rappel guidé. Pas de paiement simulé. Le bouton Google dépend de la configuration serveur. Contrôles sur navigateur à 390 et 1366 px : pas de débordement horizontal, tuiles et logo chargés, catalogue vide, ouverture du rappel et de la connexion. Les parcours soumis ont été testés par HTTP dans une base de test, pas par un paiement réel.

Journal, sécurité et politiques vérifiés à 390 et 1366 px. Trois groupes de sept fiches illustrées, inscription sans téléphone. GPS réel non testé.

Qemat remplace le parcours de rappel dans l’interface. Contrôles à 390 et 1366 px : menu, cinq images, changement automatique et manuel, formulaire compact, questions de frais, recherche de lot et refus hors périmètre. Aucun appel de messagerie privée pour répondre.

Qemat non modal : réduction, effacement et demande explicite. À 390 et 1366 px, défilement possible panneau ouvert ; contrôle de la publicité jusqu’à l’annulation sans envoi réel. Le formulaire indépendant est retiré.

Console /admin : cinq rubriques testées sur base isolée à 390 et 1366 px, contrôle du visuel et du refus hors session. Accès depuis le profil administrateur.

Accueil administrateur : quatre sections, consultation Qemat et reconnexion contrôlées sur le serveur HTTP ; affichage à 390 et 1366 px sans débordement.

### 23 décembre 2026 — lecture du code
Commentaires et mise en forme, sans changement de contrat. Accueil HTTP rechargé à 390 et 1440 px : pied de page présent, cinq scripts déclarés, pas de débordement horizontal du corps. Contrôle de structure, pas de recette visuelle exhaustive.

### 23 décembre 2026 — compte et courriels
GET /api/session ajoute mail (transport configuré, pas forcément disponible) et verified. POST /api/register renvoie mailed ; la session reste utilisable sans confirmation. POST /api/resend {} et /api/verify {code} nécessitent la session. POST /api/forgot {email} répond 202 sans confirmer l’existence du compte ; /api/reset {email,code,password} change le mot de passe, confirme l’adresse et révoque les sessions. Codes à huit chiffres séparés par usage, dix minutes, cinq essais, renvoi après une minute. Les comptes Google seuls utilisent la récupération Google. Une offre nouvelle peut déclencher une alerte au vendeur confirmé après validation, sans reprise automatique en cas de panne.
Contrôle sur HTTP à 375 et 1440 px : récupération indisponible sans transport, message lisible sans débordement horizontal.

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

### Exploitation V1 — migration 010
GET /api/session : unread, actualisé toutes les 15 s sur page visible. GET /api/notifications : 50 alertes internes, non lues en premier. POST /api/notifications/read {ids} : lecture personnelle.
POST /api/reports {listing,reason,details} : signalement ou litige, description chiffrée, une demande ouverte par membre et lot. GET /api/reports : suivi personnel. GET /api/admin/report?id=UUID : détail réservé à un administrateur non impliqué. POST /api/admin {id,action} : reviewReport, puis resolveReport ou dismissReport. Décision tracée sans retrait ni remboursement automatique.
GET /api/admin : huit indicateurs SQL globaux dont ventes directes publiées, enchères ouvertes, offres cumulées et dossiers ouverts.
Au démarrage puis toutes les minutes, market.close_due_web traite au plus 20 enchères web échues. Sans offre : expiration. Avec offre : réservation du gagnant et devis V1. Résultats internes uniquement ; rappels de frais et envois externes liés à la clôture annulés dans la transaction. Aucun débit, sanction ou déblocage de contact. Le mode sans prestataire est couvert par la migration 011 ci-dessous. Ne pas ouvrir les enchères commerciales.
Migration locale appliquée, zéro enchère échue au démarrage. 9 tests Node réussis ; intégration sur PostgreSQL temporaire : compteur privé, dossier et décisions, statistiques, clôtures avec et sans offre, rejeu, absence de paiement et de rappels actifs. Contrôles sur HTTP à 375 et 1440 px avec réponses interceptées : cloche, huit indicateurs et détail de litige. Aucun envoi externe vérifié.

### Expiration hors paiement — migration 011, recette du 23 décembre 2026
Après la clôture, au démarrage puis toutes les minutes, le serveur en mode NO_PROVIDER traite au maximum 20 réservations web échues. Seuls les lots réservés à version inchangée, vendeur actif, réservation HELD avec devis, sans tentative de paiement ni droit de contact, sont remis en vente. Un verrou occupé reporte le lot au cycle suivant. Les cas en rapprochement restent en attente. Aucun appel au workflow commercial de sanction.
Vente directe : republication. Enchère : nouvelle session liée à la précédente, même durée et mêmes conditions, sans reprendre les offres. GET /api/portfolio expose la réservation EXPIRED et la nouvelle session. GET /api/notifications : EXPIRED_NO_PENALTY pour le bénéficiaire et LOT_REOPENED pour le vendeur. Aucun appel externe ni nouvelle route publique.
Validation PostgreSQL 19 sur bases isolées : 46 tables et 87 FK du socle, 362 attributs conformes, recettes métier et limites, 6 concurrences avec blocages observés. 9 tests Node réussis. Intégration web : échéance future, lot verrouillé, tentative en attente protégée, expiration directe et enchère, relance unique, alerte unique et zéro sanction. Aucune réservation locale échue à la migration.
HTTP 200 sans débordement horizontal à 375 et 1440 px : accueil, sécurité, journal, politiques, accès admin. Catalogue vide réel ; panne 503 et alerte testées par interception navigateur seulement. Services Google, Gmail, SMS et encaissement non validés en conditions réelles. Aucun déploiement.

### Galerie et frontière réseau — migration 012
Administration → Photos de l’accueil : ajouter un JPEG, PNG ou WebP fixe de 3 Mo maximum, renseigner la description, prévisualiser puis publier. Supprimer après confirmation. Chaque emplacement accepte 12 visuels manuels, illustrations initiales comprises. Actualiser le marché pour voir le résultat. Les campagnes Qemat en diffusion se retirent séparément dans Publicités. Supprimer une illustration d’origine la retire du carrousel, pas des articles ni des fichiers partagés. Une photo importée est supprimée de la table.
GET /api/gallery : métadonnées publiques des deux séries. GET /api/visual?id=UUID : image WebP. POST /api/admin/gallery : {action:add,area:hero ou ad,alt,image en base64} ou {action:remove,id}. Session ADMIN active et origine contrôlées ; conversion sans métadonnées, suppression et journalisation transactionnelles. GET /api/tiles/{z}/{x}/{y}.png : fond de carte via serveur, pas de destination personnalisable.
Migration 012 appliquée. 11 tests Node réussis et intégration PostgreSQL éphémère, ajout et retrait des deux séries compris. Vérification navigateur de la galerie avec synthèse admin interceptée et images locales réelles. Voir SECURITY.md pour les limites.

### Préproduction Docker du 23 décembre 2026
Même API via https://localhost:8443, redirection 308 depuis 8080, TLS 1.3 vérifié avec la CA locale Caddy. Deux démarrages validés ; PostgreSQL 19.0 indépendant, 54 tables avec extensions, 10 visuels et zéro compte initial. Node non root. Contrôle HTTPS des pages, santé, galerie, refus admin anonyme et fichier privé, paiement inactif. Edge isolé à 375 et 1440 px : deux séries de cinq images, tuiles, ouverture de connexion, sans erreur JavaScript ni débordement. 11 tests Node et recette PostgreSQL éphémère exécutés séparément sur le poste. Pas de mise en ligne. Procédure dans le README racine.
