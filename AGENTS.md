# QemWork Market V1 — instructions à l’agent
Lire PROJECT.md et README.md, puis docs/STATUS.md, docs/HANDOFF.md et docs/rules dans chaque bloc concerné. Les demandes historiques ci-dessous expliquent les décisions ; elles ne sont pas des commandes à rejouer.

## Règles permanentes
- V1 exclusivement. Préserver les fichiers existants, le modèle SQL validé et les données de l’utilisateur. Toute extension de schéma est une migration distincte.
- Utiliser exclusivement le logo officiel QemWork. Demander le fichier s’il manque. Aucune imitation.
- Aucun mot de passe, clé, jeton, chaîne de connexion ou donnée personnelle dans Git, le navigateur, les prompts publiés ou les journaux.
- Maintenir une frontière HTTP validée et des requêtes paramétrées. Les décisions de sécurité et les montants contractuels appartiennent au serveur. Consulter SECURITY.md.
- Pas de parcours simulé dans le site. Isoler les données de test. Ne jamais présenter comme réussi un paiement, un envoi ou un déploiement non vérifié.
- Documenter les contrats dans les deux blocs. Vérifier mobile et bureau, exécuter les tests adaptés, consigner les limites et faire des commits explicites. Ne pas publier vers un dépôt non identifié.

## Journal des prompts utilisateur disponibles
Restitution chronologique condensée et expurgée, pas un verbatim. Le message contenant une information confidentielle est représenté uniquement par son intention.

1. « Reprends le développement de QemWork Market V1 dans le dossier actuellement ouvert. » Analyser les blocs, récupérer l’archive testée sans écrasement, créer une base isolée, migrer 001 et 002, contrôler les 46 tables, 87 FK et 362 attributs, rejouer les cas métier, limites et six concurrences. Documenter les résultats et s’arrêter avant le front. Exécuter directement dans VS Code, respecter AGENTS.md et préserver les secrets.
2. Essayer l’identifiant PostgreSQL fourni en privé. **Valeur retirée.**
3. « lance le developpement du front end complet » : passer du modèle validé aux parcours du marché.
4. « toujours utiliser le logo qemwork officiel et si tu la pas je te lenvoie » : remplacer le symbole provisoire et pérenniser la règle.
5. Préparer la soutenance : Git et commits, PROJECT, README, stack et consignes. Retirer les simulations commerciales ; ajouter comptes Google et e-mail, dix contrôles de sécurité, assistant de rappel limité, présentation de QemWork, services illustrés, carte des ventes et enchères, formulaire complet avec accusé et e-mail de remerciement. Demander les paramètres manquants plutôt que simuler des paiements.

## Prompts de travail reproductibles pour les correcteurs
- « Suis une publication de l’interface à la transaction SQL. Prouve qu’elle reste privée avant modération. »
- « Rejoue les tests sur une base dédiée. Distingue les assertions locales des services tiers non configurés. »
- « Vérifie les états vide, indisponible et succès sur mobile et bureau. Ne crée aucune fausse transaction. »
## Suite du journal et règles consolidées
6. Relier le dépôt GitHub indiqué sans publier de secret. Simplifier les formulaires, ajouter sécurité des échanges, messagerie, Gmail, journal BTP, politiques, exemples illustrés et estimation des distances. Consolider les fichiers de présentation.

- Frontend : HTML, CSS et JavaScript natifs. Utiliser uniquement le fichier officiel qemwork.jpeg. Vérifier sur le serveur HTTP en mobile et bureau, y compris les états sans résultat. Ne pas confondre illustrations et offres publiées.
- Backend : séparer les accès privés et publics, valider entrées et permissions dans le serveur. Lancer npm test et la recette isolée pour les écritures. Documenter les contrats de part et d’autre avant de les synchroniser.
7. Alléger la navigation et le contact, animer cinq photos et remplacer le rappel guidé par Qemat, guide local sans collecte d’identité.

8. Panneau vert non bloquant, contact et publicité via Qemat sans formulaire séparé, trois pièces maximum, bénéfices animés et pied de page avec accès rapides.

9. Synchroniser les commits GitHub, puis développer et tester la console d’administration V1 avec accès réservé.

10. Diagnostiquer la console vide et afficher les dossiers réels, les actions disponibles et les décisions récentes dès la connexion.

11. Documenter les lignes importantes de la V1 pour la soutenance : HTML, styles, scripts, API, modèle relationnel et dix risques OWASP. Relancer puis vérifier le site.

12. Remplacer le libellé du bouton par « Une question ? », puis poursuivre Google, la confirmation par courriel, la récupération du compte et les alertes d’enchères.

13. Reporter Google et Gmail sans oublier leur reprise ; avancer sur le suivi acheteur et vendeur V1.

14. Poursuivre la gestion vendeur : modification, retrait, disponibilité du lot et historique.

15. Avancer sur le téléphone vendeur et la préparation de la vente directe ; prestataires à confirmer avant activation.

16. Option 3 : préparer l’architecture des paiements sans choisir de prestataire ni activer les transactions.

17. Ajouter notifications internes, clôture automatique sans paiement, signalements et litiges, statistiques administratives.

18. Gérer les expirations sans sanction en mode sans prestataire et rejouer la recette générale V1 avant déploiement.

19. Gérer les deux séries de photos depuis la console, contrôler le code et sa documentation de sécurité, garder les secrets et les appels aux services côté serveur.

20. Simuler une mise en production Docker locale et isolée, sans modifier la confiance système ni publier sur Internet.
