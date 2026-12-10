# VAlex — Cahier des charges de stabilisation et de finalisation
**Date : 10 décembre 2026**  
**Source de vérité :** dépôt \`princemacy/Valex-boutique-\`, branche \`main\` au commit \`c9c06a1bdfbd2d137ada6a2cd5134bf4b0ab41fb\`.  
**Branche de stabilisation :** \`fix/valex-stabilisation-20261210\`.  
**Suivi maître :** [Issue #55](https://github.com/princemacy/Valex-boutique-/issues/55).

## 1. Décision de pilotage
- Un seul flux de stabilisation et une seule branche de correction à la fois.
- Aucun travail concurrent sur les mêmes fichiers.
- Toute modification doit être accompagnée d'un test reproductible et d'une preuve.
- Aucun déploiement ne sera déclaré « finalisé » tant que les tests ne se sont pas réellement exécutés.
- Aucune migration de production, modification de secrets, transaction réelle ou modification de solde sans revue explicite.

## 2. État initial vérifié

### GitHub et Cloudflare
- Le dépôt source est privé. L'ancien carnet le décrivait à tort comme public.
- Le dernier commit \`main\` observé au début de cet audit était \`c9c06a1\` (codes de réinitialisation alphanumériques).
- Cloudflare Workers : dernière version observée **#553**, affectée à 100 % du trafic. L'historique dépasse 550 versions et 540 déploiements.
- Le check « Workers Builds » a réussi pour le commit \`c9c06a1\`, mais un build réussi ne prouve pas à lui seul que la version active correspond à ce commit.
- « Supabase Preview » échoue sur une divergence d'historique de migrations.
- Plusieurs checks GitHub échouent avant l'exécution : \`runner_id=0\`, aucune étape, aucun journal de test. Le smoke test UI est ignoré. Il est donc incorrect d'affirmer que les tests ont passé.

### Supabase — migrations
Comparaison directe de l'historique distant et de \`supabase/migrations\` :
- 249 versions distantes.
- 80 fichiers locaux.
- 205 versions distantes sans fichier local correspondant.
- 36 préfixes de versions locaux absents de l'historique distant.
- Message CI : \`Remote migration versions not found in local migrations directory.\`

**Blocage P0 :** restaurer les SQL historiques ou établir une stratégie de baseline/réconciliation documentée et vérifiée. Ne pas lancer \`db reset\`, \`db push\` ou \`migration repair\` à l'aveugle. Le dépôt secondaire \`princemacy/Valex-boutique\` ne fournit qu'un snapshot de schéma p37 et quelques scripts p38–p43; il ne contient pas les 205 sources manquantes.

### Supabase — sécurité
Le diagnostic signale RLS désactivé sur :
- \`private.shop_review_moderation\`
- \`private.staff_accounts\`
- \`private.revoked_sessions\`
- \`private.ai_bria_daily_usage\`

Le contrôle ACL affine le constat : \`anon\` et \`authenticated\` n'ont ni USAGE sur \`private\`, ni SELECT/INSERT sur ces tables. Le rôle \`service_role\` possède les privilèges nécessaires. **Aucune exposition directe à ces rôles clients n'a été démontrée.** RLS désactivé reste une dette de défense en profondeur; cartographier RPC, fonctions SECURITY DEFINER et dépendances avant toute modification.

### Authentification et emails
- Le flux de réinitialisation est présent dans \`site/index.html\` : code de 6 caractères alphanumériques, texte français, confirmation d'envoi non révélatrice, compte à rebours de 60 secondes.
- La fonction Edge \`valex-password-reset\` est ACTIVE. Elle génère un code aléatoire, stocke un hash bcrypt, applique une expiration de 10 minutes, limite les tentatives et le renvoi, puis utilise un jeton de réinitialisation à usage unique.
- Les fonctions RPC de reset sont SECURITY DEFINER, \`search_path\` vide et EXECUTE réservé à \`service_role\`; l'Edge Function utilise Brevo via Vault. Les noms des secrets Brevo sont présents, mais leurs valeurs n'ont pas été lues.
- L'inscription email utilise \`signUp\` et \`resend({type:'signup'})\`; le message précise correctement que l'acceptation par Supabase ne garantit pas la livraison.
- **La livraison réelle des emails de confirmation n'est pas vérifiée.** Les secrets Brevo utilisés par la fonction de reset ne prouvent pas que le SMTP intégré à Supabase Auth est configuré.

### Site en production
- La page publique renvoie HTTP 200 et les principaux scripts du site sont servis.
- Les parcours authentifiés (acheteur, vendeur, partenaire, staff), les uploads et les opérations financières n'ont pas été validés de bout en bout avec des comptes de test.
- Les vérifications publiques ne remplacent pas un test réel sur mobile et desktop.

## 3. Tâches prioritaires et critères d'acceptation

### P0 — Bloquants de publication
1. **Réconciliation des migrations Supabase** — [#156](https://github.com/princemacy/Valex-boutique-/issues/156)
   - Identifier les 205 versions distantes manquantes et les 36 fichiers locaux divergents.
   - Retrouver les SQL originaux dans l'historique, les archives ou sauvegardes.
   - Construire une correspondance version → SQL avec preuve d'équivalence.
   - Valider la stratégie de baseline ou de restauration avec revue humaine.
   - Le workflow Supabase Preview doit passer sans rejouer ni sauter de migration.

2. **Rétablir l'exécution des tests GitHub**
   - Résoudre le problème de runner (jobs avec \`runner_id=0\`).
   - Les jobs doivent avoir des étapes exécutées et des logs consultables.
   - Ne pas transformer les checks en \`continue-on-error\` et ne pas les ignorer pour obtenir un vert artificiel.

3. **Correspondance production ↔ commit**
   - Identifier le commit exact inclus dans la version Worker active.
   - Vérifier le HTML, les assets et les variables de configuration.
   - Conserver un plan de rollback vers la dernière version saine.

### P1 — Authentification, sécurité et continuité
4. **Mot de passe après première connexion Google** — [#153](https://github.com/princemacy/Valex-boutique-/issues/153)
   - Préremplir l'adresse et les informations fournies par Google.
   - Exiger un mot de passe VAlex d'au moins 12 caractères et sa confirmation pour finaliser le premier compte Google, aligné sur le flux de réinitialisation.
   - Utiliser \`supabase.auth.updateUser({ password })\` sur le même utilisateur; aucun \`signUp\` secondaire, aucun doublon.
   - Marquer l'étape terminée dans les métadonnées non sensibles; ne jamais stocker le mot de passe dans le profil ou le navigateur.
   - Bloquer les autres routes tant que l'étape n'est pas terminée; permettre la déconnexion.
   - Tests : première connexion, retour ultérieur, session expirée, erreur réseau, connexion email/password, récupération.

5. **Livraison des emails de confirmation** — [#157](https://github.com/princemacy/Valex-boutique-/issues/157)
   - Vérifier SMTP Supabase Auth, expéditeur, SPF/DKIM/DMARC, modèles et URLs.
   - Tester avec une boîte de test contrôlée.
   - Ne jamais exposer OTP, tokens, secrets ou adresses complètes dans les logs.

6. **Audit ACL/RLS** — [#154](https://github.com/princemacy/Valex-boutique-/issues/154)
   - Documenter les privilèges, policies, fonctions SECURITY DEFINER et schémas exposés.
   - Définir les politiques nécessaires avant d'activer RLS.
   - Tests d'accès autorisé/refusé par rôle.

7. **Consentement confidentialité**
   - Une seule bannière doit exister.
   - Acceptation ou refus retire immédiatement toutes les occurrences.
   - Le choix persiste après rechargement.
   - Le réglage reste accessible depuis la page de confidentialité.
   - Aucun événement Analytics avant consentement.

8. **Cache PWA et visibilité des mises à jour** — [#158](https://github.com/princemacy/Valex-boutique-/issues/158)
   - Incrémenter le cache statique à v25.
   - Enregistrer le service worker avec `updateViaCache: 'none'` et demander une mise à jour contrôlée.
   - Supprimer uniquement les anciens caches `valex-static-*`, pas les autres caches de l'origine.
   - Versionner l'asset Analytics modifié et tester l'activation du nouveau SW.
   - Rendre `boot()` et `mountOffline()` idempotents pour garantir un seul bandeau `#offlineBar` — [#159](https://github.com/princemacy/Valex-boutique-/issues/159).

