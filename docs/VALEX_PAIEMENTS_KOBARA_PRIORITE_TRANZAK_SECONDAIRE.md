# VALEX — commandes NatCash, recharges carte et portefeuille centralisé

Dernière mise à jour : 27 décembre 2026

## 1. Décision opérationnelle

La Carte VAlex reste le portefeuille interne du client. Les paiements externes sont séparés selon leur usage :

- **Commandes :** l'acheteur peut payer avec son solde disponible VAlex ou choisir **NatCash via Kobara**. NatCash est un paiement externe, rattaché au groupe de commandes correspondant.
- **Recharges de la Carte VAlex :** les nouvelles recharges utilisent le parcours **carte bancaire Kobara**, afin de permettre Mastercard. Le client ne saisit jamais ses données de carte dans les formulaires VAlex.
- **Transferts internes :** ils restent des écritures internes dans le registre unifié VAlex ; aucun prestataire externe n'est appelé.
- **Retraits du portefeuille :** MonCash ou NatCash restent possibles selon le moyen et le numéro de retrait permanent enregistrés.
- **Tranzak :** aucune nouvelle opération ne doit être créée avec Tranzak. Les anciennes opérations restent consultables et leurs notifications signées doivent continuer d'être rapprochées.

NatCash est documenté par Kobara comme un moyen de paiement sélectionnable dans le checkout ou présélectionnable par l'API. Le message opérationnel transmis par l'équipe annonce sa disponibilité depuis le 3 décembre 2026. L'activation effective doit néanmoins être visible dans les moyens autorisés du compte marchand Kobara.

## 2. Parcours de commande NatCash

1. Le serveur VAlex crée les commandes et le groupe de paiement avec un identifiant d'idempotence stable.
2. Le serveur appelle l'API Kobara avec `provider: "natcash"` et le montant HTG calculé depuis les commandes.
3. VAlex conserve l'identifiant de paiement, la référence et le lien exact retourné par Kobara. Il ne reconstruit jamais l'URL de paiement.
4. Le client est redirigé vers la page NatCash fournie par Kobara.
5. La commande n'est confirmée payée qu'après le webhook Kobara signé et le rapprochement de la référence, du montant, de la devise et du groupe de commandes.
6. La réception et la libération des montants vendeurs restent soumises au parcours de livraison déjà défini : acceptation vendeur, délai de livraison, code de réception et confirmation acheteur.

Une fermeture du navigateur ou un retour sur la page de succès ne constitue jamais une preuve de paiement. Une tentative encore en attente ne doit pas être recréée automatiquement.

## 3. Parcours de recharge Mastercard

1. Le client choisit un montant en GDS dans son portefeuille VAlex.
2. VAlex calcule le devis à partir de la grille tarifaire et du cumul journalier applicable, puis affiche le montant payé et le crédit net avant confirmation.
3. Le serveur crée une recharge idempotente chez Kobara avec `provider: "card"`.
4. Le serveur crée une session carte liée à ce paiement et à l'origine HTTPS autorisée du site.
5. Le navigateur ouvre le SDK/modale sécurisée Kobara. Les données de carte sont saisies uniquement dans l'interface sécurisée du prestataire.
6. VAlex crédite le portefeuille uniquement après le webhook signé et le contrôle du devis initial, de la devise, du taux de change, des frais du prestataire et du montant net.

Le reçu de recharge détaille le montant payé, la retenue VAlex, le crédit net, les frais du processeur, la devise et le taux de change lorsqu'ils sont fournis. Les frais de Kobara ne doivent pas être confondus avec les 3 % de retenue VAlex.

**Réseaux carte :** la demande produit cible Mastercard, mais l'API Kobara active une catégorie carte. Kobara indique que Visa, Mastercard et Amex peuvent être proposés selon l'approbation du compte et les moyens activés. VAlex ne prétend donc pas imposer exclusivement Mastercard si le checkout marchand autorise d'autres réseaux.

## 4. Moyens pris en charge par opération

| Opération | Moyen cible | Règle |
|---|---|---|
| Nouvelle commande | Carte VAlex ou NatCash via Kobara | Le client choisit dans le checkout ; NatCash est externe et idempotent. |
| Nouvelle recharge | Carte bancaire Kobara (Mastercard souhaitée) | Les nouvelles recharges MonCash/NatCash sont refusées ; l'ancien historique reste consultable. |
| Retrait du portefeuille | MonCash ou NatCash | Destination permanente et contrôles serveur obligatoires. |
| Transfert interne | Registre VAlex | Aucun appel de passerelle. |
| Anciennes opérations Tranzak | Historique seulement | Pas de nouvelle création ni de bascule automatique en cas d'échec Kobara. |

## 5. Frais VAlex et frais du prestataire

Le barème de référence du portefeuille est piloté par la table `public.fee_grid` et le RPC `my_wallet_fee_quote`. Les taux de référence sont :

| Montant en GDS | Recharge | Retrait |
|---|---:|---:|
| Moins de 250 | Gratuit* | Gratuit* |
| 250 à 999 | 2,6 % | 3 % |
| 1 000 à 2 499 | 3,1 % | 3,6 % |
| 2 500 à 4 999 | 3,5 % | 5 % |
| 5 000 à 9 999 | 3,9 % | 5,5 % |
| 10 000 à 24 999 | 4,5 % | 5,75 % |
| 25 000 à 49 999 | 5 % | 6,3 % |
| 50 000 à 75 000 | 6,5 % | 7,5 % |

