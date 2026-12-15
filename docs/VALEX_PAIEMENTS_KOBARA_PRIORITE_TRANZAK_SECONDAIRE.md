# VAlex — architecture de paiement Kobara prioritaire, Tranzak secondaire

Dernière vérification : 14 décembre 2026  
Projet Supabase : `amigpgmtbyfobbcjlave`  
Règle métier : **aucun remboursement, transfert client ou payout ne doit être déclenché par l'API Tranzak.**

## 1. État réellement installé

- Kobara reste le prestataire principal, en production et actif.
- Tranzak est enregistré comme second prestataire dans `payment_providers`, mais en mode `test` et `active=false`.
- Les contraintes SQL acceptent maintenant `kobara` ou `tranzak` pour les groupes de paiement et les rechargements portefeuille.
- Le compte comptable `tranzak_processing_fee` est réservé.
- Les 11 rechargements portefeuille existants sont conservés avec `provider='kobara'`.
- La fonction `valex-kobara` reste active pour les paiements Kobara. Le dispatch externe de remboursement a été supprimé.
- Les quatre RPC de l'ancien circuit de remboursement Kobara externe sont désactivées pour tous les rôles applicatifs.
- La clé Vault `kobara_refund_dispatch_key` a été supprimée.
- Les remboursements VAlex internes et les transferts internes du portefeuille VAlex ne sont pas désactivés.

**Tranzak n'est pas encore opérationnel dans le checkout** : aucune fonction Tranzak de création/webhook/règlement n'est déployée et aucune clé Tranzak n'est enregistrée dans Vault. Le frontend et les fonctions actuelles de création/règlement du checkout imposent encore Kobara/MonCash.

## 2. Périmètre Tranzak autorisé pour la première version

À intégrer :
- Paiement MonCash en HTG.
- Paiement NatCash en HTG.
- Consultation serveur du statut d'une transaction.
- Webhook signé et rapprochement serveur.
- Retour navigateur vérifié, sans jamais le considérer comme preuve définitive de paiement.

À exclure :
- API de remboursement Tranzak.
- Tranzak Pay par QR : produit séparé utilisant des cartes enregistrées dans l'application Tranzak Pay et disposant de sa propre API de remboursement.
- Paiements par carte dans la première version.
- Crypto-actifs dans la première version.
- Retraits marchands, transferts externes et payout API.
- Toute fonction qui déplacerait des fonds VAlex vers un compte externe.

La documentation de l'API standard Tranzak indique les méthodes `moncash`, `natcash` et `card`. Les crypto-actifs sont proposés sur demande et l'accès Live aux cartes/crypto nécessite une approbation préalable. Cette première intégration se limite volontairement à MonCash et NatCash.

Tarifs publics consultés le 14 décembre 2026 : MonCash 4,5 % par transaction réussie ; NatCash 4,5 % avec un minimum de 20 HTG ; cartes 5 %. Aucun frais d'installation ou d'abonnement mensuel annoncé. Tranzak indique pouvoir modifier sa grille avec préavis ; les frais réellement facturés doivent donc être lus dans les réponses de transaction et rapprochés dans le ledger, pas figés comme vérité permanente dans le frontend.

## 3. Ordre des prestataires

1. Kobara est essayé en premier.
2. Tranzak peut être choisi explicitement comme deuxième prestataire ou utilisé comme solution de repli uniquement lorsque la création Kobara a échoué avec certitude avant toute session de paiement.
3. Si une demande a expiré côté réseau ou si le résultat est ambigu, ne jamais lancer automatiquement un deuxième débit. Rechercher d'abord la transaction par référence/idempotency key et interroger son état.
4. Une session `pending` ou `processing` bloque toute tentative parallèle avec l'autre prestataire pour le même groupe de commande.
5. Chaque paiement conserve un fournisseur, une devise, un montant, un identifiant externe et une clé d'idempotence propres.

## 4. Flux serveur Tranzak

### Création
- Fonction Edge dédiée `valex-tranzak`.
- Authentifier le client avec Supabase Auth et retrouver son identité côté serveur.
- Vérifier le propriétaire du groupe de commande, son état, son montant HTG, son moyen autorisé et le fournisseur attendu.
- Vérifier que Tranzak est actif et que l'environnement du groupe correspond à celui de la clé.
- Créer une session hébergée avec `POST /api/gateway/v1/checkout-sessions`, headers `X-Api-Key` et `Idempotency-Key`, référence VAlex unique et métadonnées non sensibles. Cette route fournit un `payment_url` et une protection d'idempotence native.
- Lire aussi `GET /api/gateway/v1/payment-methods` et afficher uniquement les méthodes réellement activées pour la clé. Conserver `session_id`, `transaction_id`, référence, montant et `payment_url` dans le groupe avant de rediriger le client.
- Ne jamais accepter un montant, une commission, un utilisateur ou un statut fourni uniquement par le navigateur.

