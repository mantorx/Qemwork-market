# QemWork Market V1 — dossier de présentation
## Problème
Un artisan a besoin de quelques sacs ou d’un outil pour terminer un chantier. À quelques kilomètres, une entreprise conserve un surplus inutilisé. Les deux parties manquent d’un moyen simple de comparer quantité, état, prix et distance sans publier leurs coordonnées.

## Proposition
QemWork Market relie ces deux publics au Cameroun. La vente directe donne un prix connu ; l’enchère laisse le marché déterminer le montant. Le vendeur et l’acheteur règlent le bien et la remise entre eux. Les frais de 5 % concernent seulement l’accès au contact. Exemple : pour 75 000 FCFA, 3 750 FCFA de frais, pas un acompte sur le bien.

## Démonstration orale en cinq minutes
1. **Besoin (45 s).** Présenter les deux chantiers et montrer les blocs de services. Le logo officiel et les couleurs marine et orange assurent la continuité avec QemWork.
2. **Acheteur (60 s).** Chercher une catégorie, sélectionner une ville, examiner la carte. Cercle marine : direct ; losange orange : enchère. Une carte vide indique l’absence de lots publiés, pas un stock inventé.
3. **Vendeur (60 s).** Montrer l’inscription, le dépôt avec photo et zone de retrait, puis le statut en vérification. Ne pas saisir de mot de passe à l’écran devant le jury.
4. **Relation client (45 s).** Montrer Qemat et la confirmation de contact. Expliquer pourquoi l’accusé en base et le mail sont deux résultats différents.
5. **Architecture et preuves (90 s).** Navigateur → API Node → PostgreSQL. Montrer les commits, les tests et la séparation des données privées. Deux offres concurrentes doivent être arbitrées par la base, pas par l’ordre des clics dans le navigateur.

## Démarche agentique
Les premières consignes séparaient le modèle SQL, le catalogue et les parcours d’interface. Les simulations ont ensuite été retirées à la demande du porteur. Les règles permanentes sont distinctes des demandes historiques. Les réponses API sont documentées des deux côtés et les tests distinguent les capacités du modèle de celles du site.

## Critères et résultats
- Compte e-mail, connexion et déconnexion : vérifiés par HTTP, avec révocation de session.
- Publication : photo réencodée, lot invisible avant approbation, apparition ensuite sur la carte. Une offre du vendeur sur son lot est refusée ; rejouer la même requête ne double pas l’offre.
- Contact et rappel : enregistrement chiffré vérifié. Référence visible après succès. Pas de modèle génératif dans l’assistant : les réponses sont limitées aux sujets documentés.
- Interface : contrôle à 390 et 1366 px, tuiles cartographiques et logo chargés. Images de présentation illustratives, jamais utilisées comme lots clients.
- Limites : voir [exploitation](README.md). Google et SMTP nécessitent leurs identifiants ; aucun prestataire financier n’est configuré. Le site local ne doit pas être présenté comme un service de paiement en production.
## Parcours complémentaires
Les fiches illustrées permettent de comprendre les sept produits de chaque catégorie sans créer de fausses offres. Pour une annonce publiée, la messagerie permet de poser une question au vendeur sans afficher ses coordonnées. La carte ne demande la localisation que sur action explicite. Le journal et les pages sécurité, conditions, confidentialité et IA sont accessibles sans compte.

## Gestion du marché
Les administrateurs vérifient les annonces, gèrent les comptes ordinaires et suivent les dossiers Qemat et publicitaires. Un historique permet de retracer les décisions. L’affichage éditorial d’un visuel ne vaut pas preuve de paiement.
