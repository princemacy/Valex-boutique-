# VAlex Boutique — journal d'audit

Dernière vérification : 12 décembre 2026 (exécution en lecture seule et préparation GitHub).
Dépôt : `princemacy/Valex-boutique-`.
Branche de travail : `audit/p0-01-buyer-payout-phone-regex`.
Projet Supabase de production : `amigpgmtbyfobbcjlave`.

## P0-01 — Enregistrement du numéro de retrait acheteur

**Statut : BLOQUÉ** (correctif préparé; test fonctionnel isolé non disponible).

### Reproduction / preuve avant
- Lecture de la définition réelle de `public.buyer_wallet_payout_set` dans la base : le motif stocké contient une séquence de barres obliques qui rejette un numéro haïtien valide.
- Lecture de `public.buyer_wallet_withdraw_create` : son motif de validation n'a pas la même séquence fautive.
- Une requête SQL strictement en lecture seule sur la base a confirmé le comportement du motif attendu : `+50912345678` accepté; absence du signe +, numéro trop court et trop long rejetés. Aucun enregistrement ni solde modifié.

### Correctif préparé
- `supabase/migrations/20261212080000_fix_buyer_wallet_payout_phone_regex.sql`
- `supabase/tests/p0_01_buyer_wallet_payout_phone_regex.sql`
- Le littéral utilise une chaîne PostgreSQL échappée `E'^\\\\+509[0-9]{8}$'` afin que l'expression régulière reçoive un seul antislash avant le signe +.
- Les deux fichiers ont été relus après écriture sur la branche de travail.

### Tests et limites
- Les quatre assertions de comportement du motif ont été évaluées par un SELECT en lecture seule sur la base de production : résultat attendu pour les quatre cas.
- La fonction RPC elle-même n'a pas été appelée : elle écrit une méthode de paiement permanente. Aucun test RPC sur un compte réel n'a été tenté.
- Le fichier de test dédié doit être exécuté dans une base isolée. Aucune base de test isolée n'est actuellement disponible dans le contexte de cette exécution.
- Migration non exécutée; aucune donnée, aucun solde et aucune configuration de production modifiés.
- Fusion, déploiement et publication interdits et non effectués.

### Action nécessaire pour lever le blocage
Fournir ou autoriser un environnement Supabase isolé sans données réelles, puis exécuter les assertions et un test RPC avec compte fictif. Ne pas appliquer la migration à la production dans le cadre de cet audit.

## Ordre de reprise
Ne pas commencer P0-02 avant que P0-01 soit validé dans l'environnement isolé. Après validation, poursuivre strictement dans l'ordre de l'audit Claude (P0, P1, P2, puis vérifications transversales).
