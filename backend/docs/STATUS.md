# État serveur V1
PostgreSQL 19.0 : modèle de référence validé séparément, extensions web appliquées à qem_market_web_v1. Neuf tests node:test réussis. Recette tests/web.integration.mjs sur une base PostgreSQL éphémère avec rôle restreint : contact, rappel, origine, champs, déchiffrement, inscription, session, révocation, connexion, dépôt, modération, photo, zone, auto-enchère et idempotence réussis. Google et SMTP non vérifiés auprès des fournisseurs. PSP et automatisation de clôture non raccordés.

Migration 005 appliquée. Neuf tests automatisés réussis. Échange acheteur-vendeur et refus des tiers contrôlés sur PostgreSQL isolé. Pas de test Gmail ou OAuth externe.

Qemat : confirmation et pièce JPEG vérifiées sur PostgreSQL isolé, quatrième pièce refusée. Conversion de documents synthétiques DOCX et PDF en texte vérifiée, PDF déclaré JPEG rejeté. Pas de garantie antivirus ni de test d’envoi Gmail.

Migration 006 appliquée. Recette isolée : refus 401/403, approbation unique, révocation des sessions, traitement Qemat, audit et affichage/retrait de publicité vérifiés. Aucun compte réel promu.
