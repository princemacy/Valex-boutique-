# VALEX — Tranzak comme prestataire unique pour les nouvelles transactions

Dernière mise à jour : 18 décembre 2026  
Projet Supabase : `amigpgmtbyfobbcjlave`

## 1. Décision de paiement

Tranzak est le prestataire de paiement unique pour toute nouvelle opération externe dans VALEX. MonCash et NatCash sont les deux réseaux proposés ; les deux utilisent l'intégration Tranzak.

Kobara est désactivé pour les nouvelles opérations. Son code et ses références restent présents uniquement pour consulter, rapprocher et terminer les opérations historiques déjà créées avant la bascule. Aucune nouvelle recharge, commande, publicité ou demande de retrait ne doit être envoyée à Kobara.

## 2. Barème VALEX

| Opération | Frais VALEX | Calcul appliqué |
|---|---:|---|
| Dépôt de portefeuille | **3 %** | Le client paie 100 GDS ; VALEX crédite exactement 97 GDS. |
| Retrait du portefeuille acheteur | **5 %** | Le client choisit le montant net qu'il veut recevoir ; VALEX ajoute 5 % au débit de son portefeuille. |
| Transfert interne de portefeuille | **3,5 %** | La commission est retenue sur le montant brut envoyé ; le destinataire reçoit le net. |
| Retrait de commissions vendeur/influenceur | **5 %** | La commission est retirée du montant demandé ; le net est réservé dans le compte de retrait. |

Le montant minimum d'un retrait est **75 GDS** dans les deux parcours de retrait. Le plafond du retrait du portefeuille acheteur reste à 75 000 GDS.

Les trois taux du portefeuille sont enregistrés séparément dans `fee_config`. L'ancienne règle générique groupée `valex_wallet_fee` est désactivée afin qu'un dépôt, un transfert et un retrait ne puissent pas hériter accidentellement du même taux.

## 3. Frais propres au prestataire

Les frais facturés par Tranzak sont des coûts de prestataire, distincts des commissions VALEX :
- Les paiements entrants MonCash/NatCash sont tarifés à 4,5 % dans la grille consultée le 18 décembre 2026.
- Les décaissements sortants via l'API Payouts sont annoncés autour de 3,5 %, et la réponse d'autorisation doit fournir le montant exact et les frais réels.

Le taux de dépôt VALEX reste 3 % : pour un dépôt de 100 GDS, le portefeuille reçoit 97 GDS. Les frais d'encaissement Tranzak sont supportés séparément par VALEX. Cela crée un coût estimatif de 4,5 GDS sur 100 GDS encaissés contre 3 GDS de frais VALEX ; VALEX absorbe donc environ 1,5 GDS avant les autres coûts. Le montant réellement facturé doit toujours être rapproché des rapports Tranzak, car la grille peut évoluer.

Pour le retrait du portefeuille acheteur, VALEX débite le montant demandé plus 5 % ; le bénéficiaire reçoit le montant demandé. Le coût de décaissement Tranzak est payé séparément par la trésorerie Tranzak, pas déduit une deuxième fois du montant promis au client.

## 4. Routage et composants modifiés

- Checkout des commandes : Tranzak uniquement pour toute nouvelle commande ; MonCash et NatCash sont acceptés.
- Dépôts du portefeuille acheteur : Tranzak uniquement ; crédit net calculé à 97 % du montant de dépôt.
- Retraits du portefeuille acheteur : Edge Function `valex-tranzak`, avec précontrôle de la trésorerie et autorisation du payout avant tout débit VALEX.
- Transferts internes : opération comptable interne VALEX, avec frais de 3,5 % ; elle ne déclenche pas de transfert chez Tranzak.
- Achats de publicité : création et confirmation via `valex-tranzak`.
- Retraits de commissions vendeur/influenceur : minimum 75 GDS, frais VALEX 5 %, MonCash et NatCash proposés. Le processus reste soumis à validation administrative. La table de demandes ne conserve actuellement que la destination masquée ; ce parcours n'est donc pas encore un décaissement automatique Tranzak.

## 5. Sécurité des retraits du portefeuille acheteur

Le flux `valex-tranzak` :
1. Vérifie le compte utilisateur, le numéro de retrait permanent, le montant et la demande idempotente.
2. Vérifie le solde VALEX et le statut de la trésorerie Tranzak.
3. Vérifie le réseau, les limites et le solde du portefeuille de décaissement.
4. Appelle `/payouts/authorize` et valide le montant, la devise, le réseau, le destinataire et les frais renvoyés.
5. Débite le portefeuille VALEX seulement après l'autorisation.
6. Envoie le jeton d'autorisation à usage unique une seule fois. Si la réponse est ambiguë, le dossier reste en traitement et VALEX recherche la référence ; aucun second POST de paiement n'est envoyé.
7. Marque le retrait payé uniquement après confirmation du prestataire. Un échec ne déclenche la restitution VALEX qu'après confirmation que Tranzak a effectivement retourné les fonds à son portefeuille.

## 6. Blocage actuel de l'API Payouts

Le 18 décembre 2026, l'appel réel de contrôle à `GET /api/treasury/v1/balance` avec la clé Live VALEX a renvoyé HTTP 403 :
`payouts_not_enabled_for_key`.

Tranzak a explicitement indiqué que la clé API n'est pas autorisée pour les Payouts et doit être activée dans le tableau de bord marchand, section **Payouts → API keys**. La clé Live fonctionne pour les paiements entrants, mais cette permission de décaissement est séparée.

Conséquence : le code de retrait est déployé et protège le solde VALEX en refusant de débiter le client tant que le précontrôle Payouts échoue. Toutefois, aucun retrait réel via Tranzak ne peut être considéré opérationnel tant que cette permission n'est pas activée et qu'un payout de test autorisé n'a pas été confirmé. Aucun fonds réel n'a été déplacé pendant les vérifications.

## 7. État technique connu

- `payment_providers.kobara` : `active=false`.
- `payment_providers.tranzak` : `active=true`, `mode='live'`.
- Fonction Edge `valex-tranzak` : version 14 active.
- Fonction Edge `valex-kobara` : conservée pour les anciens rapprochements ; les nouvelles créations de recharge/retrait sont bloquées.
- Les anciennes lignes et les anciens paiements Kobara ne sont pas supprimés : ils restent consultables et peuvent être rapprochés.
- Les nouvelles opérations sont idempotentes et les statuts ambigus sont conservés en traitement plutôt que relancés aveuglément.

## 8. Vérifications encore requises

1. Activer la permission Payouts sur la clé Live dans le tableau de bord Tranzak.
2. Refaire le contrôle de solde et vérifier les deux réseaux (MonCash et NatCash), leurs limites et leurs frais réels.
3. Effectuer un décaissement de test autorisé de faible montant, puis vérifier la réponse API, le webhook signé et les écritures comptables de bout en bout.
4. Mettre en place le stockage sécurisé du numéro complet et le déclenchement Tranzak après approbation pour les retraits de commissions vendeur/influenceur, avant de qualifier ce parcours d'automatique.
5. Contrôler périodiquement la marge des dépôts, car les frais de prestataire entrants de 4,5 % dépassent la commission VALEX de 3 %.