### Webhook
- Endpoint serveur public HTTPS, authentifié par HMAC-SHA256 sur les octets exacts du corps reçu.
- Comparaison de signature en temps constant avant l'analyse JSON.
- Ne jamais enregistrer le secret ou l'en-tête de signature complet dans les logs.
- Dédupliquer sur `transaction_id + event`; rendre le règlement idempotent.
- Ne pas rejeter un webhook uniquement parce que son timestamp est ancien : Tranzak réutilise le timestamp initial lors des tentatives de livraison.
- Après signature valide, relire le paiement puis, si son état doit être confirmé en temps réel, utiliser `POST /api/gateway/v1/payments/{transaction_id}/verify`. Comparer transaction ID, référence, montant exact, devise HTG, statut et moyen de paiement.
- Enregistrer l'événement dans `payment_events` avec `provider='tranzak'`.
- Les événements inconnus, incohérents ou de remboursement ne créditent jamais un portefeuille ; ils sont ignorés ou mis en revue manuelle.
- Répondre rapidement en 2xx après avoir sécurisé la réception et l'idempotence. Le traitement lourd doit être maîtrisé et observable.

### Retour navigateur
- Tranzak standard documente une seule URL de retour dans Developer → Websites, distincte du webhook. Elle est configurée sur le site marchand Tranzak, pas envoyée comme deux paramètres success/cancel dans chaque création de session.
- La signature porte sur la query string exacte avant `&signature=`, dans l'ordre original des paramètres.
- Vérifier cette signature et interroger le statut côté serveur.
- La page affiche « vérification en cours » tant que le webhook ou la vérification serveur n'a pas confirmé le paiement.
- Le paramètre `status` du navigateur ne modifie jamais la commande à lui seul.
- La fonction `valex-tranzak-cancel` actuellement déployée est une page statique d'interruption et ne remplace pas ce gestionnaire de retour.

## 5. Règlements et portefeuille VAlex

- Le webhook validé déclenche une seule transaction comptable atomique dans le ledger VAlex.
- Le règlement vérifie le groupe, le montant, la devise, la référence, l'identifiant fournisseur, l'environnement, le moyen et l'état des commandes.
- Les frais du fournisseur sont inscrits sur `tranzak_processing_fee`, séparément des revenus VAlex et du net vendeur.
- Les fonds vendeurs sont bloqués selon les règles de retenue VAlex existantes.
- Le rechargement de portefeuille crédite uniquement le grand livre VAlex après confirmation serveur.
- Les transferts entre portefeuilles acheteurs restent des opérations internes VAlex. Ils ne déclenchent aucune opération Tranzak.
- Les retraits du portefeuille VAlex restent soumis aux règles d'approbation VAlex, et ne sont pas des appels à l'API Tranzak.

## 6. Remboursements : strictement internes VAlex

- Aucun endpoint Tranzak de remboursement ne sera appelé.
- Aucun accès de remboursement ne sera demandé à Tranzak.
- Aucun webhook `payment.refunded` ne peut créditer automatiquement un utilisateur.
- Un remboursement client est une écriture interne VAlex, après demande, vérification, décision par un administrateur autorisé avec MFA renforcée, puis écriture comptable idempotente.
- Le remboursement est crédité dans le portefeuille VAlex, pas envoyé à MonCash ou NatCash par le prestataire.
- Les opérations internes doivent être couvertes par une réserve de liquidité adéquate : le fait de créditer un portefeuille VAlex n'annule pas les frais déjà prélevés par Tranzak et n'entraîne pas de remboursement externe au marchand.
- Le choix de traiter les remboursements dans VAlex ne supprime pas les obligations du marchand vis-à-vis de Tranzak : les conditions Tranzak indiquent que les frais de transaction ne sont pas remboursables et que les rétrofacturations/litiges imputables au marchand restent à sa charge. Les CGV et le service client VAlex doivent donc expliquer clairement le traitement interne des crédits et les cas de contestation.
- Si un client doit récupérer des espèces à l'extérieur, ce cas relève d'un processus séparé et explicitement autorisé par VAlex, jamais d'un appel automatique Tranzak.

## 7. Secrets Vault à créer — ne jamais les mettre dans le navigateur

Noms prévus :
- `tranzak_sk_test`
- `tranzak_webhook_secret_test`
- `tranzak_sk_live`
- `tranzak_webhook_secret_live`

Les valeurs doivent être ajoutées dans Supabase Vault par le propriétaire. Ne jamais coller les clés dans GitHub, le frontend, une variable `NEXT_PUBLIC_*`, un ticket ou un message ChatGPT. Utiliser les clés `tk_test_...` pendant les tests. N'ajouter les clés Live qu'après validation Tranzak et réussite des tests.

