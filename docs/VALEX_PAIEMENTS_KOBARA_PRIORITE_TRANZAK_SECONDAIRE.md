# VALEX — Carte VAlex centralisée, Kobara pour les opérations externes, Tranzak en pause

Dernière mise à jour : 20 décembre 2026  
Projet Supabase : `amigpgmtbyfobbcjlave`

## 1. Décision en vigueur

**La Carte VAlex est le point central des transactions internes. Kobara traite uniquement les opérations externes autorisées (recharges et décaissements). Tranzak est en pause.**

- Les commandes sont payées depuis le solde disponible de la Carte VAlex via `wallet_checkout` et le registre comptable unifié `wallet_accounts` / `ledger_post` ; aucune session Kobara ou Tranzak n’est créée au moment du checkout.
- Les recharges du portefeuille acheteur passent par Kobara ; le crédit n’est inscrit qu’après confirmation effective et idempotente.
- Les transferts internes et les mouvements entre soldes disponibles/bloqués sont des écritures VAlex dans le registre unifié, sans appel à un prestataire externe.
- Les demandes de retrait peuvent passer par Kobara, selon la destination permanente enregistrée et l’éligibilité du compte.
- Les créations de paiement Tranzak sont refusées par la fonction Edge avec une réponse HTTP 410.
- La fonction Tranzak reste déployée uniquement pour consulter ou rapprocher les opérations historiques déjà créées et recevoir leurs notifications signées. Cette présence technique ne permet pas de créer une nouvelle opération.

Aucun nouveau parcours ne doit revenir automatiquement vers Tranzak en cas d’erreur Kobara. Si Kobara est indisponible, VALEX affiche une indisponibilité explicite et ne crée aucune session auprès d’un autre prestataire.

## 2. Moyens actuellement pris en charge

| Opération | Moyen | Règle |
|---|---|---|
| Nouvelle commande | Carte VAlex | Débit du solde disponible via `wallet_checkout`; les fonds du vendeur sont inscrits en solde bloqué dans le registre unifié. |
| Nouveau dépôt du portefeuille | MonCash via Kobara | Crédit de la Carte VAlex après confirmation effective du paiement. |
| Retrait du portefeuille VAlex | MonCash ou NatCash, selon la destination permanente enregistrée | La demande passe par Kobara et dépend de l’autorisation effective du décaissement. |
| Transfert interne / paiement de commande | Écriture comptable interne VALEX | Débit/crédit dans le registre unifié ; ne déclenche aucun paiement externe. |

**NatCash n'est pas proposé pour les nouvelles commandes ni pour les dépôts entrants** tant que l'intégration Kobara ne le prend pas explicitement en charge et qu'un parcours complet n'a pas été validé. Une destination NatCash déjà enregistrée pour un retrait ne devient pas un moyen de paiement entrant.

## 3. Frais VALEX à conserver

La bascule ne change pas le barème VALEX déjà défini :

| Opération | Frais VALEX |
|---|---:|
| Dépôt du portefeuille acheteur | 3 % |
| Transfert interne | 3,5 % |
| Retrait du portefeuille acheteur | 5 % |

Le montant, les frais et le crédit net sont affichés avant confirmation. Les frais éventuellement facturés par Kobara sont distincts ; ils doivent être confirmés auprès du prestataire et rapprochés des réponses réelles avant d'être documentés comme taux acquis.

Le retrait du portefeuille acheteur conserve le minimum de **75 GDS** et le plafond actuel de **75 000 GDS**. La fonction Kobara a été alignée sur le minimum déjà affiché par l'interface VALEX.

## 4. Sécurité du paiement

1. Une commande ou une recharge n'est marquée payée qu'après vérification du statut auprès de Kobara ou validation d'une notification signée.
2. Une erreur ou un délai d'attente ne doit jamais entraîner une nouvelle commande ni un second paiement automatique.
3. Les clés API et secrets de webhook restent dans Supabase Vault ; ils ne doivent apparaître ni dans le navigateur, ni dans le dépôt, ni dans les journaux.
4. Les URL de paiement doivent utiliser HTTPS et l'hôte officiel autorisé par le code Kobara.
5. Une demande de retrait doit être autorisée et rapprochée par le serveur avant d'être considérée comme payée.
6. Aucun paiement ou retrait réel de test n'est exécuté pendant les contrôles techniques.

## 5. Historique Tranzak et rapprochement

Les anciennes opérations Tranzak ne sont ni supprimées, ni remappées vers Kobara, ni recréées. Leurs références, statuts, événements signés et écritures restent conservés.

Les anciens paiements Tranzak peuvent être consultés via la fonction historique. Les actions de création de commande, recharge, retrait et publicité sont bloquées. Les notifications signées restent traitées afin qu'une confirmation tardive d'une opération antérieure ne soit pas perdue.

La désactivation du prestataire n'annule ni ne rembourse automatiquement ses anciennes transactions.

## 6. Configuration cible

| Réglage | Valeur cible après déploiement |
|---|---|
| `payment_providers.kobara.active` | `true` |
| `payment_providers.kobara.mode` | `live` |
| `payment_providers.tranzak.active` | `false` |
| `app_settings.online_pay` | `on` |

La clé live Kobara et le secret webhook correspondant doivent être valides dans Supabase Vault. Les valeurs des secrets ne doivent jamais être copiées dans la documentation.

## 7. Validations restantes

La présence du code ne suffit pas à déclarer un service financier opérationnel. Avant de considérer le retrait comme validé en production, il faut confirmer l'autorisation Kobara, les réponses API, les notifications signées, l'idempotence et les écritures de règlement de bout en bout. Aucun retrait réel n'est lancé dans le cadre de cette bascule.

Aucun historique, solde, relevé ou statut de transaction ne doit être modifié pour changer de prestataire.