### P1 — Fonctionnalités métier à vérifier
9. **Espace partenaire / influenceur** — [#160](https://github.com/princemacy/Valex-boutique-/issues/160)
   - Sans session, afficher « Connexion requise » plutôt que l'erreur brute `Auth session missing!`.
   - Accès depuis le menu et URL directe.
   - Aucun renvoi injustifié vers l'accueil.
   - États non connecté, connecté sans rôle et partenaire actif.
   - Défis, commissions et portefeuille alignés sur la base.

10. **Images et fichiers**
   - Upload, validation MIME/poids, stockage, lecture, suppression et permissions.
   - Vérifier les images produit, boutique, avatar, chat et assistance.
   - Pas d'URL publique non autorisée ni de fichier orphelin.

11. **VAlex Pro acheteur et vendeur**
    - Les deux offres apparaissent dans le bon tableau de bord.
    - Les droits et l'état d'abonnement sont cohérents.
    - Aucun lien ne renvoie vers une mauvaise page.

12. **Portefeuille, QR et retraits**
    - QR = identité/numéro et informations autorisées uniquement; jamais une autorisation de retrait.
    - Vérifier soldes disponibles, bloqués, retirables et historique.
    - Tests en sandbox uniquement; aucun mouvement réel.

13. **Commandes, paiements, annulations et remboursements**
    - Vérifier les états de commande, webhooks, déduplication, idempotence et journaux.
    - Vérifier que les soldes ne changent qu'après confirmation serveur du prestataire.
    - Aucun paiement réel pendant les tests.

14. **AI Studio et historique**
    - Historique privé par utilisateur.
    - Permissions, limites, erreurs et quotas.
    - Aucun secret ou contenu d'un autre compte accessible.

### P2 — Qualité visuelle et expérience
15. **Audit UX/UI complet** — [#155](https://github.com/princemacy/Valex-boutique-/issues/155)
    - Inventaire de toutes les pages et états.
    - Priorisation P0–P3 avec route et fichier exacts.
    - Mobile-first : 360×800, 390×844, tablette et desktop.
    - Palette : blanc dominant, charbon, doré discret et gris neutre; 3–4 couleurs maximum.
    - Logo utilisé seulement là où il apporte de la valeur; pas de logo répété dans chaque section.
    - Skeletons alignés sur la structure finale, animations discrètes, contrastes et focus clavier.
    - Cohérence des formulaires, boutons, cartes, navigation, erreurs et états vides.

16. **Pages à auditer**
    - Accueil, recherche, catalogue, produit, boutique.
    - Connexion, inscription, Google, mot de passe oublié, confirmation email.
    - Tableau acheteur, tableau vendeur, VAlex Pro acheteur et vendeur.
    - Portefeuille acheteur et vendeur, QR, retraits.
    - Espace partenaire/influenceur, défis et commissions.
    - Messagerie, uploads, vidéos.
    - AI Studio, historique et quotas.
    - Assistance, pages légales, confidentialité, 404 et erreurs.

## 4. Matrice de tests de sortie
| Domaine | Cas minimum | Preuve requise |
|---|---|---|
| Google | Premier compte, création mot de passe, retour | Même UUID, pas de doublon |
| Email | Inscription, confirmation, renvoi | Email reçu dans boîte de test |
| Reset | Demande, code, expiration, tentatives, cooldown | Test UI + RPC + email |
| Confidentialité | Accepter, refuser, recharger, rouvrir réglages | Bannière absente après choix |
| Partenaire | Direct URL, menu, rôles | Pas de redirection incorrecte |
| Upload | Images valides, invalides, trop lourdes | Fichier + permissions vérifiés |
| Pro | Acheteur et vendeur | Droits/abonnement cohérents |
| Portefeuille | Solde, blocage, historique, QR | Aucun retrait par QR |
| Paiement | Webhook doublé, échec, remboursement | Idempotence et journal |
| Responsive | 360, 390, tablette, desktop | Captures et parcours réels |
| Sécurité | RLS, RPC, XSS, CSRF, secrets | Résultats reproductibles |

## 5. Règles de publication
- Pas de publication si Supabase Preview reste en échec.
- Pas de publication si les tests n'ont pas été exécutés.
- Pas de paiement réel, retrait réel ou modification de solde pendant la QA.
- Le déploiement doit référencer le commit exact.
- Vérifier l'URL publique, les scripts, les erreurs console, les parcours essentiels et le rollback.
- Une publication réussie n'est pas une preuve de sécurité ni de fonctionnement métier.

## 6. Organisation des responsabilités
- **Pilotage / intégration :** un seul responsable de branche et de merge.
- **Sécurité / base :** ACL, RLS, migrations, RPC, secrets.
- **Auth / emails :** Google, mot de passe, confirmation, reset, cooldown.
- **Marketplace :** partenaire, Pro, commandes, paiements, portefeuille, remboursements.
- **Design :** Figma, composants, responsive, accessibilité.
- **QA / release :** tests, preuves, production et rollback.

Ces responsabilités sont des lots de travail coordonnés, pas des agents autonomes indépendants travaillant simultanément sur les mêmes fichiers.

## 7. Artefacts et suivi
- Suivi maître : [#55](https://github.com/princemacy/Valex-boutique-/issues/55)
- Pull request de stabilisation (brouillon) : [#161](https://github.com/princemacy/Valex-boutique-/pull/161)
- Google : [#153](https://github.com/princemacy/Valex-boutique-/issues/153)
- Sécurité Supabase : [#154](https://github.com/princemacy/Valex-boutique-/issues/154)
- Design : [#155](https://github.com/princemacy/Valex-boutique-/issues/155)
- Migrations : [#156](https://github.com/princemacy/Valex-boutique-/issues/156)
- Emails : [#157](https://github.com/princemacy/Valex-boutique-/issues/157)
- Cache PWA : [#158](https://github.com/princemacy/Valex-boutique-/issues/158)
- Bandeau hors ligne : [#159](https://github.com/princemacy/Valex-boutique-/issues/159)
- Session espace partenaire : [#160](https://github.com/princemacy/Valex-boutique-/issues/160)
- Figma : [VAlex — Audit UX et stabilisation](https://www.figma.com/design/RntiAZutu0YAvePUWlM1jq)
- Prompts Claude : \`docs/CLAUDE_PROMPTS_STABILISATION_2026-12-10.md\`

**État au moment de la rédaction :** corrections Google, confidentialité, invalidation PWA v25, bandeau hors ligne idempotent et état de connexion partenaire préparés sur la branche de stabilisation; non fusionnés et non publiés. Les blocages migrations, runner CI et SMTP doivent être levés avant une déclaration de finalisation.
