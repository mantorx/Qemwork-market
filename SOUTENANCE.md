# QemWork Market V1 — démonstration en cinq minutes

**Question de départ : si un vendeur dépose un lot, pourquoi un acheteur ne le voit-il pas immédiatement ?** Suivre une seule annonce permet d’expliquer les trois couches du projet sans réciter les fichiers.

## 1. Montrer la page (une minute)

Ouvrir [le head](frontend/index.html#L4). Le navigateur décode le français en UTF-8. Le viewport adapte la largeur au téléphone. Les liens stylesheet chargent [la présentation](frontend/styles.css) et la carte. Les scripts avec defer se téléchargent pendant la lecture du document et s’exécutent dans l’ordre après son analyse. Ainsi les boutons existent quand JavaScript leur associe des actions.

Ne pas confondre head et [header](frontend/index.html#L29) : le second est visible dans le body. Montrer la navigation, le contenu principal puis [le footer](frontend/index.html#L240). HTML structure, CSS présente, JavaScript réagit. Les séparer permet de modifier la disposition mobile sans toucher aux règles de vente.

## 2. Suivre une demande (deux minutes)

1. Dans [le navigateur](frontend/app.js), chercher « publish ». Montrer les champs lus et la requête dans l’onglet Réseau, sans ouvrir cookies ni données personnelles. Le navigateur propose des valeurs, il ne choisit pas le vendeur.
2. Dans [le serveur HTTP](backend/src/app.js), distinguer les fichiers publics des requêtes API. Suivre [POST /api/publish](backend/src/web.js#L520) jusqu’à [l’insertion](backend/src/web.js#L537). Les marqueurs $1, $2… désignent les valeurs envoyées séparément du texte SQL. Le compte vient de la session.
3. Dans [la table des annonces](backend/db/v1/001_schema.sql#L65), montrer la clé primaire qui identifie le lot et les clés étrangères qui le relient aux autres tables. Exemple : une ville peut servir à plusieurs annonces. La stocker une fois évite de répéter son nom. Les 46 tables, 87 clés étrangères et 362 attributs décrivent le socle, pas le total après extensions web.
4. Montrer [la décision de modération](backend/src/admin.js#L64). Le vendeur ne peut pas approuver son propre lot. Le [catalogue](backend/src/catalog.js) lit la vue public_listings, pas la table complète. La demande peut donc être enregistrée sans être publique.
5. Retour à [la lecture des pages](frontend/app.js#L376). Distinguer une liste vide, qui est une réponse valide, d’une panne de l’API. Ne pas publier de lot réel pour la démonstration : [la recette isolée](backend/tests/web.integration.mjs) exerce ce parcours.

## 3. Expliquer une course entre deux acheteurs (une minute)

Ouvrir [place_bid](backend/db/v1/002_workflows.sql#L42). Deux écrans peuvent afficher le même prix. Si deux offres arrivent ensemble, la seconde transaction attend le verrou puis vérifie le nouveau seuil. Elle peut donc être refusée même si elle semblait recevable à l’écran. Un double envoi de la même demande est un autre problème : la clé d’idempotence permet de reconnaître une répétition.

Dans [la recette concurrente](backend/db/v1/tests/run_postgresql.cjs), chercher pg_blocking_pids. Une connexion observe le blocage des autres : ce n’est pas simplement deux appels successifs. Le scénario R4 vérifie le recalcul du seuil.

## 4. Répondre aux questions de sécurité (une minute)

- **Masquer le bouton administrateur suffit-il ?** Non. Un client peut appeler l’API directement. Le serveur vérifie le rôle puis les droits sur la cible.
- **Pourquoi hacher un mot de passe et chiffrer un contact ?** On compare une empreinte pour authentifier ; il faut pouvoir relire le contact pour répondre. Les deux besoins sont différents.
- **Que se passe-t-il si la deuxième écriture échoue ?** Dans une transaction, ROLLBACK annule aussi la première. Cela n’annule pas un e-mail déjà envoyé à l’extérieur.
- **Le site est-il certifié ?** Non. Présenter [les dix risques et leurs limites](SECURITY.md), puis les tests. Les tests locaux ne prouvent ni un débit bancaire réel, ni la livraison Gmail, ni une connexion Google en production.
