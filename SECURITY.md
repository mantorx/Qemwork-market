# Dix contrôles de sécurité V1
Ce document décrit des mesures concrètes, pas une garantie d’inviolabilité ni une certification OWASP.

1. **Entrées** : schémas Zod stricts, types, énumérations, longueurs, plafonds de corps HTTP. L’assistant n’exécute pas de texte libre comme instruction.
2. **SQL** : valeurs liées par paramètres pg ; tri limité à une liste fermée. Les identifiants de bases de test sont générés par la recette.
3. **Mots de passe** : 12 à 128 caractères, scrypt asynchrone, sel aléatoire individuel, comparaison à durée constante. Aucune conservation du mot de passe brut.
4. **Sessions** : jeton aléatoire de 32 octets, empreinte en base, expiration à 12 h, révocation à la déconnexion, cookies HttpOnly, SameSite=Lax et Secure sur HTTPS.
5. **Origine** : contrôle strict de l’origine des POST JSON ; état OAuth aléatoire de cinq minutes, validation du jeton Google et de l’adresse vérifiée. Aucune fusion automatique par adresse.
6. **Autorisations** : identité tirée de la session et statut actif. Rôle PostgreSQL non administrateur ; approbation séparée, auto-enchère interdite par SQL.
7. **Abus** : quotas en mémoire par adresse réseau, opération et empreinte e-mail. Pour plusieurs instances, prévoir un limiteur partagé et une configuration explicite du proxy.
8. **Navigateur** : rendu textuel, CSP, interdiction d’encadrement, nosniff, réponses privées non mises en cache. Seules les tuiles publiques sont mises en cache et relayées par le serveur.
9. **Données** : AES-256-GCM pour coordonnées et demandes, recherche par HMAC, clé hors base. Carte arrondie à deux décimales. Ne pas publier de coordonnées précises dans la description.
10. **Images et exploitation** : plafond de pixels et d’octets, formats limités, réencodage WebP, revue humaine, erreurs génériques et tests isolés.

Avant ouverture publique : rotation des secrets partagés, coffre de clés et sauvegardes protégées, HTTPS, validation d’adresse locale et récupération de compte, politique de conservation et suppression des demandes, supervision des quotas, revue des droits et audit indépendant. Ne pas partager les écrans de support. Le serveur de paiement devra vérifier les notifications signées du prestataire avant tout déblocage.

## Qemat
Le dialogue reste local sauf demande confirmée. Limites : trois pièces de 2 Mo, validation du contenu, conversion en worker à durée et mémoire JS limitées, sans conservation des originaux. Les données restent chiffrées et ne sont pas publiées. La détection des informations sensibles est partielle. Un worker n’est pas une isolation système ; prévoir analyse antivirus et traitement cloisonné avant exposition publique.

## Console
Rôle ADMIN contrôlé côté serveur à chaque requête. Pas de promotion par API. Les comptes administrateurs ne peuvent pas être suspendus depuis la console. Les décisions et leur journalisation sont transactionnelles. Le premier accès exige une attribution explicite par le propriétaire de la base. Vérifier le titulaire hors application car les adresses locales ne sont pas certifiées.

## Lire les annotations OWASP dans le code

