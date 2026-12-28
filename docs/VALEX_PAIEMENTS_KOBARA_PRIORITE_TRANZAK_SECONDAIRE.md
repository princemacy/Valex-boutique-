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

Les frais de traitement Kobara sont distincts. La grille publique peut évoluer et les conditions négociées du compte marchand prévalent. Le code doit utiliser les valeurs retournées par Kobara et les paramètres réels du compte, jamais un taux supposé.

Les limites de retrait existantes restent de 75 à 75 000 GDS jusqu'à changement formel du barème.

## 6. Configuration et activation

| Réglage | Valeur attendue |
|---|---|
| `payment_providers.kobara.active` | `true` |
| `payment_providers.kobara.mode` | `live` |
| `payment_providers.tranzak.active` | `false` |
| `app_settings.online_pay` | `on` |
| `app_settings.kobara_card_enabled` | `off` jusqu'à approbation des cartes par Kobara, puis `on` |

L'intégration doit rester bloquée côté carte tant que Kobara n'a pas approuvé le compte marchand et son compte USD, activé le moyen carte et autorisé l'origine HTTPS de VAlex. Ne pas activer le drapeau applicatif avant cette validation.

## 7. Sécurité et rapprochement

- Les clés API et secrets de webhook restent dans Supabase Vault.
- Les webhooks sont validés sur le corps brut, avec la signature Kobara.
- Les paiements et recharges sont idempotents ; une reprise réutilise la même tentative, elle ne crée pas un deuxième débit.
- Un reçu est conservé pour chaque paiement, avec ses commandes ou son détail de recharge.
- Le portefeuille est crédité seulement par la fonction de règlement serveur.
- Les montants et devises sont rapprochés avant tout crédit.
- Aucun paiement réel de test n'est exécuté pendant les validations techniques.

## 8. État de la mise en œuvre

Le code NatCash et le parcours de recharge carte sont intégrés dans la branche de travail de la PR #471. La migration correspondante n'est pas encore appliquée à la base de production. Le drapeau `kobara_card_enabled` est volontairement laissé à `off` jusqu'à l'autorisation du compte marchand ; l'activation de NatCash sur le compte Kobara doit également être vérifiée dans ses paramètres de moyens de paiement.

La publication ne doit être annoncée comme terminée qu'après validation CI, migration SQL en environnement de test, contrôle des webhooks, activation par le marchand et vérification du checkout réel sans effectuer de débit fictif.