* Les dix premières recharges et demandes de retrait cumulées de moins de 250 GDS par jour sont gratuites ; au-delà, les frais de cette tranche sont plafonnés à 5 GDS par opération.

Plafonds et calculs :
- 75 000 GDS maximum par recharge ou retrait.
- 20 recharges et retraits cumulés par jour.
- À partir de 5 000 GDS par opération, le taux dépend également du cumul journalier de la même catégorie ; les recharges et les retraits sont calculés séparément.
- Les transferts internes sont illimités en nombre et entraînent 3,5 % de frais.
- Le montant final peut être arrondi au GDS et le calcul serveur peut appliquer un plafonnement. Le devis retourné par `my_wallet_fee_quote` et présenté avant confirmation prévaut sur une estimation arithmétique du pourcentage.

**Écart de configuration constaté en lecture seule le 31 décembre 2026 — ne pas masquer :** `fee_grid_enabled=on`, `fee_grid_free_per_day=10` et `fee_grid_cap_to_displayed=on`. Le dernier réglage limite actuellement le devis effectif à l'ancien plafond affiché (3 % en recharge et 5 % en retrait), même lorsque `fee_grid` contient un taux supérieur. Exemple vérifié avec un compte synthétique sans historique : sur 75 000 GDS, le devis retourne 2 250 GDS de frais de recharge (3 %) et 3 750 GDS de frais de retrait (5 %), au lieu des valeurs non plafonnées de la grille. **Aucun paramètre ni RPC Supabase n'a été modifié pendant cette tâche.** Ne pas annoncer les taux supérieurs comme prélèvements effectifs tant que ce point n'est pas résolu.

**Retrait Kobara — frais externes :** Kobara retient 5 % du montant brut envoyé. Pour que le destinataire reçoive le montant demandé, VAlex envoie au prestataire `montant demandé / 0,95`. VAlex absorbe cette retenue externe ; elle ne doit pas être retranchée du montant demandé au client. Le frais interne du portefeuille est calculé séparément par `my_wallet_fee_quote`, et le récapitulatif indique le total débité ainsi que le montant reçu.

Les frais de traitement Kobara sur les recharges carte restent distincts des frais VAlex. Les sources publiques consultées le 28 décembre 2026 ne donnent pas toutes le même frais fixe carte : [docs.kobara.app/pricing](https://docs.kobara.app/pricing) affiche **3,5 % + 1 USD**, tandis que [kobara.app/pricing](https://kobara.app/pricing) et les [conditions Kobara](https://pay.kobara.app/terms) indiquent **3,5 % + 0,70 USD**. Le guide d'intégration carte renvoie au tarif du compte marchand. Le tarif contractuel et le tableau de bord du compte VAlex doivent donc faire foi. Les pages publiques affichent 3,9 % pour MonCash et NatCash.

**Contrôle de rentabilité obligatoire avant activation carte :** les frais de traitement Kobara restent distincts du barème de recharge VAlex. Garder `kobara_card_enabled=off` tant que le tarif réel du compte, les frais fixes, la devise de règlement et le taux de conversion n'ont pas été validés et testés. Ne jamais masquer ces frais dans le crédit net.

## 6. Configuration et activation

| Réglage | Valeur attendue |
|---|---|
| `payment_providers.kobara.active` | `true` |
| `payment_providers.kobara.mode` | `live` |
| `payment_providers.tranzak.active` | `false` |
| `app_settings.online_pay` | `on` |
| `app_settings.kobara_card_enabled` | `off` jusqu'à approbation des cartes par Kobara, puis `on` |

L'intégration doit rester bloquée côté carte tant que Kobara n'a pas approuvé le compte marchand et son compte USD, activé le moyen carte et autorisé l'origine HTTPS de VAlex, et tant que le modèle de frais n'a pas été validé pour éviter une recharge déficitaire. Ne pas activer le drapeau applicatif avant ces validations.

## 7. Sécurité et rapprochement

- Les clés API et secrets de webhook restent dans Supabase Vault.
- Les webhooks sont validés sur le corps brut, avec la signature Kobara.
- Les paiements et recharges sont idempotents ; une reprise réutilise la même tentative, elle ne crée pas un deuxième débit.
- Un reçu est conservé pour chaque paiement, avec ses commandes ou son détail de recharge.
- Le portefeuille est crédité seulement par la fonction de règlement serveur.
- Les montants et devises sont rapprochés avant tout crédit.
- Aucun paiement réel de test n'est exécuté pendant les validations techniques.

## 8. État de la mise en œuvre

État vérifié le 28 décembre 2026 après fusion de la PR #471 dans `main` :

- La CI sur le commit de fusion est verte pour les workflows Verify, AI quota, Partner migration SQL et Worker UI smoke.
- La migration de reçus et de recharge carte est appliquée en production ; les fonctions SQL de règlement et de lecture des reçus sont présentes.
- Le fournisseur Kobara est actif en mode Live, Tranzak est désactivé et `online_pay=on`.
- L'Edge Function `valex-kobara` déployée en production correspond octet pour octet au fichier de `main`.
- Le Worker Cloudflare `valexboutique` sert le domaine `valexboutique.store` et sa dernière version déployée reçoit 100 % du trafic.
- `kobara_card_enabled=off` reste volontairement désactivé : l'autorisation carte et le modèle économique des frais doivent être confirmés avant de permettre les recharges carte aux acheteurs.

La publication du checkout NatCash est donc déployée. La recharge carte est intégrée techniquement mais non activée en production ; aucune transaction carte Live n'a été créée pendant ces vérifications.