## 8. Tests obligatoires avant activation Live

- Création MonCash et NatCash en environnement Test.
- Vérification des références et de l'idempotence : deux appels identiques ne créent pas deux paiements.
- Signature webhook valide / invalide / corps modifié / mauvais secret.
- Événement répété, événement retardé, ordre d'événements inversé.
- Paiement d'un montant incorrect, d'une autre devise, d'une autre référence ou d'un autre groupe.
- Retour navigateur falsifié : aucun crédit et aucun changement d'état.
- NatCash sans webhook d'expiration : rapprochement au bout de 15 minutes.
- Interruption réseau pendant la création : rechercher par référence avant toute seconde tentative.
- Paiement confirmé : une seule écriture au ledger et une seule confirmation de commande.
- Tentative de remboursement Tranzak : aucun endpoint ni code d'appel existant.
- Vérification qu'aucun secret ou numéro complet n'apparaît dans les logs.
- Tests de non-régression Kobara : création, statut, webhook, rechargement et règlement.
- Activer Tranzak seulement après ces tests et approbation Live.

## 9. Sécurité générale encore à traiter

Dernier audit Supabase : aucun finding de sévérité critique. Des avertissements restent présents :
- 25 fonctions `SECURITY DEFINER` exécutables par le rôle anonyme ;
- 265 fonctions `SECURITY DEFINER` exécutables par le rôle authentifié ;
- la protection Supabase contre les mots de passe compromis est désactivée.

Il ne faut pas révoquer aveuglément les 290 droits : certains RPC servent les pages publiques, les commandes, les profils, le suivi ou les fonctions administratives. Chaque fonction doit être classée par usage, identité requise, rôle autorisé, MFA, limitation de débit et politique RLS. La protection contre les mots de passe compromis doit être activée dans les paramètres Auth du projet.

## 10. Conditions de mise en service

Tranzak reste `active=false` et `mode='test'` tant que :
1. les secrets Test ne sont pas déposés dans Vault ;
2. la fonction Edge Tranzak et son webhook signés ne sont pas développés ;
3. le règlement Tranzak et le ledger sont testés ;
4. le frontend checkout et portefeuille acceptent le second fournisseur sans double paiement ;
5. le retour navigateur a été vérifié ;
6. le compte marchand Tranzak est approuvé pour le Live.

Kobara reste donc le seul fournisseur de paiement actuellement en production.

## 11. Vérifications réelles du 15 décembre 2026

- La ligne `tranzak` a été passée à `mode='live'` tout en restant `active=false`. Kobara demeure `live/active`.
- La clé Live Tranzak a répondu `HTTP 200` sur `GET /api/gateway/v1/payment-methods` ; l'API retourne `environment='live'`, MonCash `available=true` et NatCash `available=true`.
- La clé Test a répondu `HTTP 200` sur le même endpoint ; l'API retourne `environment='test'`.
- Une session Sandbox NatCash de 20 HTG a été créée via `POST /api/gateway/v1/checkout-sessions` avec `HTTP 201` et `test_mode=true`. Transaction test : `17973454561457` ; session : `cs_wtme6y9ytikcei3kywsuf8spxwx2c6uu`.
- `POST /api/gateway/v1/payments/17973454561457/verify` a répondu `HTTP 200`, `status='completed'`, `test_mode=true` et `simulated=true`. Une nouvelle lecture `GET /api/gateway/v1/payments/17973454561457` a aussi répondu `HTTP 200` avec `status='completed'`. Il s'agit d'une simulation Sandbox ; aucun fonds réel n'a été déplacé. Le scénario `verify` n'envoie pas de webhook Sandbox, selon la documentation Tranzak.
- Les cartes bancaires sont `available=false` en Live avec `reason='not_approved'`. Elles restent hors production jusqu'à approbation Tranzak.
- Le propriétaire indique que le secret webhook est déjà configuré dans les secrets Supabase. Son chargement effectif dans une future fonction Edge Tranzak et la vérification d'une signature entrante doivent encore être contrôlés dans le runtime.
- Ces appels valident l'authentification Live/Test, la lecture des moyens et la création/lecture d'une session Sandbox. Ils ne valident pas encore le webhook, le crédit du portefeuille, le règlement comptable, ni le flux de retour navigateur.

## 12. Point de mise en service restant

Le passage de `payment_providers.mode` à `live` sélectionne les identifiants de production ; il ne signifie pas que le fournisseur est prêt à encaisser dans VAlex. Conserver `active=false` jusqu'à ce que `valex-tranzak` soit déployée avec création de recharge, webhook HMAC-SHA256, rapprochement serveur, crédit idempotent du portefeuille et tests de non-régression. Le même principe s'applique au portefeuille comme moyen de paiement unique pour les achats VAlex : la règle doit être imposée dans les RPC côté serveur, pas seulement dans les écrans.