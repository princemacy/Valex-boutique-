# VAlex — partenariat vendeur / influenceur et portefeuille

## Décisions validées
- Le vendeur initie l'invitation depuis son compte VAlex et choisit la boutique concernée.
- L'invitation est envoyée à l'adresse e-mail du partenaire; aucun numéro de téléphone, numéro MonCash ou NatCash n'est demandé.
- Le partenaire ouvre le lien, se connecte/crée son compte, confirme l'e-mail, consulte les conditions, accepte ou refuse.
- Commission contractuelle obligatoire : 5 % (500 points de base) des ventes admissibles.
- Durée initiale : 365 jours à partir de l'activation; renouvellement explicite par le vendeur.
- Les permissions sont liées à chaque boutique. Le vendeur peut les réduire ou révoquer l'accès à tout moment.
- La révocation coupe immédiatement les permissions, sans effacer les commissions déjà acquises et les droits de commission post-révocation définis par le contrat.
- Les commissions sont créditées au portefeuille VAlex du partenaire; le parcours ne doit pas exiger de coordonnées de paiement externes.
- Le partenaire peut suivre plusieurs boutiques, avec une autorisation et un contrat distincts pour chacune.

## État constaté avant développement
- La base dispose déjà des tables d'accès influenceur/boutique, d'attribution et de commissions.
- La libération de commission existante poste déjà une écriture comptable vers le portefeuille VAlex du compte influenceur via le grand livre. Il faut réutiliser ce mécanisme et vérifier son affichage, plutôt que créer un portefeuille parallèle.
- Le backend de commission actuellement inspecté impose encore 200 bps (2 %) et 365 jours; la fonction refuse toute autre configuration. Le changement à 500 bps doit donc être appliqué à la configuration ET à la validation serveur.
- Le parcours actuel d'invitation est orienté influenceur -> vendeur. Le nouveau parcours demandé est vendeur -> partenaire; il doit être implémenté sans casser l'ancien programme de parrainage.
- L'écran de retrait influenceur actuellement inspecté demande un numéro MonCash/NatCash. Il doit être remplacé par l'affichage du portefeuille et de l'historique comptable, sans exposer de données de paiement.

## Sécurité et règles métier
- Jeton d'invitation aléatoire à usage unique; seule son empreinte est stockée; lien limité dans le temps et lié à l'e-mail invité.
- Acceptation seulement depuis une session authentifiée avec e-mail confirmé correspondant à l'invitation.
- Consentement explicite, version du contrat, taux de 5 %, date d'activation et expiration conservés.
- Permissions refusées par défaut; validation côté serveur pour chaque action et pour chaque boutique (pas uniquement dans l'interface).
- Le partenaire ne reçoit jamais les accès au paiement, aux soldes vendeur, aux retraits, aux coordonnées privées ou à la gestion financière.
- Commission calculée côté serveur sur une base contractuelle documentée; ventes annulées/remboursées et chargebacks traités par contre-écriture traçable.
- Journal d'audit pour invitation, acceptation, permissions, renouvellement, révocation et mouvements de commission.
- Ne jamais promettre 5 % perpétuels sur toutes les ventes du vendeur après révocation. Conserver les commissions acquises et appliquer une période post-termination/attribution précisément définie par le contrat.

## Handoff d'implémentation
1. Ajouter le parcours d'invitation vendeur -> partenaire et son e-mail transactionnel.
2. Créer/adapter les RPC et politiques RLS pour acceptation, consentement, permissions, renouvellement et révocation.
3. Aligner la commission serveur sur 500 bps et 365 jours, puis réutiliser le grand livre VAlex.
4. Remplacer le retrait par téléphone par le portefeuille VAlex et ses transactions.
5. Tester les scénarios d'invitation, multi-boutiques, refus, expiration, modification des permissions, révocation, ventes éligibles, remboursement et crédit du portefeuille.
6. Déployer seulement après tests de bout en bout et vérification des permissions serveur.
