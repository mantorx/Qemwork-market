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