Les contrôles internes ne sont pas la numérotation du [Top 10 OWASP 2025](https://owasp.org/Top10/2025/). Rechercher « OWASP A01 » à « OWASP A10 » dans VS Code. Ce sont des catégories de risques, pas une certification.

| Risque | Exemple à montrer | Limite à expliquer |
|---|---|---|
| A01 Accès non autorisé | [Rôle et participants du fil](backend/src/web.js) | Refaire le contrôle pour chaque nouvelle route. |
| A02 Mauvaise configuration | [Liste des fichiers publics et politique de contenu](backend/src/app.js) | Vérifier aussi le proxy et HTTPS en production. |
| A03 Chaîne d’approvisionnement | [Dépendances de conversion](backend/src/convert.js) et [versions résolues](backend/package-lock.json) | Une version verrouillée peut rester vulnérable. |
| A04 Cryptographie | [scrypt et chiffrement des coordonnées](backend/src/web.js) | Protéger les clés et prévoir leur rotation. |
| A05 Injection | [Valeurs liées et tri autorisé](backend/src/catalog.js) | Les noms et directions SQL ne se traitent pas comme des valeurs. |
| A06 Conception non sûre | [Transitions de modération](backend/src/admin.js) et [verrous](backend/db/v1/002_workflows.sql) | Les quotas locaux ne sont pas partagés entre instances. |
| A07 Authentification | [Session, cookie et identité Google](backend/src/web.js) | Tester le fournisseur réel séparément. |
| A08 Intégrité logicielle et des données | [Contrôle et conversion des fichiers](backend/src/attachments.js) | Convertir ne garantit pas l’absence de contenu malveillant. |
| A09 Journalisation et alertes | [Audit de modération](backend/src/admin.js) | Une trace ne remplace pas une alerte surveillée. |
| A10 Conditions exceptionnelles | [Annulation transactionnelle et erreurs HTTP](backend/src/web.js) | Tester aussi les indisponibilités externes. |

## Revue défensive du 23 décembre 2026

- **Frontière HTTP.** [Routeur](backend/src/app.js) : fichiers publics en liste fermée, CSP connect-src limitée à la même origine, images locales ou data, politique sans référent, interdiction d’encadrement. Les liens documentaires, le trajet Google Maps et la redirection de connexion OAuth sont des navigations explicites, pas des appels API avec clé. Le client OAuth public apparaît dans la redirection, jamais son secret. Aucun service worker ni CDN nécessaire.
- **Prestataires.** [API](backend/src/web.js) : Google côté serveur pour échange et vérification, Gmail/SMTP et [SMS](backend/src/phone.js) côté serveur. Paiement toujours désactivé. [Tuiles](backend/src/tiles.js) : relais HTTPS vers un hôte fixe, indices bornés, pas de redirection ni de cookies transmis. Cache mémoire limité à 32 Mio et 4 096 entrées, 32 chargements simultanés, réponse PNG limitée à 512 000 octets. Vérifier la [politique de tuiles OSM](https://operations.osmfoundation.org/policies/tiles/) et la capacité du fournisseur avant montée en charge.
- **Identité.** scrypt N=32768, r=8, p=3, sel individuel aléatoire de 32 octets, dérivé de 64 octets, comparaison à durée constante et quatre calculs simultanés maximum. Même secret synthétique testé sur deux comptes : sels distincts. Sessions opaques, empreinte en base, cookies HttpOnly, SameSite=Lax et Secure sous HTTPS. Origine HTTP limitée au développement local. Les coordonnées récupérables utilisent AES-GCM, pas le hachage du mot de passe.
- **Données.** Revue des points de sortie réseau, stockage local, requêtes paramétrées, rôle administrateur, limites des pièces jointes, sessions, erreurs et journaux. Les [visuels](backend/src/gallery.js) sont décodés et réencodés, sans nom de fichier utilisateur, avec contrôle du rôle avant lecture puis dans la transaction. La description est publique. Les photos ne sont pas un moyen de stocker des justificatifs privés.
- **Contrôles exécutés.** Vérification syntaxique JS, [tests de frontière](backend/tests/boundary.test.js), 11 tests Node et recette HTTP sur base isolée. Aucun signalement npm audit --omit=dev à cette date. Comparaison exacte des valeurs privées locales sélectionnées avec 141 fichiers suivis ou non ignorés avant documentation : zéro correspondance. Aucun chemin .env, .pem, .key ou client_secret*.json trouvé dans les références Git locales examinées. Ces vérifications par motif ne couvrent pas toutes les formes de secrets.
- **Navigateur.** Accueil, sécurité, journal, politiques et entrée admin à 375 et 1440 px : aucune ressource HTTP externe automatique observée, aucun débordement horizontal. Contrôle du chargement des deux séries et du fond de carte. Galerie admin : synthèse de recette interceptée uniquement dans le navigateur ; autorisations et écritures testées séparément en PostgreSQL.
- **Limites.** Ni certification ni audit indépendant exhaustif. Les contrôles statiques ne prouvent pas tous les chemins dynamiques. Avant production : rotation des secrets précédemment partagés, coffre serveur et droits minimaux, HTTPS effectif, quotas partagés, supervision, sauvegarde et restauration, validation réelle des fournisseurs. Ne jamais remplacer la clé de données sans procédure de rechiffrement et de réindexation.
