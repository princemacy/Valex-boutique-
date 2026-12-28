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
2. VAlex calcule et affiche la retenue VAlex de **3 %**, le montant payé et le crédit net.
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

Le barème VAlex existant reste inchangé :

| Opération | Frais VAlex |
|---|---:|
| Recharge du portefeuille acheteur | 3 % |
| Transfert interne | 3,5 % |
| Retrait du portefeuille acheteur | 5 % |

Les frais de traitement Kobara sont distincts des frais VAlex. Les sources publiques consultées le 28 décembre 2026 ne donnent pas toutes le même frais fixe carte : [docs.kobara.app/pricing](https://docs.kobara.app/pricing) affiche **3,5 % + 1 USD**, tandis que [kobara.app/pricing](https://kobara.app/pricing) et les [conditions Kobara](https://pay.kobara.app/terms) indiquent **3,5 % + 0,70 USD**. Le guide d'intégration carte renvoie au tarif du compte marchand. Le tarif contractuel et le tableau de bord du compte VAlex doivent donc faire foi. Les pages publiques affichent 3,9 % pour MonCash et NatCash.

**Contrôle de rentabilité obligatoire avant activation carte :** le barème VAlex de recharge est de 3 %, inférieur au taux carte public de 3,5 %, auquel s'ajoute un frais fixe USD. Pour une opération de 100 USD, les deux versions publiques impliquent un frais Kobara de 4,20 à 4,50 USD, contre 3,00 USD de retenue VAlex : si VAlex absorbe le frais Kobara et crédite le portefeuille selon la règle actuelle, la perte serait de **1,20 à 1,50 USD**, avant frais de change et autres coûts. Le reçu enregistre les frais de traitement séparément, mais cela ne les finance pas. Garder `kobara_card_enabled=off` tant que le tarif réel du compte, un tarif marchand négocié inférieur ou une majoration carte transparente acceptée par le client n'a pas été validé et testé. Ne jamais masquer les frais dans le crédit net.

Pour une activation future, obtenir le tarif écrit applicable au compte VAlex et valider avec le montant réel, la devise de règlement et le taux de conversion retournés par Kobara que le total débité et la répartition de la recharge couvrent exactement le crédit net, la retenue VAlex et les frais processeur. Ne pas calculer une surcharge USD à partir d'un taux supposé.

Les limites de retrait existantes restent de 75 à 75 000 GDS jusqu'à changement formel du barème.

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
