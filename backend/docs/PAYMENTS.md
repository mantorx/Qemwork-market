# Paiements V1 : séparation des responsabilités

[Routeur](../src/web.js) → [service de paiement](../src/payments.js) → devis PostgreSQL en lecture seule. La session identifie le payeur. Une estimation de vente directe n’est jamais un devis contractuel. Seuls les frais de mise en relation sont concernés, pas le prix du produit. Le sponsoring suit un circuit distinct.

## État livré
Aucun adaptateur réseau, aucun secret marchand, aucun bouton de débit. Le service refuse systématiquement la collecte ; aucune variable ne suffit à l’activer. Les droits SQL ne sont pas élargis. Voir [contrat et recette](STATUS.md).

## Raccordement futur, non activé
1. Après choix du prestataire, faire vérifier à nouveau les conditions sous verrou par create_fee_attempt dans [les workflows](../db/v1/002_workflows.sql). Restreindre les permissions par migration dédiée. Le prestataire est choisi côté serveur.
2. En transaction, enregistrer la tentative et le travail à transmettre. Après validation SQL, envoyer au fournisseur la référence unique de tentative, les frais exacts du devis et XAF. Réutiliser la référence au rejeu. Ne pas maintenir un verrou SQL pendant un appel réseau.
3. En cas de délai réseau, consulter le statut côté prestataire avant toute nouvelle demande. Une redirection navigateur ou une capture d’écran ne vaut jamais encaissement.
4. Authentifier la notification selon le contrat du fournisseur, vérifier compte marchand et référence, dédupliquer par fournisseur et identifiant événement. Rapprocher montant, devise et instant effectif auprès du fournisseur. Seule la preuve vérifiée peut alimenter webhook_events et confirm_fee_payment. Traiter les écarts et retards sans attribution manuelle du droit.
5. Raccorder expire_reservation et la réconciliation avant ouverture des réservations. Tester en environnement marchand isolé les doublons, refus, délais, remboursements et courses avec expiration. Vérifier la supervision et la confidentialité des journaux avant tout trafic réel.