# VAlex — Carnet de bord central
> Document de continuité pour les sessions ChatGPT, Claude et les contributeurs techniques.
> Dernière mise à jour : 10 décembre 2026 (UTC).
> Dépôt de référence : `princemacy/Valex-boutique-` (dépôt public).
> Site : https://valexboutique.store

## 0. Règle de lecture obligatoire pour la prochaine session

Avant toute modification de VAlex :
1. Lire ce carnet en entier.
2. Vérifier le SHA de `main`, les PR ouvertes, leurs derniers commits et leurs checks. Ce carnet est un journal daté, pas une vérité immuable.
3. Lire les fichiers réellement concernés dans `main` avant de modifier quoi que ce soit.
4. Ne pas réintroduire une correction déjà fusionnée. Les anciennes branches/PR peuvent être dépassées.
5. Ne jamais fusionner une PR uniquement parce qu'elle est « mergeable » : lire le diff, vérifier les migrations, les politiques RLS, les tests et les conflits fonctionnels.
6. Ne jamais déclarer une fonctionnalité opérationnelle sur la seule base d'un test statique. Distinguer test unitaire, SQL isolé, smoke test navigateur, vérification du site public et transaction réelle.
7. Ne jamais lancer de paiement réel, modifier de solde réel, rejouer une migration financière ou changer des secrets pour tester.
8. Après un merge, attendre tous les workflows et vérifier le site public. Une fusion GitHub n'est pas à elle seule une preuve de déploiement.
9. Garder les clés, jetons, mots de passe, secrets et données personnelles hors de ce carnet et des commits publics.
10. Ajouter une entrée datée dans « Journal des sessions » à chaque avancée importante, y compris les échecs et les points non vérifiés.

L'utilisateur a donné carte blanche pour poursuivre, corriger, tester, fusionner et publier automatiquement lorsque les contrôles sont satisfaisants. Ne pas lui redemander une autorisation déjà accordée. En revanche, ne pas contourner une sécurité, ne pas prendre de risque financier et ne pas prétendre avoir validé un parcours que l'agent ne peut pas réellement tester.

## 1. État GitHub connu au 10 décembre 2026

- Dépôt public officiel : `princemacy/Valex-boutique-`.
- Le dépôt privé `princemacy/Valex-boutique` n'est pas la source de publication.
- Branche de production : `main`.
- HEAD de `main` vérifié : `1ce4a4162e752e7b2b6a9b12de76395f998cbce3`.
- Commit : « Enable support-ticket attachments and AI-to-human handoff (v2) (#108) ».
- Domaine officiel : `https://valexboutique.store`.
- Publication : Cloudflare Workers Builds connecté au dépôt public et à `main`. Les branches de travail et PR ne sont pas censées déployer la production.
- Entrée Worker : `site/_worker.js`, déclarée dans `wrangler.toml`; assets dans `site/`.
- Backend : Supabase. Projet référencé dans le code : `amigpgmtbyfobbcjlave`.
- Firebase est également configuré selon l'utilisateur; son usage exact doit être relu dans le code avant toute modification.
- Kobara est le prestataire de paiement mentionné dans les décisions produit. Le README indique que le checkout est configuré en mode live, mais aucune transaction réelle n'a été lancée pendant l'audit documenté : le parcours paiement → webhook → commande → portefeuille doit donc encore être validé avec un protocole de test contrôlé et sans débit réel.

### Workflows du dernier commit

Sur le SHA `1ce4a4162e752e7b2b6a9b12de76395f998cbce3`, les quatre workflows suivants sont terminés avec succès le 10/12/2026 :
- Verify — run `48514189831` — success.
- Partner migration isolated SQL — run `48514189514` — success.
- AI quota isolated PostgreSQL — run `48514189432` — success.
- VAlex Worker UI smoke tests — run `48514189383` — success.

Cela confirme les contrôles automatisés de ces workflows sur ce commit. Cela ne prouve pas, à lui seul, que chaque parcours réel (authentification, emails, paiements, transferts, médias, notifications ou expérience sur tous les téléphones) est validé.

## 2. Changements déjà fusionnés et à ne pas refaire sans raison

### 2.1 Correctifs de continuité récents

Les éléments suivants ont été rapportés comme fusionnés dans les sessions précédentes; les derniers commits du dépôt restent la source d'autorité :
- PR #93 : isolation de l'historique des conversations IA par compte/utilisateur.
- PR #89 : durcissement de la sécurité de l'AI Hub, contrôle des rôles et de l'historique de confiance, protection du QG.
- PR #108 : pièces jointes dans les tickets d'assistance et transfert/escalade d'une conversation IA vers un humain. Merge commit : `1ce4a4162e752e7b2b6a9b12de76395f998cbce3`. Le diff prévoit stockage privé, liens signés de courte durée et validation des chemins de fichiers.
- Migration et interface du transfert interne du portefeuille acheteur : la migration de frais 0,5 % est présente sur `main`; le fichier repéré est `supabase/migrations/20261210010550_buyer_wallet_internal_transfer_fee_050.sql`. L'interface principale avait été comparée à la branche de PR #79 et déclarée identique. Relire la migration et le code actuel avant toute conclusion détaillée.

Autres travaux annoncés comme déjà fusionnés dans les précédentes sessions :
- navigation SPA responsive;
- handshake/récupération de l'iframe du portefeuille acheteur;
- compression d'images sur mobile;
- quota IA gratuit atomique;
- routage Free/Pro de l'AI Studio;
- monitoring navigateur Sentry avec précautions de confidentialité;
- consentement Firebase Analytics;
- corrections antérieures de l'interface et du Worker.
Ces éléments doivent être considérés comme historiques confirmés par les rapports précédents, mais leur fonctionnement actuel doit être testé si une modification touche leur zone.

### 2.2 Historique antérieur utile

Le fichier `HANDOFF_FOR_CHATGPT.md` contient une passation détaillée de novembre 2026. Il documente notamment :
- Workers Builds comme unique publication de production; suppression de l'ancien workflow de publication concurrent.
- Worker serveur `site/_worker.js`, assets statiques et configuration Wrangler.
- correction de l'exposition potentielle de `_worker.js` comme asset public;
- CSP et synchronisation du hash du script inline;
- PWA/service worker, cache limité aux assets statiques versionnés, blocage des mutations Supabase hors ligne;
- vraies réponses 404 pour produits/boutiques inconnus, routes À propos/FAQ et sitemap;
- garde-fou de chargement après 12 secondes;
- neutralisation des erreurs exposées au visiteur;
- restrictions d'accès aux données financières, dont `fee_config`, et exigence AAL2 pour l'accès owner/admin;
- deux migrations de production du 25/11/2026 : `20261125113318` (ad_home) et `20261125113651` (finance RLS). Elles sont documentées comme déjà appliquées à cette date. Ne jamais les rejouer sans inspection de l'historique Supabase et vérification de leur état.
- le rapport historique indiquait une boutique réelle en statut `pending`, aucune campagne publicitaire active et 8 emplacements publicitaires payants actifs. Ces chiffres sont datés et ne doivent pas être présentés comme état actuel sans lecture récente.

Consulter `HANDOFF_FOR_CHATGPT.md` et `DEPLOYMENT.md` pour le détail historique des preuves, des limites d'accès Cloudflare et de la procédure de retour arrière.

## 3. Décisions produit et règles métier à préserver

### 3.1 Positionnement et périmètre
VAlex est une marketplace haïtienne : comptes acheteurs et vendeurs, boutiques, produits physiques et numériques, formations/services, commandes, livraison, paiement, messagerie, modération/validation des vendeurs, assistance, portefeuille, programmes partenaires/influenceurs et assistants IA.

Le projet a évolué d'un prototype local HTML/localStorage vers un site connecté à Supabase et publié par Cloudflare. Des anciens prototypes autonomes/hors ligne existent dans l'historique; ne pas les confondre avec la version de production actuelle.

### 3.2 Design et expérience
- Préférence actuelle : design professionnel, majorité blanche, palette limitée à 3 ou 4 couleurs maximum; identité sobre avec accents dorés.
- Ancienne charte documentée : `#F5B400`, `#0F1115` et blanc. Des fichiers récents de l'AI Studio emploient blanc, bleu nuit et or. Vérifier la charte réellement appliquée avant de normaliser.
- Les logos ne doivent pas apparaître inutilement partout ni prendre trop d'espace. L'utilisateur a signalé que le logo apparaissait partout et souhaitait le retirer des zones où il n'apporte rien.
- Les skeletons doivent correspondre au rendu final, sans écran bloqué ni chargement infini.
- L'interface doit rester adaptée au mobile.
- L'utilisateur préfère conserver les cartes, publicités, couleurs et éléments visuels qu'il a explicitement approuvés, sauf demande contraire.
- Ancienne demande : navigation basse à cinq onglets, dont Vidéos; à vérifier dans le site actuel avant de modifier.

### 3.3 VAlex Pro et assistants IA
- VAlex Pro doit contenir une expérience Pro vendeur ET une expérience Pro acheteur. L'utilisateur a insisté pour que les deux existent, pas seulement côté vendeur.
- Décision IA exprimée : six assistants, trois gratuits et trois Pro; quotas renouvelables pour Pro et crédits achetables. Les usages évoqués comprennent aide acheteur, aide boutique/vendeur et assistant/studio d'image.
- L'upload et le téléchargement d'images dans l'assistant image sont des besoins fonctionnels.
- La nomenclature des personas évolue : une PR récente (#110) propose Maky/Vira pour comptes standards et Macy/Ulyss pour comptes VAlex Pro, avec Luma pour le studio photo. Ne pas confondre avec d'anciens noms (Naya, Kanel, etc.) : vérifier la version fusionnée avant de modifier le routage.
- L'utilisateur a récemment signalé que les modifications IA n'étaient pas visibles dans le site. Il faut tester le vrai endpoint `/ai-studio`, les personas affichées, les personas envoyées au backend, les permissions Free/Pro, les quotas et les pièces jointes.
- Les données d'historique des conversations doivent rester isolées par propriétaire; aucun historique global ou d'un autre compte ne doit apparaître.
- Les messages envoyés au support par l'IA ne doivent pas pouvoir être forgés depuis le client; le backend doit contrôler le propriétaire, le rôle, la conversation et les pièces jointes.

### 3.4 Paiements, portefeuilles et commissions
Décisions utilisateur à préserver :
- frais VAlex de 0,5 % sur les transferts internes;
- les transactions passant par Kobara peuvent supporter 3,9 % de frais Kobara + 0,5 % VAlex = 4,4 % au total;
- ne pas appliquer deux fois les frais; le 0,5 % de transfert interne ne doit pas être ajouté une seconde fois à un paiement Kobara déjà soumis au calcul de frais convenu;
- les libellés et calculs doivent être cohérents, la devise affichée doit être vérifiée partout et aucun montant ne doit être altéré silencieusement.
- La version actuelle de la migration interne repérée est `20261210010550_buyer_wallet_internal_transfer_fee_050.sql`. Vérifier les contraintes, fonctions, grants, RLS, idempotence et calculs d'arrondi directement dans ce fichier et les tests.
- Ne jamais tester avec un solde réel, une vraie transaction ou un retrait réel.
- Le portefeuille acheteur avait été signalé inaccessible dans une conversation précédente. Le handshake iframe et une page portefeuille en lecture seule avaient ensuite été mentionnés. Refaire le parcours complet acheteur sur mobile et vérifier les liens depuis le tableau de bord.
- Le portefeuille vendeur, le portefeuille partenaire/influenceur, les retraits, les transactions, les soldes bloqués/libérables et l'historique doivent être rapprochés de la base de données et des règles d'autorisation.
- Le portefeuille acheteur en lecture seule et les fonctions de paiement effectives ne doivent pas être confondus.

### 3.5 Sécurité et confidentialité
- Séparation stricte frontend/backend; ne jamais faire confiance à un rôle, montant, historique, statut ou identifiant fourni uniquement par le client.
- QG (quartier général / panneau d'administration) distinct, privé et non exposé au public; accès admin avec MFA/AAL2 (TOTP ou mécanisme équivalent), contrôles côté serveur et journalisation.
- RLS restrictive et testée pour chaque table contenant des données personnelles, financières, conversations, pièces jointes ou tokens.
- Vérifier que les politiques de lecture/écriture ne permettent pas de lire les données d'un autre utilisateur.
- Les pièces jointes support doivent rester dans un bucket privé, avec validation de chemin et URL signée à durée courte.
- Ne jamais enregistrer secrets, tokens Cloudflare, clés service_role, credentials Kobara ou données client dans le frontend, GitHub public, les logs ou ce carnet.
- Le consentement Analytics doit être respecté : après acceptation/refus, la bannière doit disparaître, le choix doit persister au rechargement et aucun raccourci flottant permanent ne doit réapparaître. Les préférences doivent rester accessibles depuis la page Confidentialité.
- Le monitoring et l'analytics ne doivent pas aspirer les messages, tokens ou données personnelles.
- Les anciens rapports mentionnent TLS 1.2 minimum, HSTS, CSP, règles gérées Cloudflare et previews/workers.dev désactivés; revérifier la configuration en vigueur avant de s'y fier.
- Les clés publiques Supabase visibles ne sont pas des secrets d'administration, mais restent soumises aux politiques RLS. Aucune clé service_role ne doit être exposée.

## 4. Bugs signalés par l'utilisateur — à vérifier un par un

1. **Consentement / confidentialité** : le petit panneau/bouton de confidentialité reste visible après acceptation. Il doit disparaître après acceptation OU refus; la préférence doit persister. L'utilisateur a répété que ce comportement n'est pas acceptable.
2. **Modifications IA invisibles** : les changements dans les assistants ne sont pas visibles côté utilisateur. Vérifier le vrai HTML servi par le Worker, les assets, le cache, la route `/ai-studio`, le menu, les noms affichés et le payload envoyé.
3. **Animation du logo de chargement** : demande d'une petite animation lors du chargement. PR #109 propose une animation légère et le respect de `prefers-reduced-motion`.
4. **Logo trop présent** : le logo apparaît partout et prend de la place; réduire les occurrences aux emplacements utiles. Ne pas supprimer le branding essentiel.
5. **Portefeuille acheteur** : ancien signalement de page inaccessible; le parcours doit être retesté.
6. **Espace partenaire** : ancien bug où cliquer sur « Espace partenaire » renvoyait à l'accueil. Une smoke test de route partenaire existe maintenant, mais vérifier le parcours connecté et les permissions.
7. **Emails de confirmation** : l'utilisateur a signalé qu'ils n'étaient pas envoyés. Un correctif historique dans `site/index.html` commit `a81dbd374d5dcef978b7215590d6deae9fd6576e` différenciait inscription/session et ajoutait « Renvoyer la confirmation » via `supabase.auth.resend()`. Le vrai envoi dépend d'une configuration SMTP transactionnelle externe. Tester avec une adresse contrôlée, sans prétendre que SMTP est prêt.
8. **Envoi d'images** : ancien signalement d'impossibilité d'envoyer des images. PR #108 ajoute des pièces jointes support; cela ne prouve pas que tous les assistants, messages ou formulaires peuvent envoyer des images. Tester chaque flux séparément.
9. **Commandes, remboursements, livraison et acceptation vendeur** : PR #8 est encore ouverte (voir section 5); vérifier les règles de délai, remboursements automatiques, statuts et statistiques avant toute fusion.
10. **TikTok** : intégration TikTok Login Kit / publication vidéo demandée; PR #44 encore ouverte. Permissions et revue plateforme restent à vérifier.
11. **Design** : le site doit rester majoritairement blanc, professionnel et cohérent; ne pas introduire trop de couleurs ou des logos redondants.
12. **Publication** : l'utilisateur a déjà connu des 404, écran bloqué sur logo et versions incohérentes. Après chaque merge, vérifier la version réellement servie, le code HTTP, la console, les routes critiques et les assets chargés.

Les signalements anciens ne prouvent pas que les bugs sont encore présents; ils sont des scénarios de régression obligatoires.

## 5. Pull requests ouvertes repérées le 10/12/2026

Ne pas supposer que ces PR sont toujours ouvertes ou à jour. Recharger GitHub avant action.

| PR | Sujet | État observé | Décision de continuité |
|---|---|---|---|
| #110 | Personas IA visibles + cycle de consentement confidentialité | Open, mergeable=true, tête `b36bb978bcd8a40b937d550860fbf9d0a7a6dd03` | Priorité élevée. Le diff ajoute tests Playwright pour Maky/Vira, Macy/Ulyss, routage Pro, persistance du consentement et disparition du raccourci. Lire tout le diff et exécuter les checks avant merge. |
| #109 | Consentement, accès AI Studio, animation du logo de chargement | Open, mergeable=true, tête `e6b642e371bf21c09e6b6d9ca16d7eb07da08c0e` | Recoupe #110 sur le consentement. Ajoute aussi un point d'entrée AI Studio et une animation de logo/favicon. Comparer les deux PR et combiner sans écraser les changements. |
| #106 | Optimisation RLS `auth.uid()` wallets/influenceurs | Open, mergeable=false, tête `79d9135eeaff484f733db3cfd1a849190c6bd280` | Ne pas fusionner à ce stade. La revue Codex a échoué par limite d'usage, donc pas de revue réussie. Lire la migration complète et comparer exactement les huit politiques existantes avant de rebaser. |
| #102 | Respect du délai Supabase 60 s pour email de récupération | Open, mergeable=false, tête `9f235b2d906cc5903dd3953398805871a9fbc42e` | Ne pas fusionner à ce stade. Le smoke test simule `/auth/v1/recover`, il ne prouve pas l'envoi SMTP. Vérifier la logique de cooldown, le CSP et les tests; rebaser après validation. |
| #44 | TikTok Login Kit / vidéo de démonstration | Open | Vérifier permissions, callback, stockage des tokens et conformité TikTok; ne pas exposer les tokens. |
| #31 | Programme Ambassadeur, profils et assistance | Open | Peut chevaucher PR #108 (pièces jointes/handoff). Comparer avant toute action; ne pas réintroduire l'ancien code. |
| #23 | Diagnostic alertes npm | Open | Lire le rapport, distinguer vulnérabilités directes/transitives, sévérité et chemins de production; corriger sans upgrade aveugle. |
| #8 | Acceptation vendeur 24 h, remboursement automatique, statistiques publiques | Open | Sujet financier/commande à haut risque. Vérifier transactions atomiques, états, délais, RLS et idempotence en base isolée. |

### Point important sur les revues automatiques
Les commentaires des PR #102 et #106 indiquaient que la revue Codex n'a pas pu se terminer et que la limite d'utilisation était atteinte. « Review failed » dans ce contexte ne veut pas dire qu'une vulnérabilité a été confirmée; cela veut dire qu'aucune revue automatique concluante n'a été fournie. Il faut une revue manuelle du code et les tests CI.

## 6. Travaux détaillés restant à accomplir

### P0 — sécurité, intégrité des données, argent
- Revalider le schéma Supabase et l'historique des migrations; identifier précisément lesquelles sont déjà appliquées.
- Auditer les tables de portefeuilles acheteur/vendeur/partenaire, top-ups, transactions, transferts, retraits, commandes, paiements, remboursements et challenges.
- Contrôler RLS pour anon/authenticated/service_role, privilèges SQL, fonctions SECURITY DEFINER, search_path, contrôle de rôle et AAL2.
- Vérifier l'idempotence des paiements, transferts, webhooks et remboursements; une répétition de requête doit être sûre.
- Vérifier atomicité et concurrence : aucun double débit/crédit, aucun solde négatif, aucun auto-transfert, aucun contournement sender/recipient bloqué.
- Tester frais 0,5 % et 4,4 % selon le canal, devise, arrondis et libellés. Ne pas changer les règles métier sans preuve.
- Tester les URL signées des pièces jointes, limites de taille/type, accès inter-utilisateurs et expiration.
- Auditer l'accès QG/admin et le MFA/AAL2.
- Aucun test ne doit utiliser de vraies transactions ni les soldes des clients.

### P1 — parcours utilisateur et fonctionnalités centrales
- Auth : inscription, confirmation, renvoi, connexion, récupération de mot de passe, déconnexion, session expirée, changement de compte.
- Portefeuille acheteur : entrée depuis dashboard, affichage solde/historique, transferts, retraits (simulation), erreurs et états vides.
- Portefeuille vendeur et partenaire/influenceur : solde, commissions, transactions, retraits, permissions.
- Espace partenaire : navigation directe, refresh URL, session, rôle, profil et opérations.
- Support : création ticket, historique isolé, upload pièce jointe, lien signé, transfert IA → humain, réponse agent.
- AI Studio : entrée visible, chargement, personas, droits Free/Pro, quotas, crédits, historique isolé, image upload/download, erreurs et Sentry.
- Commande : panier, checkout, paiement, webhook, confirmation, code réception, livraison, validation acheteur/vendeur, litige, remboursement.
- Médias : upload images produits et images conversationnelles, compression, formats, limites, droits de lecture.
- Emails transactionnels : confirmation, récupération, commande, paiement, livraison, support; config SMTP et délivrabilité.
- Notifications et push : consentement, permission navigateur, service worker, tokens et suppression.
- Mobile : tester Android petit écran et viewport desktop; pas seulement une seule largeur Playwright.

### P2 — expérience, contenu et performance
- Appliquer le design blanc majoritaire, 3–4 couleurs maximum, accents dorés cohérents.
- Éliminer logos redondants, éviter les headers trop hauts, conserver le logo aux points d'identité utiles.
- Skeletons conformes aux composants finaux; animation discrète du chargement avec respect de la réduction des mouvements.
- Contrôler le consentement Analytics à chaque visite et le lien vers Confidentialité.
- Contrôler les liens et routes profondes, le bouton retour, refresh, 404/500, cache et PWA.
- Contrôler accessibilité : labels, focus, contraste, navigation clavier, zones tactiles et lecteurs d'écran.
- Vérifier la taille des images, lazy loading et temps de chargement sur connexion lente.

### P3 — intégrations et exploitation
- TikTok Login Kit et éventuelle publication vidéo; demander uniquement les scopes nécessaires.
- Firebase : usage réel (Analytics, push ou autre), consentement, configuration et séparation environnements.
- Sentry : erreurs frontend/backend, masquage données personnelles, source maps privées.
- Cloudflare : Workers Builds, domaine, DNS, cache, CSP, WAF, logs et rollback.
- Supprimer ou corriger les alertes npm confirmées; maintenir package-lock et actions GitHub.
- Mettre à jour les procédures de support, modération, remboursement, litige et réponse aux incidents.

## 7. Matrice de validation — ne pas confondre les niveaux

Pour chaque fonctionnalité, noter la preuve exacte et la date :
- **Code présent** : fichier/commit identifié.
- **Test statique** : assertions ou syntaxe; ne prouve pas le comportement réel.
- **Test unitaire** : logique isolée.
- **Test SQL isolé** : migration/fonction testée sur base éphémère; ne prouve pas l'application en production.
- **Smoke test navigateur** : parcours automatisé, parfois avec API simulée; préciser ce qui est mocké.
- **Production HTTP** : réponse du domaine public et assets réellement servis.
- **Production fonctionnelle** : test de parcours réel sans action financière risquée.
- **Validation propriétaire** : l'utilisateur confirme sur son appareil et son compte.

Toujours indiquer les mocks. Un test de récupération email avec réponse simulée `Email sent` valide le cooldown côté interface, pas l'arrivée d'un email. Un test de paiement en sandbox ne valide pas la production Kobara.

## 8. Historique des décisions et précisions floues

- Au début, VAlex était un prototype en un seul `index.html`, avec données `localStorage`, parcours vendeur en cinq étapes, téléphone haïtien +509 et sélection département → ville. Cette architecture est historique, pas la base de production actuelle.
- L'utilisateur a demandé une version autonome hors ligne à une étape antérieure. Cette demande appartenait à un contexte prototype distinct; la production actuelle utilise Cloudflare et Supabase. Ne pas débrancher la base pour revenir au localStorage.
- Les noms de versions V03, V9, V91, V92, V98, V101, V109, V120, V123, V124, V125, V126, V132, V187, V196, V197 ont été mentionnés lors d'anciens essais. Ils ne constituent pas des références Git fiables. Utiliser SHA Git, commit et build Cloudflare, jamais seulement un numéro de version conversationnel.
- L'utilisateur a évoqué une archive `valex-correctifs-2026-12-06.zip` et 64 tests passants dans un contexte précédent. Son contenu et son intégration doivent être vérifiés; ne pas supposer que ces tests sont ceux du dépôt actuel.
- Des migrations et secrets ont été configurés au fil des conversations dans Supabase, Cloudflare, Kobara et Firebase. Les valeurs secrètes ne sont pas consignées ici; les noms de variables peuvent être retrouvés dans les environnements sécurisés, jamais en demandant à l'utilisateur de les coller dans le chat.
- L'utilisateur a mentionné que Kobara merchant est vérifié en production et que les paiements MonCash/NatCash/cartes sont importants. La disponibilité exacte des fonctions marketplace, split payment ou escrow doit être confirmée auprès de la documentation/du compte Kobara avant d'implémenter un flux.
- L'utilisateur a souhaité un espace de contrôle QG privé, non publié et protégé. Ne jamais placer le QG dans les routes publiques ou les assets clients.
- Les promotions de prix doivent distinguer prix unitaire et prix partagé/réduit sans falsifier le prix réellement débité.
- Les challenges influenceurs et leur wallet ont été mentionnés comme migrés; frais de 10 % sur challenges signalés comme validés dans une session antérieure. Vérifier la migration et les fonctions avant de supposer que cette règle est encore active.
- Le programme partenaire/ambassadeur, la validation des vendeurs, les profils, la publicité payante, les commandes, la livraison et les remboursements ont plusieurs versions successives. Toujours comparer les migrations et fonctions en place avant de réutiliser un ancien plan.

## 9. Protocole de travail à appliquer

Pour chaque bug :
1. Reproduire ou confirmer avec un test précis.
2. Trouver le code source réellement servi et la fonction backend correspondante.
3. Identifier cause racine; ne pas ajouter un contournement visuel qui masque un problème serveur.
4. Corriger dans une branche isolée, petit périmètre.
5. Ajouter un test de régression qui échoue avant le correctif.
6. Lancer `npm ci`, `npm run check`, `npm test`, `npm run dry-run` si pertinent, et les workflows CI ciblés.
7. Pour SQL, exécuter uniquement sur base de test isolée; inspecter les policies et contraintes; ne pas rejouer une migration de production.
8. Revoir les diffs de sécurité et de CSP.
9. Fusionner uniquement quand le diff et les checks sont satisfaisants.
10. Attendre le build Cloudflare sur `main`, puis vérifier `https://valexboutique.store`.
11. Vérifier routes et comportements ciblés, noter ce qui reste non testé.
12. Mettre à jour ce carnet dans le même cycle de travail.

## 10. Journal des sessions

### 2026-12-10 — PR #108 et état du dépôt
- Fusion de PR #108 confirmée; merge SHA `1ce4a4162e752e7b2b6a9b12de76395f998cbce3`.
- Objet : pièces jointes support, stockage privé/liens signés temporaires et handoff IA vers humain.
- Les quatre workflows GitHub sur le merge sont maintenant terminés avec conclusion success : Verify, Partner migration isolated SQL, AI quota isolated PostgreSQL, VAlex Worker UI smoke tests.
- HEAD main confirmé sur le même SHA.
- PR #110 et #109 ouvertes et mergeable=true; chevauchement sur consentement. #110 traite les personas IA et tests du cycle de consentement; #109 ajoute aussi accès AI Studio et animation logo. À intégrer sans écraser l'un ou l'autre.
- PR #106 et #102 ouvertes mais mergeable=false. Les revues Codex n'ont pas abouti à cause de limites d'usage; ne pas les présenter comme approuvées.
- PR #44, #31, #23, #8 encore ouvertes au moment du relevé.
- Aucun test transactionnel réel ni test SMTP réel n'a été effectué pendant cette vérification.

### 2026-12-10 — création du carnet central
- Objectif : conserver l'état du projet, les décisions, les corrections déjà fusionnées, les bugs, les PR ouvertes et les tâches restantes dans un fichier versionné lisible par les futures sessions.
- Ce carnet doit être enrichi au lieu d'être remplacé par une nouvelle note concurrente.

## 11. Liens de référence

- Site : https://valexboutique.store
- Dépôt public : https://github.com/princemacy/Valex-boutique-
- Branche main : https://github.com/princemacy/Valex-boutique-/tree/main
- Passation historique : https://github.com/princemacy/Valex-boutique-/blob/main/HANDOFF_FOR_CHATGPT.md
- Déploiement : https://github.com/princemacy/Valex-boutique-/blob/main/DEPLOYMENT.md
- PR #110 : https://github.com/princemacy/Valex-boutique-/pull/110
- PR #109 : https://github.com/princemacy/Valex-boutique-/pull/109
- PR #106 : https://github.com/princemacy/Valex-boutique-/pull/106
- PR #102 : https://github.com/princemacy/Valex-boutique-/pull/102
- PR #108 fusionnée : https://github.com/princemacy/Valex-boutique-/pull/108

---
**Règle finale :** si une information est incertaine, la conserver avec l'étiquette « à vérifier » au lieu de la supprimer ou de l'affirmer. Le carnet doit toujours refléter l'état du code et des services, pas les espoirs de déploiement.


### 2026-12-10 — Durcissement de la chaîne média et prévention des récidives
- Les images produits et logos non publiés doivent rester dans le bucket privé `media-staging` jusqu'à approbation AAL2.
- Les six médias historiques en attente (4 produits, 2 boutiques) ont été déplacés dans `media-staging`; ils restent `pending`, sans suppression ni approbation automatique.
- Six objets publics historiques non référencés ont été déplacés en quarantaine privée et consignés dans `media_orphan_quarantine`. Les médias publics référencés ont été conservés.
- Aucun média `pending` ne reste dans `product-images` ou `shop-logos`; aucun objet public orphelin n'est retourné par le scanner actuel.
- Audit complémentaire : les anciennes politiques Storage UPDATE/DELETE autorisaient encore des mutations authentifiées sur `product-images` et `shop-logos`. La PR #128 remplace ces règles afin que les mutations authentifiées ne couvrent plus que `product-videos`; la modération serveur conserve le contrôle des images.
- Audit complémentaire : les deux fonctions de quarantaine avaient une expression Bearer sur-échappée, un CORS wildcard et un fallback vers la service-role key pour le client utilisateur. La PR #128 corrige ces trois points et ajoute des tests de non-régression.
- La PR #128 ajoute cinq contrôles au `run_monitor()` déjà planifié chaque minute : pending public, objets publics non référencés, fichiers staged manquants, fichiers staging non suivis et files de modération anciennes (orange après 24 h, rouge après 72 h). Le contrôle est uniquement détectif et n'effectue aucun déplacement ni suppression.
- Les deux migrations de politiques et de surveillance ont été validées par exécution transactionnelle `BEGIN/ROLLBACK` sur la base de production; elles ne sont pas appliquées par ce test.
- La CI sur la tête de la PR #128 : `Verify`, test SQL partenaire et test SQL quota ont réussi; le smoke test Worker est encore en cours au dernier contrôle.
- Protection GitHub de `main` : toujours non confirmée / non configurée. L'API de protection renvoie 403 à l'intégration. Ne pas prétendre que les merges sont protégés par des checks obligatoires; une action d'administration GitHub reste requise.
- Après fusion : appliquer les deux migrations, déployer les deux fonctions de quarantaine, vérifier le build Cloudflare sur `main`, exécuter `run_monitor()` et contrôler les alertes. Ne pas annoncer la protection active avant ces vérifications.

- Audit supplémentaire : la policy `media_staging_owner_insert` n'exigeait qu'un dossier au nom de l'utilisateur. La PR #128 ajoute une vérification de la ligne `media_assets` pending, de `uploaded_by=auth.uid()`, du chemin autorisé et du droit boutique/délégué avant l'upload. Cela empêche de contourner le quota par un upload direct dans le bucket privé.
- La migration `20261210144000_require_media_asset_before_staging_upload.sql` a passé un dry-run transactionnel sur le schéma de production (`BEGIN/ROLLBACK`), sans changement persistant.

- PR #129 ajoute une contrainte PostgreSQL empêchant qu'une image produit/boutique en statut `pending` ou `quarantined` soit enregistrée dans un bucket public. Le contrôle est complémentaire aux politiques Storage et à la réservation de quota. Dry-run transactionnel effectué; zéro ligne actuelle ne viole cette règle. Fusion/déploiement en attente des checks.


### 2026-12-10 — État final après fusion et déploiement du durcissement média
- PR #128 fusionnée : commit `739fe97c9245f57d65aaab69e2b608bcb91f5340`.
- Migrations production appliquées : `20261210142000_lock_public_image_mutations`, `20261210143000_monitor_media_integrity`, `20261210144000_require_media_asset_before_staging_upload`.
- Fonctions Edge actives avec vérification JWT : `valex-media-moderation` v8, `valex-media-quarantine` v3, `valex-media-orphan-quarantine` v3.
- Build Cloudflare du commit #128 réussi; Worker `valexboutique` déployé à 100 %.
- PR #129 fusionnée : commit `c27c65c57930ffb58dec7dcbec4a2e4e0c9a4de0`. Migration `20261210145000_require_private_pending_image_state` appliquée.
- Invariant PostgreSQL actif : les images produit/boutique pending ou quarantined ne peuvent pas être en bucket public; les images approved ne peuvent pas rester dans le bucket privé.
- Build Cloudflare du commit #129 réussi; Worker déployé à 100 % (version `99f761ba-bbd1-4811-bb07-c5562a6c5834`).
- Vérifications production : 0 média pending public; 6 médias pending privés; 0 objet public non référencé; 0 média staged sans fichier; 0 fichier staging non suivi; 0 état média image invalide.
- Les 6 médias historiques restent privés et non approuvés. Quatre sont en attente depuis plus de 72 h; l'alerte rouge `media_pending_stale` est ouverte pour intervention humaine.
- Le cron `valex-monitor` (job 13, chaque minute) fonctionne : les 10 dernières exécutions contrôlées ont réussi. Le moniteur retourne `telegram=absent`; les secrets Telegram ne sont pas configurés, donc l'alerte reste dans `monitor_alerts`/QG sans notification Telegram.
- CI sur le commit #129 : Verify, SQL quota, SQL partenaire et smoke test Worker UI ont réussi.
- Protection de branche `main` : toujours à faire par un administrateur GitHub. L'intégration disponible reçoit HTTP 403 sur l'API de protection. Issue #130 suit l'activation des règles et checks obligatoires.


---

## 2026-12-10 — Audit SECURITY DEFINER / RPC privilégiées (problème #3)

### Résultats de l'audit
- Avant correction : 25 fonctions SECURITY DEFINER du schéma public exécutables par `anon`; 213 exécutables par `authenticated`.
- Les 44 fonctions `admin_*` vérifiées comportent un contrôle `is_admin()`, sauf `admin_ai_provider_secret_set(text,text)`, qui est réservée à `service_role` (aucun droit EXECUTE pour anon/authenticated).
- `require_role(text[],boolean)` exige une identité Auth, vérifie le rôle et impose AAL2 lorsque le paramètre MFA est vrai.
- Les fonctions SECURITY DEFINER vérifiées ont un `search_path` fixé.
- Les fonctions d'écriture repérées sans référence directe à `auth.uid()` utilisent un garde de rôle (`require_role`, `is_owner`) ou une permission de délégation. `count_view` reste une écriture publique de télémétrie limitée par IP/fenêtre.
- Les avertissements du linter sur les 213 fonctions authentifiées ne constituent pas 213 failles démontrées : l'analyse statique ne prouve pas les gardes internes.

### Correction publiée et appliquée
Migration : `20261210134154_tighten_security_definer_rpc_grants`
Fichier : `supabase/migrations/20261210134000_tighten_security_definer_rpc_grants.sql`
Commit GitHub : `3fa56c53b1f91dd5277f93bfe402bb85598a53d0`

- Une première révocation anon sur les cinq helpers a été annulée après test, car les politiques RLS `TO public` en dépendent. La migration corrective `20261210135000_restore_rls_helper_anon_exec` leur accorde explicitement EXECUTE à anon/authenticated/service_role, sans grant hérité de PUBLIC.
- `shop_trust(uuid)` ne divulgue plus le nombre de sanctions aux visiteurs non propriétaires/non administrateurs : `strikes = null`.
- `admin_ai_provider_secret_set(text,text)` explicitement réservé à `service_role`.

### Tests après correction
- Privilèges SQL confirmés : les cinq helpers refusent `anon`, restent accessibles à `authenticated` et `service_role`.
- Test réel avec rôle `anon` : `is_admin()` renvoie permission denied.
- Test réel avec rôle `anon` : `shop_trust()` reste disponible et masque `strikes`.
- Test réel avec rôle `authenticated` AAL1 non-administrateur : `admin_decide_pro()` échoue avec « Réservé au QG ».
- Security Advisor : avertissement anon SECURITY DEFINER réduit de 25 à 20.

### Reste à fermer
- Les 20 RPC anon restantes sont des contrats publics (catalogue, profils publics, agrégats, télémétrie, feedback, disponibilité du nom et suivi de commande). Elles restent à tester individuellement avec des entrées valides/invalides et limites anti-abus.
- Le suivi commande `order_by_paycode(text)` reste un endpoint public à code court et doit faire l'objet d'une revue dédiée du code de suivi et du rate-limit.
- Les 214 fonctions SECURITY DEFINER accessibles à `authenticated` doivent être conservées uniquement si leur garde d'identité, rôle, propriété ou délégation est démontrée. Le linter les signale même lorsque le contrôle est dans le corps.
- Ne pas révoquer globalement EXECUTE : cela casserait des parcours métier et les politiques RLS.
- L'issue GitHub #56 reste ouverte jusqu'à la fin des tests de contrat et de la revue du suivi commande.


### Correctif de compatibilité RLS — même audit
La première restriction anon des cinq helpers a révélé un effet de bord pendant les tests : plusieurs politiques RLS `TO public` appellent ces fonctions. Les requêtes anon sur profiles, shops, orders, order_items, order_events, shop_delivery, shop_payment, strikes, etc. renvoyaient alors `permission denied`.

Cette restriction a été corrigée immédiatement avant clôture :
- Migration `20261210135000_restore_rls_helper_anon_exec` appliquée.
- Fichier `supabase/migrations/20261210135000_restore_rls_helper_anon_exec.sql`.
- Commit : `ed6c3498b8ad4735984354aa9802286c66233965`.
- Les cinq helpers sont maintenant accordés explicitement à `anon`, `authenticated` et `service_role`, sans privilège hérité de `PUBLIC`.
- Test post-correctif : 20 lectures anon sur les tables couvertes par ces politiques réussissent à nouveau.
- `is_admin()` continue de retourner false pour anon; les helpers de propriété renvoient false/null sans utilisateur authentifié.
- Le comptage Security Advisor anon revient donc à 25 avertissements attendus, car ces helpers sont nécessaires à l'évaluation des politiques RLS publiques.

Conclusion : ne pas tenter de réduire le nombre d'avertissements par révocation aveugle. La séparation entre helpers utilisés par RLS et endpoints RPC directement publics doit être traitée via des wrappers SECURITY INVOKER / schéma privé dans une phase dédiée, avec tests de non-régression des politiques.


## 2026-12-10 — Audit SECURITY DEFINER / RPC (problème #3)

Audit de la surface RPC privilégiée Supabase effectué. Rapport détaillé : [docs/SECURITY_DEFINER_AUDIT_20261210.md](./SECURITY_DEFINER_AUDIT_20261210.md).

- 44 fonctions administratives SECURITY DEFINER vérifiées : aucune exécution anonyme ; 43 fonctions accessibles aux comptes connectés contiennent un contrôle d'authentification/autorisation explicite.
- Les 5 helpers RLS `can_see_order`, `is_admin`, `my_relay`, `owns_product`, `owns_shop` doivent rester exécutables par anon tant que des politiques RLS `TO PUBLIC` les appellent. Testés sous le rôle anon : résultats false/null, sans données privilégiées.
- 311 fonctions SECURITY DEFINER du schéma public ont un `search_path` épinglé ; anon/authenticated n'ont pas le droit CREATE sur le schéma public.
- Migrations appliquées : `20261210135108_restrict_anon_exec_on_internal_security_definer_helpers` puis `20261210135246_restore_anon_rls_helper_execution_after_policy_review`. La première tentative a été corrigée immédiatement après l'analyse des dépendances RLS.
- Avertissements Advisor restants : 25 RPC anonymes (surface publique à examiner fonction par fonction) et 214 RPC authentifiés (surface utilisateur/admin à tester par matrice de rôles). Ne pas faire de REVOKE global.
- Le changement des privilèges par défaut de `supabase_admin` a échoué avec permission denied ; reste à faire avec un rôle propriétaire. Les workflows GitHub déclenchés par ces commits sont en échec, mais les journaux n'étaient pas récupérables pendant l'audit.


## 2026-12-10 14:04 UTC — durcissement du suivi par code (problème #3)

- Nouvelle migration production : `20261210140325_strengthen_public_order_lookup_code_entropy`.
- Le code de suivi `orders.pay_code` passe de 6 à 8 chiffres aléatoires uniformes (rejection sampling), avec l'index unique existant conservé.
- `order_by_paycode(text)` accepte désormais exactement 8 chiffres et limite les tentatives à 3 par IP / 10 minutes.
- Le code de réception/livraison reste inchangé : ce n'est pas le même secret.
- Avant migration : 0 commande et 0 pay_code en production ; aucun code client existant n'a été invalidé.
- Test temporaire avec trigger sur table temporaire, transaction annulée : 100 codes générés, 100 uniques, tous à 8 chiffres.
- Tests anon transactionnels : mauvais formats refusés, code valide syntaxiquement mais inexistant retourne NULL, 4e tentative bloquée après 3.
- Matrice SQL simulée avec profils existants : propriétaire vendeur accepté, acheteur non propriétaire refusé, admin AAL1 refusé, admin AAL2 accepté. Ce n'est pas un test HTTP avec de vraies sessions.
- La voie nominale de suivi ne peut pas être testée en production car il n'existe encore aucune commande. Ne pas créer de commande réelle juste pour satisfaire le test.
- Issue #56 actualisée. Restent : sessions HTTP réelles multi-rôles, test nominal avec une commande de test contrôlée, et éventuelle refactorisation des RPC pour réduire les avertissements sans casser RLS.


## 2026-12-10 14:06 UTC — fermeture d'une RPC interne inutilement exposée

- `service_state(text)` n'est appelée que par `supabase/functions/valex-ai/index.ts` avec le client `admin` initialisé via `SUPABASE_SERVICE_ROLE_KEY`.
- Migration `20261210140541_restrict_service_state_to_service_role` appliquée et commitée.
- Permissions vérifiées : anon=false, authenticated=false, service_role=true.
- Security Advisor : avertissements SECURITY DEFINER réduits de 25 à 24 pour anon et de 214 à 213 pour authenticated.
- La protection contre les mots de passe compromis reste désactivée. L'organisation Supabase est sur le plan Free ; la documentation officielle réserve cette fonction au plan Pro et supérieur. Aucun contournement non supporté n'a été tenté.


- Test d'exécution : appels `service_state` refusés sous anon/authenticated et acceptés sous service_role ; transaction annulée.


- Note d'historique : les migrations `20261210135108` et `20261210135246` sont redondantes avec les migrations antérieures `20261210134154` et `20261210134615`. Elles ont été appliquées puis corrigées dans la même séquence ; l'état final des permissions correspond au design déjà audité. Aucun enregistrement métier n'a été modifié. Ne pas supprimer les versions déjà enregistrées dans l'historique Supabase.



## 2026-12-10 — Investigation approfondie des e-mails Auth (problème #7)

- Le workflow `.github/workflows/apply-auth-email-templates.yml` est présent sur `main`. Il est déclenché uniquement par `workflow_dispatch`, exige `confirm_production=APPLY`, checkout la branche `feature/valex-auth-email-alignment-20261207` et exécute `scripts/apply-auth-email-templates.mjs --apply` avec `secrets.SUPABASE_ACCESS_TOKEN`.
- Le script valide les limites de taille, applique les clés de modèles/notifications via `PATCH /config/auth`, puis relit les paramètres et compare chaque clé. Il ne modifie pas les paramètres SMTP.
- Les modèles HTML incluent le lien Supabase `{{ .ConfirmationURL }}`; les tests du dépôt vérifient leur présence et le fait que le jeton n'est pas dans le frontend.
- La documentation officielle Supabase confirme que le SMTP intégré n'est pas destiné à la production et limite l'envoi aux adresses autorisées de l'équipe. Pour envoyer aux clients, un SMTP personnalisé doit être activé dans Authentication > Emails > SMTP Settings (ou via Management API).
- Brevo transactionnel via Edge Functions/Vault est un circuit distinct; sa présence ne prouve pas que Supabase Auth utilise Brevo SMTP.
- L'intégration GitHub disponible dans cette session ne fournit pas `workflow_dispatch`; le connecteur Supabase ne fournit pas d'écriture de la configuration SMTP Auth. Aucun secret n'a été lu ou exposé et aucune configuration de production n'a été modifiée.
- Issue #55 mise à jour avec les preuves, le périmètre du workflow et les étapes restantes.

### Reste obligatoire avant clôture
1. Exécuter le workflow manuel avec `confirm_production=APPLY` et confirmer le read-back des modèles.
2. Dans Supabase Dashboard > Authentication > Emails > SMTP Settings, activer le SMTP personnalisé Brevo avec identifiants stockés dans le gestionnaire sécurisé (jamais dans Git/frontend/chat); From recommandé sur un domaine d'authentification vérifié.
3. Vérifier SPF, DKIM et DMARC, les redirect URLs Auth, et désactiver le click tracking qui pourrait altérer les liens de confirmation.
4. Tester sur une adresse externe contrôlée : signup, réception, ouverture du lien, confirmation, resend après le cooldown, recovery et réception finale. Vérifier les logs Auth et le statut d'envoi Brevo.

**Statut : non résolu / configuration de production non vérifiée.** Ne pas désactiver la confirmation e-mail pour contourner le problème et ne pas déclarer le correctif terminé sans preuve de réception réelle.


## 2026-12-10 — revue complémentaire des RPC SECURITY DEFINER

- Revue des 24 fonctions SECURITY DEFINER encore exécutables par `anon`. Les fonctions examinées sont classées comme helpers RLS, fonctions de vitrine/statistiques agrégées, disponibilité de nom, télémétrie/feedback, ou suivi de commande. Aucun retrait de privilège supplémentaire n'a été appliqué sans preuve qu'il est sûr.
- Vérifications ciblées des RPC sensibles authentifiées :
  - `refund_complete` exige `require_role(['admin','owner'], true)` avant toute écriture de remboursement.
  - `my_wallet_history` filtre le compte sur `auth.uid()`.
  - `relay_queue` filtre sur `my_relay()`, qui renvoie uniquement le relais du gestionnaire connecté.
  - `influencer_seller_pending_requests` filtre la boutique sur `shops.owner_id = auth.uid()` et les demandes sur `seller_id = auth.uid()`.
  - `staff_confirm_mfa` exige `is_owner()` et vérifie le facteur MFA confirmé du compte ciblé.
  - Les fonctions de portefeuille acheteur inspectées sont réservées à `authenticated` et utilisent l'identité de session.
- `shop_order_public_stats` et `shop_level` exposent des métriques agrégées de boutique, sans identifiants ni détails de commandes individuelles. `shop_trust` conserve la dissimulation des sanctions internes pour les visiteurs non propriétaires/non administrateurs.
- Le frontend `site/index.html` appelle directement `sb.rpc('order_by_paycode', {p_code: code})` depuis le parcours public « Payer pour quelqu'un ».
- `private.take_paycode_limit()` identifie les visiteurs anonymes uniquement avec `cf-connecting-ip`; si cet en-tête est absent ou invalide, la fonction refuse le suivi. Elle n'utilise pas `x-forwarded-for`, choix conservé pour éviter de faire confiance à une valeur falsifiable par le client.
- Recherche dans les journaux PostgREST/Edge des dernières 24 heures : aucun appel observé à `order_by_paycode`. La dépendance réelle à `cf-connecting-ip` sur le chemin Supabase public n'est donc pas encore validée par une session HTTP réelle. Ne pas modifier le limiteur avant un test navigateur anonyme contrôlé.
- Dernier workflow GitHub Verify consulté : job en échec avec `runner_id=0`, nom de runner vide et aucune étape exécutée. Cela indique un échec avant exécution des étapes, mais ne prouve pas la cause (les logs détaillés restent indisponibles).
- Aucun changement de schéma, de droits, de solde ou de données métier effectué pendant cette revue complémentaire.

### Vérifications encore bloquantes
1. Effectuer un appel anonyme HTTP contrôlé à `order_by_paycode` pour confirmer la présence de `cf-connecting-ip` sur le trajet réel du navigateur vers Supabase.
2. Exécuter les tests HTTP multi-rôles avec de vraies sessions acheteur/vendeur/influenceur/personnel.
3. Diagnostiquer pourquoi le runner GitHub ne démarre pas et obtenir les logs d'échec des workflows.


## 2026-12-10 — contrôle des privilèges par défaut et actualisation Advisor

- Contrôle SQL de `pg_default_acl` : pour les fonctions créées par le rôle `postgres` dans le schéma `public`, les privilèges par défaut ne donnent EXECUTE qu'à `postgres` et `service_role`. Les nouveaux RPC créés par les migrations sous ce rôle ne sont donc pas automatiquement ouverts à `anon`/ `authenticated`.
- Le rôle de plateforme `supabase_admin` conserve des ACL par défaut distinctes sur plusieurs schémas, dont `public`. Aucune modification de ses privilèges globaux n'a été tentée : cela toucherait potentiellement des objets gérés par Supabase.
- Nouveau relevé SQL/Advisor : 313 fonctions SECURITY DEFINER dans `public`, dont 24 exécutables par `anon` et 215 par `authenticated`. Le précédent relevé était à 213 authenticated ; deux fonctions d'administration liées au rapprochement des remboursements Kobara sont désormais présentes dans le périmètre.
- Inspection complète de ces deux RPC :
  - `admin_kobara_refund_reconcile(...)` appelle `require_role(['owner','admin'], true)` avant toute mutation comptable.
  - `admin_kobara_refunds_list()` appelle également `require_role(['owner','admin'], true)` avant de retourner la file ; les numéros de destination sont masqués.
- Aucun retrait de privilège n'est justifié pour ces deux fonctions. Le compteur Advisor augmente parce que ces RPC administratifs doivent être appelables par le rôle authentifié, puis contrôler le rôle métier à l'intérieur ; cela reste un avertissement de lint, pas la preuve d'un accès anonyme ou non autorisé.


### 2026-12-10 16:45 UTC — test réel de récupération de mot de passe (problème #7)
- L'utilisateur confirme avoir reçu l'e-mail après un test « mot de passe oublié » sur le site de production.
- Vérification des logs Supabase : `POST /recover`, action `user_recovery_requested`, HTTP 200 à 16:45:51 UTC; événement d'audit correspondant à 16:45:50 UTC avec le même request_id.
- Aucun échec Auth n'apparaît pour cette demande. La réception du message est confirmée par le retour utilisateur.
- Ce test valide le parcours de demande de récupération et la livraison vers le destinataire testé. Il ne prouve pas que les clients externes hors équipe Supabase peuvent recevoir les e-mails : le SMTP intégré Supabase peut limiter les destinataires aux membres de l'équipe. Il ne valide pas non plus la confirmation d'inscription, le renvoi de confirmation, ni la fin du changement de mot de passe après clic.
- Issue #55 mise à jour avec cette preuve et la portée limitée du test.
- À faire : tester une adresse externe non membre de l'équipe pour signup/confirmation et recovery, vérifier le clic et le changement réel du mot de passe, et confirmer si SMTP personnalisé est activé. Ne pas affirmer que Brevo SMTP est actif sans preuve de configuration.

**État du problème #7 : partiellement validé — recovery reçu; confirmation d'inscription et délivrabilité générale clients encore non vérifiées.**


## 2026-12-10 — test des deux RPC de rapprochement Kobara

- Test SQL transactionnel sous `SET ROLE authenticated`, avec les claims d'un profil acheteur simulé AAL1 :
  - `admin_kobara_refund_reconcile(...)` a été bloquée par `require_role(['owner','admin'], true)`.
  - `admin_kobara_refunds_list()` a été bloquée par le même contrôle.
- La transaction a été annulée ; aucune écriture de remboursement, de portefeuille ou de commande n'a été effectuée.
- Security Advisor relu après les contrôles : aucune issue de sévérité critical (check complet). Les avertissements restent à 24 anon / 215 authenticated.
- Limite : il s'agit d'une simulation SQL de claims, pas d'une session HTTP réelle.


## 2026-12-10 17:52 UTC — retrait des privilèges DDL PostgreSQL des rôles clients

- Audit des 132 tables du schéma `public` : 0 table sans RLS.
- Avant correction, plusieurs tables accordaient `TRUNCATE`, `REFERENCES` et `TRIGGER` à `anon` et/ou `authenticated` via les privilèges par défaut ou des ACL explicites. RLS ne filtre pas `TRUNCATE`.
- Migration de production appliquée : `20261210175206_revoke_client_table_ddl_privileges`.
  - `REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon, authenticated`.
  - Révocation des mêmes privilèges dans les privilèges par défaut du rôle `postgres` pour les futures tables de `public`.
  - Les privilèges normaux SELECT/INSERT/UPDATE/DELETE n'ont pas été changés.
- Vérification après migration sur les 132 tables :
  - 0 table avec TRUNCATE accordé à anon/authenticated.
  - 0 table avec REFERENCES accordé à anon/authenticated.
  - 0 table avec TRIGGER accordé à anon/authenticated.
  - 0 table sans RLS.
- Contrôle des fonctions SQL/PLpgSQL dans public/private : aucune fonction ne contient de commande TRUNCATE.
- Contrôle des privilèges par défaut postgres : anon et authenticated conservent arwdm, mais plus D, x, t (TRUNCATE, REFERENCES, TRIGGER).
- Les ACL du rôle système `supabase_admin` ne sont pas modifiées.
- Migration versionnée et commitée dans GitHub : `supabase/migrations/20261210175206_revoke_client_table_ddl_privileges.sql`, commit `39fc8d66110bfaa8a2ea59090af6397bebe934b3`.


## 2026-12-10 17:55 UTC — privilège PostgreSQL 17 MAINTAIN

- Le contrôle après la première migration a révélé un privilège supplémentaire propre à PostgreSQL 17 : `MAINTAIN`, encore accordé à anon/authenticated sur respectivement 58 et 62 tables.
- Ce privilège permet les opérations de maintenance VACUUM/ANALYZE ; les rôles API clients n'en ont pas besoin.
- Migration de production appliquée : `20261210175330_revoke_client_table_maintain_privilege`.
  - Révocation de `MAINTAIN` sur toutes les tables de `public` pour anon/authenticated.
  - Révocation du même privilège dans les privilèges par défaut du rôle `postgres`.
- Vérification finale sur les 132 tables :
  - 0 privilège client MAINTAIN.
  - 0 privilège client TRUNCATE.
  - 0 privilège client REFERENCES.
  - 0 privilège client TRIGGER.
  - 0 table sans RLS.
- ACL par défaut du rôle postgres pour les tables public : anon/authenticated conservent seulement `SELECT, INSERT, UPDATE, DELETE` (`arwd`) ; les privilèges objet DDL/maintenance sont absents. service_role et postgres conservent leurs droits administratifs.
- Migration versionnée dans GitHub : `supabase/migrations/20261210175330_revoke_client_table_maintain_privilege.sql`, commit `4e1f0e7823e2ebff4f1c37efe89cb2d1ea344649`.


## 2026-12-10 17:56 UTC — audit complémentaire RLS et vues exposées

- Les 4 vues du schéma `public` ont été inventoriées : `admin_logs_view`, `catalog_products`, `order_drop_codes`, `staff_directory`. Toutes portent `security_invoker=true` ; `order_drop_codes` porte également `security_barrier=true`.
- `catalog_products` est la seule vue accessible à anon et authenticated ; elle ne sélectionne que les produits publiés des boutiques actives et approuvées. Comme elle est security-invoker, les RLS des tables sous-jacentes s'appliquent.
- `admin_logs_view`, `order_drop_codes` et `staff_directory` ne sont pas sélectionnables par anon.
- Revue des politiques RLS accessibles à anon/PUBLIC : les lectures privées observées utilisent auth.uid(), is_admin(), owns_shop(), can_see_order() ou des conditions de publication/validation ; les politiques publiques explicites concernent les données de catalogue, catégories, emplacements publicitaires, prix/plans, avis publiés et réglages applicatifs. Aucun changement de politique RLS n'a été effectué dans cette revue.
- `app_settings` a une politique de lecture publique `true`. Les noms de clés actuels concernent les paramètres de fonctionnement/affichage et la clé publique VAPID ; aucune clé privée n'a été identifiée dans les noms. Les valeurs n'ont pas été exportées dans le rapport.
- Les privilèges par défaut ont été contrôlés après corrections : pour les nouvelles tables créées par `postgres`, anon/authenticated n'ont que SELECT/INSERT/UPDATE/DELETE ; les privilèges TRUNCATE, REFERENCES, TRIGGER et MAINTAIN sont absents.


## 2026-12-10 17:57 UTC — validation finale des permissions et diagnostic CI

- Relevé Advisor (check complet) : aucune issue critical ; avertissements actuels : 24 fonctions SECURITY DEFINER exécutables par anon, 215 par authenticated ; protection HaveIBeenPwned toujours désactivée sur le plan Free.
- Audit statique : 313 fonctions SECURITY DEFINER dans public ; 0 sans search_path fixé ; 0 avec pg_temp en première position.
- Comptage des RPC admin : 46 fonctions admin_* ; 0 accessibles à anon ; 45 exécutables par authenticated et gardées par contrôle de rôle/MFA ; 1 réservée à service_role.
- Test RLS SQL sous anon (transaction annulée) : 0 profil, 0 commande, 0 conversation ; catalogue public = 1 produit ; réglages publics = 19 lignes. Les tables ai_conversations et ai_conversation_messages refusent le SELECT à anon au niveau des privilèges SQL. Aucun contenu personnel n'a été extrait.
- Test heuristique des 19 valeurs app_settings : aucun motif de credential (secret/token/password/api_key/private_key/bearer/AKIA/whsec etc.) détecté ; push_vapid_public_key est une clé publique. Ce test de motifs n'est pas une garantie mathématique d'absence de secret.
- CI : les 4 workflows sur le commit `0009cdb61f927cf9cc7a707e60a09299203032c8` ont tous échoué avant la première étape. Job metadata : `runner_id=0`, `runner_name=""`, `steps=[]`. Une sonde isolée sans checkout ni secret sur `ubuntu-slim` a également échoué avant allocation (run `48610167716`, job `149380028465`).
- GitHub Status indique aucun incident GitHub Actions le 10 décembre 2026. Le dépôt est actuellement privé ; selon la documentation GitHub, les runners hébergés des dépôts privés consomment le compute inclus du plan, contrairement aux runners standards des dépôts publics. Les causes restantes plausibles sont une limite de compute/budget, une politique Actions du compte/dépôt ou une restriction de compte ; le connecteur ne donne pas accès aux paramètres de facturation/politiques ni aux annotations d'échec nécessaires pour trancher.
- La sonde temporaire a été retirée de la branche de diagnostic après le test ; elle n'a jamais touché main ni la publication Cloudflare.
- Prochain diagnostic externe obligatoire : consulter l'annotation du run, Settings → Billing and licensing → Usage/Budgets, puis Settings → Actions → General ; si tout est normal, transmettre les run IDs à GitHub Support.


## 2026-12-10 17:58 UTC — correction du limiteur RPC commun

- La revue des 41 appels à `private.take_limit` a identifié un contournement : le helper acceptait `x-forwarded-for`, en-tête contrôlable par le client, comme identité du quota.
- Migration appliquée : `20261210175800_harden_shared_rpc_rate_limit_identity`.
  - L'identité IP utilise exclusivement `cf-connecting-ip`, normalisée en adresse inet ; une valeur invalide est rejetée.
  - Les adresses IP sont hashées avant stockage dans `private.rpc_limits`.
  - Sans IP Cloudflare : fallback `auth.uid()` pour un utilisateur connecté, sinon bucket anonyme partagé.
  - `x-forwarded-for` n'est plus consulté.
  - Le comportement read-only est conservé : les appels dans les transactions READ ONLY n'écrivent pas de compteur.
- Tests SQL transactionnels (ROLLBACK) :
  - rotation de `x-forwarded-for` seule ne contourne plus le quota anonyme ;
  - deux IP Cloudflare distinctes ont des buckets distincts ;
  - une même IP Cloudflare reste limitée malgré la rotation de XFF ;
  - une adresse Cloudflare malformée est rejetée ;
  - un utilisateur authentifié sans IP Cloudflare est limité par `auth.uid()`, indépendamment de XFF ;
  - l'appel read-only réussit sans écrire de compteur.
- Contrôle post-test : 0 ligne de test conservée dans `private.rpc_limits`.
- Fichier de migration ajouté à GitHub : `supabase/migrations/20261210175800_harden_shared_rpc_rate_limit_identity.sql`, commit `a28eb019072f2b3d766855687999ceaccd61c3dd`.


## 2026-12-10 17:59 UTC — revalidation CI après les derniers correctifs

- Après les commits des migrations et du carnet, les quatre workflows main ont été relancés automatiquement sur le commit `5521967842bb4226b4c66ee8349c7a454dfa709c`.
- Les quatre jobs échouent encore avant toute étape :
  - Verify : run `48610622153`, runner_id=0, steps=0.
  - Partner migration : run `48610622180`, runner_id=0, steps=0.
  - AI quota : run `48610622623`, runner_id=0, steps=0.
  - Worker UI smoke : run `48610622651`, job validate runner_id=0 ; worker-ui-smoke ignoré car validate a échoué.
- Conclusion confirmée : les tests du dépôt ne sont pas encore exécutés ; les échecs ne démontrent ni succès ni défaut du code. Le blocage se situe avant allocation du runner GitHub.
- Security Advisor relu après la migration de rate-limit : aucune issue critical.


## 2026-12-10 18:00 UTC — fermeture de l'insertion REST directe dans feedback

- Audit des politiques INSERT et privilèges effectifs : parmi les tables exposées par une politique INSERT permissive et ayant un droit INSERT client, `public.feedback` était le cas où un utilisateur authentifié pouvait insérer directement, en contournant `send_feedback()`.
- Correction importante du périmètre : `activity_log` et `client_errors` avaient déjà INSERT=false pour anon/authenticated ; leurs RPC SECURITY DEFINER restent les voies d'écriture.
- Migration appliquée : `20261210180033_restrict_feedback_writes_to_rpc`.
  - Révocation de INSERT sur `public.feedback` pour anon/authenticated.
  - Suppression de la politique INSERT permissive `avis: tout le monde peut envoyer`, afin qu'un futur GRANT ne réouvre pas ce chemin direct.
  - SELECT et UPDATE administratifs conservés.
- Test transactionnel sous authenticated : INSERT direct refusé ; `send_feedback()` a accepté une requête valide via SECURITY DEFINER. Transaction annulée.
- Test transactionnel sous anon : `record_activity()` et `record_client_error()` ont fonctionné via RPC ; les motifs `api_key=...` et `Bearer ...` ont été remplacés par `[REDACTED]`.
- Vérification après rollback : 0 ligne de test persistée dans activity_log, client_errors ou feedback.
- Migration ajoutée au dépôt : `supabase/migrations/20261210180033_restrict_feedback_writes_to_rpc.sql`, commit `e2327786cac90f3e7d14f27210bd8c0989c2d71f`.


## 2026-12-10 18:01 UTC — suppression des politiques d'insertion directe des journaux

- Après le retrait des grants directs, les politiques permissives d'insertion sur `activity_log` et `client_errors` ont également été supprimées. Leurs RPC `record_activity()` et `record_client_error()` sont les seules voies d'écriture prévues ; elles restent SECURITY DEFINER.
- Migration appliquée : `20261210180142_restrict_telemetry_writes_to_rpc`.
- Test transactionnel sous rôle anon :
  - INSERT direct dans `activity_log` refusé.
  - INSERT direct dans `client_errors` refusé.
  - `record_activity()` et `record_client_error()` fonctionnent encore.
  - Les valeurs de test API key/Bearer sont stockées sous forme `[REDACTED]`.
- Transaction annulée ; aucune ligne de test persistée.
- Migration commitée : `supabase/migrations/20261210180142_restrict_telemetry_writes_to_rpc.sql`, commit `39ee3c2ea34423cb4758a410b04e44dd246d5b1e`.


## 2026-12-10 18:03 UTC — correction du CHECK 6 chiffres sur orders

- Contrôle d'intégration a révélé une incohérence bloquante : `public.set_pay_code()` générait 8 chiffres et `order_by_paycode()` exigeait 8 chiffres, mais `orders_pay_code_check` imposait encore exactement 6 chiffres. Une nouvelle commande aurait échoué à l'insertion.
- Avant correction : `orders` contenait 0 ligne et 0 pay_code.
- Migration appliquée : `20261210180342_align_order_paycode_check_with_eight_digits` :
  - suppression de l'ancienne contrainte ;
  - nouvelle contrainte : `pay_code IS NULL OR pay_code ~ '^[0-9]{8}$'`.
- Test d'intégration SQL dans une transaction annulée :
  - insertion d'une commande de test dans la vraie table `orders`, avec déclenchement des vrais triggers ;
  - code généré : 8 chiffres ;
  - appel réel de `public.order_by_paycode()` sous claims anon et IP Cloudflare simulée ;
  - la fonction a retourné le numéro, statut, boutique, montant et tableau d'articles attendu ;
  - test du 4e essai : refus après trois tentatives ;
  - test transaction READ ONLY : refus avec SQLSTATE 25006.
- Après ROLLBACK : 0 commande, 0 secret de réception, 0 code de dépôt, 0 activité de test. Aucun paiement ni solde touché.
- Effet non transactionnel à signaler : la séquence `order_number_seq` a avancé à 1054 pendant l'essai. Aucune ligne commande n'existe ; le prochain numéro généré sera VX-1055. La séquence n'a pas été remise en arrière pour éviter tout risque de doublon en cas de concurrence.
- Fichier migration ajouté à GitHub : `supabase/migrations/20261210180342_align_order_paycode_check_with_eight_digits.sql`, commit `9ff479bc363912509255f68c170faf211c9627ad`.
- Le test navigateur HTTP réel reste à effectuer ; le test ci-dessus valide la chaîne PostgreSQL/trigger/RPC, pas l'en-tête transmis par un navigateur réel.


## 2026-12-10 18:04 UTC — revalidation finale après correction de la contrainte commande

- Contrôle des helpers de limitation : `private.take_limit` et `private.take_paycode_limit` ne sont pas exécutables par anon/authenticated ; `private.rpc_limits` n'est ni lisible ni inscriptible par ces rôles.
- Le CHECK de `orders.pay_code` accepte désormais NULL avant trigger ou exactement 8 chiffres après trigger.
- Security Advisor : 0 issue critical ; avertissements inchangés à 24 anon / 215 authenticated.
- CI après le dernier commit documentaire `5e6bc6ceff11806254f1fc0850bccd5d9ff20bf2` : les 4 workflows échouent encore avant allocation runner (run Verify `48611849630`, Partner SQL `48611849751`, AI quota `48611849728`, Worker UI `48611849637`). Les jobs ont runner_id=0 et steps=0. Aucun code de test n'a été exécuté.


## 2026-12-10 18:05 UTC — contrôles du registre staff et MFA

- `private.staff_accounts` contient 0 compte avant et après les tests ; la table privée n'est pas accessible en lecture/écriture à anon/authenticated.
- Tests SQL transactionnels avec claims simulés :
  - acheteur AAL2 appelant `staff_register(..., 'moderator')` : refus `acces_refuse`.
  - administrateur AAL1 : refus `acces_refuse`.
  - administrateur AAL2 : enregistrement temporaire d'un profil acheteur comme moderator réussi ; la ligne a été annulée par ROLLBACK.
  - confirmation MFA du compte temporaire sans facteur vérifié : refus `mfa_non_verifie`.
- Après ROLLBACK : 0 ligne `Temporary QA Staff` / `Temporary MFA QA` dans `private.staff_accounts`.
- Limite : tests SQL avec claims JWT simulés ; aucun compte ni session HTTP staff réelle n'a été créé.


## 2026-12-10 18:06 UTC — extension de l'audit search_path au schéma privé

- Audit étendu aux fonctions SECURITY DEFINER de `public` et `private` :
  - public : 313 fonctions, 0 search_path manquant, 0 avec pg_temp en première position ;
  - private : 42 fonctions, 0 search_path manquant, 0 avec pg_temp en première position.
- Total : 355 fonctions SECURITY DEFINER vérifiées sur ces deux schémas.
- Recherche de SQL dynamique dans les fonctions SECURITY DEFINER : seul `public.rls_auto_enable()` utilise EXECUTE dynamique ; il s'agit d'un event trigger non exécutable par anon/authenticated et les identifiants sont passés via `format('%I', ...)`. `public.refund_complete()` a été revérifiée : son premier contrôle est `require_role(['admin','owner'], true)`, sans SQL dynamique effectif.
- Aucune modification de privilège supplémentaire nécessaire à ce stade.


## 2026-12-10 18:08 UTC — suppression du seul EXECUTE accordé à PUBLIC

- Audit ACL des 355 fonctions SECURITY DEFINER public/private : une seule avait encore un grant explicite `EXECUTE TO PUBLIC`, `public.shop_free_status(uuid)`.
- La fonction est volontairement publique et possède déjà des grants directs à anon, authenticated et service_role. Le grant PUBLIC était donc inutile et plus large que nécessaire.
- Migration appliquée : `20261210180814_remove_public_execute_from_shop_free_status` ; révocation du seul grant PUBLIC, sans retirer les grants directs.
- Vérification : public_execute=false ; anon=true ; authenticated=true ; service_role=true.
- Test transactionnel sous rôle anon : `shop_free_status(NULL)` continue de retourner le statut public attendu. Transaction annulée.
- Après correction : 0 fonction SECURITY DEFINER dans public/private avec EXECUTE explicitement accordé à PUBLIC.
- Migration commitée : `supabase/migrations/20261210180814_remove_public_execute_from_shop_free_status.sql`, commit `fbfcd4363de11108934b104fc1934b6fe73ffe30`.


## 2026-12-10 18:09 UTC — contrôle des fonctions privées accessibles à authenticated

- Le schéma `private` n'accorde pas USAGE à anon ; authenticated a USAGE, nécessaire aux helpers appelés par les politiques RLS et à la vue security-invoker `public.order_drop_codes`.
- 7 fonctions SECURITY DEFINER privées sont explicitement exécutables par authenticated ; 0 par anon :
  - `influencer_group_is_member` et `influencer_group_is_owner` exigent que l'identifiant transmis soit exactement `auth.uid()`.
  - `influencer_shop_has_permission` lie la permission au compte connecté, à une attribution active et à une candidature vérifiée.
  - `pro_is_subscription_member_for_rls` et `pro_is_subscription_owner_for_rls` filtrent sur `auth.uid()`.
  - `review_insert_allowed` exige un compte connecté et consomme le limiteur commun.
  - `my_order_drop_codes` retourne des codes déchiffrés uniquement si `owns_shop(order.shop_id)` ou `is_admin()` est vrai.
- La vue `public.order_drop_codes` est `security_invoker=true`, non accessible à anon, et délègue à `my_order_drop_codes()` ; les droits et contrôles ci-dessus sont nécessaires à son fonctionnement.
- Aucun grant privé supplémentaire n'a été révoqué, afin de ne pas casser les helpers RLS ni la vue de codes de dépôt.


## 2026-12-10 18:10 UTC — CI après revue des grants privés

- Le commit `54dd5d1afd6d58da374ea8743a6d3c5aa0f8c7ee` a déclenché Worker UI smoke run `48612964864`.
- Le job `validate` a encore échoué avant toute étape : runner_id=0, runner_group_id=0, runner_name vide, steps=0 ; `worker-ui-smoke` a été ignoré.
- Cela confirme que le défaut d'allocation runner persiste même après les derniers commits de documentation ; aucun test CI n'a encore été exécuté sur les correctifs.


## 2026-12-10 18:56 UTC — récupération du mot de passe par code alphanumérique

- Demande produit : remplacer les liens de récupération par un code de 6 caractères majuscules/chiffres, puis vérifier ce code avant d'autoriser le choix et la confirmation du nouveau mot de passe.
- Migration Supabase appliquée : `20261210185257_valex_password_reset_alphanumeric_otp`.
- Tables créées dans le schéma privé : `password_reset_codes`, `password_reset_sessions`, `password_reset_rate_limits`. RLS activé; aucun accès direct anon/authenticated; les RPC sont exécutables uniquement par `service_role`.
- Protection : hash bcrypt des codes, expiration 10 minutes, cinq essais maximum, limitation des demandes à une par 60 secondes et cinq par heure par adresse normalisée, jeton final hashé et à usage unique.
- Edge Function `valex-password-reset` déployée ACTIVE avec `verify_jwt=false` (nécessaire au parcours avant connexion). Elle utilise Supabase Auth Admin pour modifier le mot de passe et réutilise les secrets Brevo déjà présents dans Vault. Aucun secret n'a été copié dans Git.
- Contrôles effectués : migration appliquée avec succès; RLS confirmé sur les trois tables; les quatre RPC sont refusées à anon/authenticated et autorisées à service_role; les trois entrées Vault Brevo sont présentes et leurs formats sont valides sans exposer leurs valeurs.
- Frontend connexion + sécurité du compte, tests et CSP fusionnés dans la PR #152 (commit `c9c06a1bdfbd2d137ada6a2cd5134bf4b0ab41fb`) et déployés par Cloudflare Workers Builds le 10/12/2026 à 18:57 UTC. Build `9167d174-66a2-41af-8f62-38f5a3c4a266` terminé `success`; déploiement Worker `valexboutique` version `101a0651-9eaa-4c96-aae7-055999527ada` actif à 100 %.
- Limite de validation : les workflows GitHub Actions se terminent avant allocation d'un runner (runner_id=0, aucun step/log); le bot de revue Codex a signalé une limite d'utilisation. Aucun vrai email de récupération n'a été envoyé et aucun mot de passe réel n'a été modifié. Un smoke test navigateur complet reste à faire après publication.


## 2026-12-10 18:58 UTC — publication du parcours de récupération par code

- PR #152 fusionnée dans `main` : `c9c06a1bdfbd2d137ada6a2cd5134bf4b0ab41fb`.
- Cloudflare Workers Builds a terminé avec succès : build `9167d174-66a2-41af-8f62-38f5a3c4a266`, déploiement `valexboutique` version `101a0651-9eaa-4c96-aae7-055999527ada`, répartition 100 %.
- Les assets `/index.html` et `/account-security.js` ont été mis à jour. La CSP inline a été recalculée et synchronisée dans `site/_headers` et `site/_worker.js`.
- Le parcours est publié, mais le test réel de réception Brevo et de changement de mot de passe avec un compte utilisateur reste à faire. Aucun email réel de récupération n'a été envoyé et aucun mot de passe d'utilisateur n'a été modifié pendant le déploiement.
- Les workflows GitHub Actions associés à la PR ont échoué avant l'allocation d'un runner (`runner_id=0`, aucune étape exécutée). Le déploiement Cloudflare, lui, a été confirmé indépendamment comme réussi.


## 2026-12-10 20:34 UTC — accès visible aux assistants IA et au Studio

- Bug signalé depuis l'écran mobile « Contacter un agent » : l'accès à l'AI Studio était ajouté à l'intérieur de la rangée `#agentQuick`, qui défile horizontalement. Le bouton se trouvait donc hors de la zone visible au premier affichage.
- PR #162 fusionnée dans `main` : `8af919bb6b1a32f331ae792d750a8fd1721ad494`. Le CTA « Mes assistants IA et le Studio » est maintenant sur sa propre rangée, au-dessus des raccourcis défilants, et annonce Maky, Vira, Macy, Ulyss et le Studio Photo Luma. Le clic conserve l'overlay same-origin `/ai-studio` existant.
- Test Node ciblé `tests/ai-studio-entry.test.mjs` exécuté localement : 1 test réussi. Les quatre workflows GitHub Actions ont échoué avant la première étape avec zéro step/runner ; le smoke test Playwright complet n'est donc pas confirmé.
- Build Cloudflare Workers Builds `1aad665b-bc4a-40c1-bc54-ed548fdbfcdb` : succès. Fichier `/ai-studio-entry.js` téléversé ; Worker `valexboutique`, version `89bd3c4a-b347-48f9-b2ba-cf5ab0b5a34b`, trafic 100 %.
- Vérification supplémentaire : le script externe utilisait encore l'ancienne query de cache `?v=20261210-1`. Un correctif séparé doit incrémenter cette version pour empêcher les navigateurs mobiles de conserver l'ancien fichier.
- Limite : aucune session utilisateur authentifiée n'a été disponible pour confirmer visuellement l'affichage sur le téléphone du propriétaire ; demander une vérification après le cache-bust, sans déclarer le parcours réel validé avant ce contrôle.


## 2026-12-10 — Refonte du panneau VAlex AI

- Remplacement du panneau d'assistance générique par un panneau IA intégré, sans iframe ni deuxième écran AI Studio.
- Le bouton gauche ouvre les six assistants : Maky, Vira, Macy, Ulyss, Luma et Luma Pro. Les droits Pro sont lus depuis `valex-ai` (`persona_status`) et restent validés côté serveur.
- La zone centrale du bandeau ouvre l'historique Supabase ; le bouton paramètres affiche les soldes acheteur, boutique et photo via `my_credits`, ainsi que les packs actifs via `credit_packs`.
- Les conversations sont créées dans `ai_conversations` avec `assistant_mode='auto'` pour permettre le changement d'assistant sans casser le fil. Les messages utilisateur sont insérés dans `ai_conversation_messages` ; les réponses IA sont enregistrées par `valex-ai` et doivent retourner `assistant_message_id` avant d'être considérées comme persistées.
- Les policies RLS vérifiées isolent les lignes par `auth.uid()`. Les privilèges authentifiés nécessaires existent déjà : SELECT/INSERT sur les tables de conversation, exécution de `my_credits` et `import_legacy_ai_history`, SELECT sur `credit_packs`. Aucun changement de schéma requis pour cette première intégration.
- Migration à la première ouverture : les anciens historiques `valex-studio-v2:<user_id>` et `valex_agent_chat_v1` sont importés via `import_legacy_ai_history`, puis supprimés du stockage navigateur après succès. Les nouveaux messages ne sont jamais écrits dans localStorage ou sessionStorage.
- Les raccourcis de questions et options génériques du composeur sont retirés. Le bouton photo n'apparaît que pour Luma/Luma Pro.
- L'ancienne route `/ai-studio` redirige vers la page principale avec ouverture du nouveau panneau ; le HTML autonome et son ancien lanceur ont été retirés.
- Limite paiement : les packs et soldes sont visibles, mais le checkout d'achat de crédits n'existe pas dans les Edge Functions actuelles. Les boutons d'achat restent donc explicitement désactivés ; aucun débit simulé ni faux succès. Il faudra un flux Kobara dédié avec confirmation serveur/webhook avant activation.


### État de livraison — PR #164

- PR ouverte : https://github.com/princemacy/Valex-boutique-/pull/164.
- Le contrôle syntaxique JavaScript des modules et fichiers de test modifiés passe dans l'environnement de vérification.
- Les quatre workflows GitHub Actions ont été relancés. Ils échouent à nouveau avant la première étape ; les jobs ne fournissent aucune étape ni aucun journal exploitable. Aucun test Node/Playwright n'est donc confirmé.
- La PR n'est pas fusionnée et aucune nouvelle version Cloudflare n'a été publiée. Ne pas annoncer le changement comme présent en production tant que les vérifications CI et la fusion n'ont pas abouti.
- Achat de crédits : UI/catalogue visibles, mais checkout Kobara IA non implémenté ; boutons désactivés intentionnellement.


### Correctifs complémentaires — import historique

- Le client importe désormais une conversation par appel RPC pour rester sous la limite SQL de 1 Mo, même avec 40 messages longs. L'import est idempotent : un échec partiel peut être repris sans dupliquer les conversations déjà importées.
- La fonction `public.import_legacy_ai_history(uuid,jsonb)` a été mise à jour directement dans Supabase : elle conserve désormais les identifiants d'assistants historiques `macy`, `ulyss`, `vira`, `photo_pro`, `luma` et `luma_pro`, au lieu de les ramener tous à l'assistant acheteur ou photo générique.
- La vérification post-déploiement SQL confirme que la nouvelle définition de la fonction contient les correspondances Pro exactes.
- La dernière exécution des workflows GitHub sur la branche échoue toujours immédiatement avec jobs sans étapes ni journaux accessibles via le connecteur. Le code n'a donc pas encore de validation CI complète.


### Publication confirmée — 2026-12-10

- PR #164 fusionnée dans `main` (merge commit `29b720dc5a957535015045fcfb1ec86075103eaa`).
- Cloudflare Workers Builds production est configuré pour exécuter `npm run check && npm test` avant `npx wrangler deploy`.
- Premier build après fusion : échec de 5 tests hérités qui vérifiaient encore l'ancien assistant. Les tests ont été adaptés à la nouvelle interface, sans réintroduire les raccourcis supprimés.
- Deuxième build : succès, 148 tests réussis, 0 échec, audit npm : 0 vulnérabilité. Déploiement Worker version 556.
- Ajustement supplémentaire : les packs affichés sont filtrés par assistant et type de crédits. Les packs photo ne sont pas encore configurés dans `credit_packs`, donc Luma affiche explicitement qu'aucun pack photo n'est disponible.
- Dernier build : succès, 148 tests réussis, 0 échec ; Worker version 557 déployé à 100 % sur le domaine personnalisé `valexboutique.store`.
- Le paiement d'achat des crédits n'est pas encore relié à Kobara : les boutons restent désactivés (« Bientôt »). Ne pas présenter l'achat de crédits comme opérationnel avant la mise en place et le test du checkout et du webhook de confirmation.
- Le contrôle syntaxique, le hash CSP et le contrôle pré-publication sont passés. La vérification visuelle sur un vrai téléphone reste à faire après actualisation du site.


## 2026-12-14 — PR #265 : aperçu partenaire limité à « Vue d’ensemble »

- Bug reproduit dans `site/partner-dashboard.js` : `renderTopDashboard(layout.content, S.data)` était appelé sans condition dans `renderCurrent`, ce qui injectait les indicateurs et le parcours partenaire dans chaque onglet.
- Correction : le résumé complet n'est rendu que lorsque `S.tab === "overview"`. L'introduction générique de page est également masquée sur les onglets secondaires ; leur titre et leur contenu deviennent le premier contenu de la page.
- Cache : version du script partenaire mise à jour vers `20261214-overview-tabs1` dans `site/index.html`, `site/sw.js` et la copie embarquée `VALEX_SW_SOURCE` de `site/_worker.js`.
- Test de régression ajouté : `le résumé complet du tableau de bord partenaire n’apparaît que sur Vue d’ensemble`. Les anciennes assertions de version ont été alignées.
- Validation CI sur le commit `5ac5b4f80185a39e3c7033c16918701017c7bd66` : `Verify` réussi ; `VAlex Worker UI smoke tests` réussi. Le smoke Playwright confirme les parcours responsive sur 360, 384, 768 et 1365 px, la page d'accueil, le handshake portefeuille acheteur, le cycle de consentement, la route partenaire et le routage des personas IA.
- PR : https://github.com/princemacy/Valex-boutique-/pull/265 . Aucun changement Supabase, aucune migration, aucun paiement ou aucune donnée de production modifiés.
- État au moment de cette entrée : PR ouverte et non encore publiée. La carte blanche consignée en section 0 du présent carnet autorise la fusion et la publication automatiques dès que tous les contrôles sont satisfaisants ; aucune action financière réelle n'est nécessaire pour cette correction.


## 2026-12-15 — Réconciliation vérifiée de migrations Supabase (tranche ciblée)

- Lecture en **read-only** de `supabase_migrations.schema_migrations.statements` sur le projet `amigpgmtbyfobbcjlave`; aucune écriture de production, aucun `db push`, aucun reset et aucune transaction financière.
- `support_history_profile_avatars` : versions distantes `20261205185515` et `20261205185539` contenaient exactement le même SQL (7 659 octets, empreinte MD5 identique). Le SQL complet est restauré sous la version canonique; la seconde entrée source est maintenant un `SELECT 1` documenté afin qu'une base neuve ne rejoue pas deux fois les mêmes créations de fonctions, politiques et bucket.
- `buyer_wallet_topup_idempotency` : versions `20261210152324` et `20261210152428` contenaient exactement le même SQL (1 158 octets, empreinte MD5 identique). Même traitement : une migration canonique complète et une entrée historique no-op.
- `fix_storage_path_allowed_regex` : les deux fichiers sources contenaient exactement les SQL enregistrés à distance, mais leurs préfixes locaux étaient erronés. Les fichiers ont été alignés sur `20261211123907` et `20261212104409`; le test de validation de chemin pointe vers le préfixe distant exact. Ces deux migrations ne sont **pas** des doublons de contenu : la seconde ajoute les buckets vidéo.
- Tests de régression ajoutés pour empêcher le retour de ces désalignements et doublons.
- Cette correction est limitée aux six versions vérifiées par comparaison exacte du SQL. Le ticket P0 #156 reste ouvert : l'audit antérieur comptait encore de nombreuses versions distantes sans source locale; aucune baseline globale n'est déclarée et aucune migration supplémentaire n'est marquée comme appliquée.


## 2026-12-15 — Retrait d'un nom de fournisseur IA visible et nettoyage d'une PR obsolète

- Le scan ciblé du code frontend a trouvé un seul libellé de fournisseur visible dans les fichiers visités : le placeholder de clé API du tableau partenaire (`ChatGPT personnel`). Il est remplacé par `clé personnelle`; les noms techniques de fonctions et de routes backend ne sont pas modifiés.
- Test de régression ajouté dans `tests/site.test.mjs` pour empêcher les noms de fournisseurs d'apparaître dans ce champ.
- PR #279 fusionnée sur `main`, commit `029a239d24d943f56c7c120f60a8009eadd0b7a9`. Les quatre workflows Verify, Partner migration isolated SQL, AI quota isolated PostgreSQL et VAlex Worker UI smoke sont passés avec succès avant la fusion.
- PR #145 (identifiant QR en 10 chiffres) fermée sans fusion : elle ne correspondait pas aux trois versions SQL réellement appliquées et son second appel `lpad` était incomplet. La production contient une table d'identité et un RPC paresseux mais aucune identité n'avait encore été créée; le frontend principal ne consommait pas le RPC. La demande officielle +487 doit être reconstruite depuis ces vraies migrations, avec portefeuille créé à l'inscription. Aucun changement Supabase de production n'a été appliqué pour cette fonctionnalité, car la réconciliation globale des migrations #156 n'est pas terminée.
- Ne pas supprimer les noms internes de prestataires dans les fonctions, noms d'Edge Functions ou IDs de boutons : seuls les libellés affichés à l'utilisateur sont à neutraliser. Le scan de `site/index.html` ne trouvait pas de mention visible de Kobara/Gemini/Claude/ChatGPT/OpenAI/Tranzak; les occurrences de Kobara dans ce fichier étaient uniquement dans la logique d'administration des remboursements.

## 2026-12-19 — PR #320 : sélecteurs compacts et recherchables pour les variantes produit

- Branche : `feature/compact-variant-selectors-20261219`. PR : https://github.com/princemacy/Valex-boutique-/pull/320. La modification est isolée de la refonte catalogue adaptative PR #306.
- Formulaire vendeur : remplacement des longues listes de puces par deux listes repliables, Couleurs puis Taille / modèle / capacité. Recherche sans distinction d'accents, sélection de tous les résultats visibles, désélection et ajout groupé de valeurs personnalisées (lignes, virgules ou points-virgules).
- Limite d'interface : 500 combinaisons au maximum afin d'éviter une explosion accidentelle du nombre de lignes. 100 couleurs restent sélectionnables si elles ne sont pas multipliées par un grand nombre d'autres valeurs.
- Fiche acheteur : les sélecteurs Couleur et Taille / modèle sont également repliables et recherchables, avec une liste à défilement interne adaptée au mobile.
- Compatibilité : aucun changement Supabase ni migration. Le code conserve les colonnes existantes de `product_variants` et le lien `product_images.variant_id`. Les couleurs personnalisées sont conservées dans le champ existant `color` et proposées dans le formulaire de chaque variante.
- Intégrité : les nouvelles variantes commencent à stock zéro; la sauvegarde refuse prix invalide, stock vide/négatif/non entier, doublons et plus de 500 variantes. Les nouvelles lignes sont insérées en lot, puis leurs identifiants sont associés aux photos.
- Schéma actuel : deux dimensions structurées restent prises en charge (couleur et taille/modèle). Aucun SKU ni troisième dimension n'est introduit, car le schéma et le flux panier/commande actuels ne les prennent pas en charge.
- Sécurité de publication : le hash SHA-256 du script inline principal a été recalculé et synchronisé entre `site/_headers` et `site/_worker.js`. Aucun secret, paiement, solde, donnée réelle ou schéma de production n'a été modifié.
- Validation : un premier cycle de CI a mis en évidence l'ancien hash CSP et une assertion de test mal échappée; les deux ont été corrigés dans la branche. Les workflows doivent être relus sur le dernier commit avant toute fusion. Le smoke test navigateur et les tests isolés du quota IA avaient réussi sur le premier commit de la PR; cela ne remplace pas une validation complète du commit final.
- Publication : PR #320 fusionnée dans `main` par squash (merge commit `038a8d647657727e3b494ce2a23a53e00e50a383`, 2026-12-19 15:04:19 UTC). Les quatre workflows GitHub ont ensuite réussi sur le commit de fusion : Verify, Partner migration isolated SQL, AI quota isolated PostgreSQL et VAlex Worker UI smoke tests. Cloudflare confirme la version Worker `valexboutique` **723** active à 100 % du trafic, déployée le 2026-12-19 à 15:04:50 UTC; les en-têtes CSP de cette version contiennent l'empreinte SHA-256 du script inline livré. Aucun changement de schéma Supabase, de paiement ou de solde.

## 2026-12-19 — Correctif de lisibilité des réglages et du formulaire variantes

- Branche : `fix/settings-language-and-compact-variant-toggle-20261219`. Correctif ciblé après retour de test : la précédente PR #320 avait bien livré les listes de variantes, mais n'avait pas retiré l'entrée « Langue — Français · Kreyòl bientôt » des Réglages et avait laissé le grand encart de sélection des variantes.
- Retrait complet de l'entrée de langue non disponible et de son gestionnaire de clic dans `V.prefs`.
- Remplacement de l'encart `.pick` du formulaire Variantes et stock par `.variant-toggle`, une ligne compacte avec case 16 × 16 px, hauteur minimale de 42 px, texte réduit et état sélectionné discret. Les composants `.pick` réutilisés par les modes de paiement/livraison restent inchangés.
- La case conserve le même identifiant `#hv`, le même événement `onchange` et le même flux `d.has_variants`; les données et la sauvegarde des variantes ne changent pas.
- Tests de régression ajoutés pour empêcher le retour de l'entrée de langue et du grand encart. Aucun changement SQL ou paiement.
- Le hash CSP est recalculé et synchronisé entre `site/_headers` et `site/_worker.js` car le script inline principal a changé.
- Publication : PR #321 fusionnée dans `main` par squash (commit `17dfc843e89734b29f022fc0e6d5c3ce85fc32d6`, 2026-12-19 15:21:23 UTC). Les quatre contrôles PR ont réussi. Cloudflare a déployé la version Worker `valexboutique` **725** à 100 % du trafic le 2026-12-19 à 15:22:10 UTC; le hash CSP actif correspond au script principal. Aucun changement SQL ou paiement.

## 2026-12-19 — Correctif complémentaire : retrait du bouton de langue global

- Retour confirmé : après PR #321, la ligne « Langue — Français · Kreyòl bientôt » des Réglages et la grande carte du choix de variantes ont disparu, mais un deuxième contrôle FR/HT restait injecté dans la barre supérieure par `site/locale.js`.
- Retrait du bouton global `#valex-language-toggle`, de son injection DOM, de son gestionnaire de clic et de son style. Le moteur de traduction reste présent, le kreyòl reste la langue initiale par défaut, et l'API interne de traduction continue de fonctionner. Aucun bouton de changement de langue n'est désormais créé à l'écran.
- Le fichier `locale.js` reçoit un identifiant de version `20261219-no-language-toggle1`; le cache du service worker passe de v62 à v63 pour invalider les interfaces PWA conservées sur les téléphones.
- La liste de précache `site/sw.js` et la copie embarquée `VALEX_SW_SOURCE` dans `site/_worker.js` sont synchronisées byte pour byte (comparaison de la source décodée).
- Tests adaptés pour vérifier l'absence du contrôle, la conservation du moteur de traduction et la nouvelle version du cache dans les deux chemins (service worker statique et Worker Cloudflare).
- Aucun changement au catalogue, au stock, aux paiements, aux portefeuilles ou au schéma Supabase. PR #322 fusionnée dans `main` par squash (commit `b9952a2a28284e24b1bc68f118c55b2e5ccee717`, 2026-12-19 15:29:02 UTC). Les quatre workflows GitHub ont réussi sur le commit de la PR et également sur le commit post-fusion : Verify, Partner migration isolated SQL, AI quota isolated PostgreSQL et VAlex Worker UI smoke tests. Cloudflare a exécuté `npm run check && npm test` avec **372 tests réussis, 0 échec**, puis déployé la version Worker `valexboutique` **726** à 100 % du trafic (déploiement du 2026-12-19 à 15:29:47 UTC). Le script `locale.js` est livré sous `?v=20261219-no-language-toggle1`; le service worker v63 remplace le cache v62 et invalide l'ancien cache sur activation. Le bouton FR/HT du haut de page n'est plus injecté; le moteur de traduction reste actif et le kreyòl reste la langue initiale. Aucune migration Supabase et aucun paiement ou solde modifiés.

## 2026-12-21 — Tout se paie depuis le portefeuille (deux soldes) : commandes, pubs, Pro, crédits

- Demande du propriétaire : tous les achats (commandes, plan Pro, crédits, pubs) se paient depuis le portefeuille rechargé par MonCash/NatCash; les remboursements retournent au portefeuille; l'argent d'une vente arrive sur le solde **bloqué** du vendeur et n'est libéré qu'à la livraison confirmée; le vendeur a 24 h pour accepter, et le code/QR de réception ainsi que le délai de livraison ne démarrent qu'après acceptation.
- Base (appliquée sur Supabase avec feu vert du propriétaire) : migrations `20261218170000_wallet_only_checkout.sql` puis `20261221060000_wallet_checkout_on_unified_ledger.sql`. La seconde remet toute l'écriture d'argent sur le portefeuille unifié `wallet_accounts` / `ledger_post` (disponible + bloqué) créé par la migration du 2026-12-19; `buyer_wallets.blocked_cents` (ajoutée par la première) reste inutilisée. `my_buyer_wallet()` a été remise à la version unifiée.
- Nouveautés : RPC `wallet_checkout` (paiement multi-boutiques, idempotent), `pro_subscribe_wallet`, `pro_renew_wallet`, `pro_expand_wallet`, `credits_buy_wallet`, `ad_purchase` payé par portefeuille, `expire_pending_orders` (remboursement des commandes non acceptées sous 24 h + annulation des commandes jamais payées après 1 h avec remise en stock), remboursements automatiques via `private.queue_kobara_order_refund` (vers le portefeuille quand `orders.paid_from_wallet`). Cron `valex-kobara-refund-dispatch` retiré (401 en boucle).
- Site : checkout « Payer avec mon portefeuille » (renvoi vers la recharge si solde insuffisant), pubs payées par portefeuille; tests et hash CSP mis à jour. La livraison par relais est refusée pour l'instant (aucun relais en base). Les boutons d'achat Pro/crédits restent désactivés dans l'interface.
- Vérifications : 14 scénarios SQL sur un PostgreSQL local (achat, double clic, acceptation, livraison, annulation, expiration 24 h, solde insuffisant, commande jamais payée, litige, double libération, conservation de l'argent); `npm run check` et `npm test` verts. Aucun paiement réel, aucun solde réel modifié, aucune donnée de test écrite en production.


## 2026-12-21 — Décision D-010 : rôle exclusif des prestataires de paiement

**Décision du propriétaire — règle générale et permanente, applicable à Kobara et à tout prestataire actuel ou futur.**

Un prestataire externe connecté à VAlex sert exclusivement à effectuer les opérations d'entrée et de sortie d'argent du portefeuille VAlex :

1. **Dépôts / recharges :** le prestataire reçoit l'argent externe. VAlex crédite le portefeuille uniquement après confirmation fiable de l'opération.
2. **Retraits :** le prestataire exécute le décaissement demandé depuis le portefeuille VAlex, après autorisation et contrôles effectués par VAlex.

**Tout le reste relève exclusivement de VAlex :**
- Paiement des commandes et achats depuis les portefeuilles VAlex.
- Transferts entre portefeuilles VAlex.
- Calcul et prélèvement des frais et commissions internes.
- Gestion des soldes disponibles et bloqués.
- Registre comptable, historique et rapprochement interne.
- Gestion des litiges et ajustements financiers.
- **Remboursements : VAlex les décide et les exécute lui-même à l'intérieur de la plateforme, notamment par crédit du portefeuille concerné.**

**Interdiction absolue : aucun remboursement ne doit être demandé à Kobara ni à un autre prestataire externe. Zéro remboursement par le prestataire, sans exception.** Les remboursements éventuels sont effectués dans le système interne VAlex selon les règles métier applicables.

Cette règle générale remplace toute description antérieure qui attribuerait à un prestataire externe le traitement des commandes, des transferts internes ou des remboursements. Les références techniques ou historiques à un prestataire ne constituent pas une autorisation de réactiver ces fonctions.

**Portée de cette inscription :** cette modification met à jour le cahier de bord GitHub. Elle ne modifie pas à elle seule le code, les paramètres de production, ni les capacités contractuelles ou techniques réelles de Kobara.


## 2026-12-21 — Bug signalé : achat d'une publicité d'une heure non lancé

**Signalement du propriétaire :**
- Le propriétaire a tenté d'acheter une publicité d'une durée d'une heure.
- Il indique avoir effectué le paiement.
- Après l'opération, la publicité n'a pas été lancée.
- Il signale également une anomalie sur le montant en GDS affiché ou débité sur son compte. La formulation exacte de ce second symptôme reste à confirmer avec lui.

**Constat technique initial dans le dépôt (branche main consultée le 21 décembre 2026) :**
- Le frontend `site/ads.js` appelle le RPC `ad_purchase` pour payer une campagne depuis le portefeuille VAlex.
- La migration `20261218170000_wallet_only_checkout.sql` crée la campagne, exécute `private.wallet_tx(...)`, passe son statut à `queued`, puis enregistre l'événement `purchased`.
- Dans cette nouvelle fonction `ad_purchase`, aucun appel à `public.ad_tick()` n'apparaît après la mise en file.
- À titre de comparaison, l'ancien flux `public.ad_payment_settle` dans `20261215120613_ad_campaign_kobara_payments.sql` appelle explicitement `public.ad_tick()` après avoir placé la campagne en file.
- Cette différence est une anomalie de code crédible pouvant expliquer qu'une campagne payée ne soit pas affectée à un emplacement et ne démarre pas. Elle constitue une piste fortement étayée, mais la cause de la transaction précise du propriétaire reste à confirmer en consultant sa campagne et ses écritures réelles.

**Priorité : critique — paiement / publicité / portefeuille.**

**Contrôles obligatoires avant correction ou toute nouvelle tentative d'achat :**
1. Retrouver la campagne concernée et son statut (`pending_payment`, `queued`, `active`, `rejected`, `expired` ou autre).
2. Vérifier l'événement `purchased`, la durée demandée, `starts_at`, `ends_at`, `slot_no`, `moderation_status` et les événements de campagne.
3. Rapprocher le débit du portefeuille dans le registre `wallet_accounts` / `ledger_post` avec le montant de la campagne, en vérifiant l'idempotence.
4. Vérifier si la campagne attend une modération et si le mécanisme `ad_tick` est appelé après paiement et après approbation.
5. Ne jamais demander au propriétaire de payer une deuxième fois pour tester ou corriger ce cas.
6. Préserver les écritures existantes ; toute compensation éventuelle doit être faite dans VAlex selon la décision du propriétaire, jamais par un remboursement du prestataire externe.

**Précision du propriétaire — 21 décembre 2026 :**
- La mention « Claude 3 / DeepSeek » était une erreur de transcription et ne doit pas être retenue.
- Les personnes/outils que le propriétaire voulait désigner pour une analyse ultérieure sont **Claude et ChatGPT (GPT)**.
- **Consigne actuelle : signaler et consigner les problèmes dans ce cahier uniquement ; ne pas lancer de correction pour le moment.** Attendre une instruction explicite avant toute modification du code ou de la production.

**État :** bug consigné et piste de code identifiée. Aucune campagne, aucun solde et aucune transaction de production n'ont été modifiés pendant cette inspection.

## 2026-12-21 — Demande d'ajustement de l'affichage du carrousel publicitaire

**Demande du propriétaire — page d'accueil, zone publicitaire :**
- Afficher jusqu'à **10 indicateurs** (au lieu des 4 indicateurs actuellement observés).
- Réduire leur taille : indicateurs petits et discrets, sans occuper excessivement la hauteur de la page.
- Les répartir horizontalement sur la largeur disponible.
- Placer les indicateurs **à l'intérieur de la zone de l'image publicitaire**, superposés à l'image, et non dans une rangée séparée au-dessus de celle-ci.
- L'image publicitaire doit occuper toute la zone visuelle prévue, y compris l'espace dans lequel se trouvent les indicateurs.

**Portée :** consigner cette demande d'interface pour la revue globale ultérieure. Il s'agit d'une modification de présentation, pas d'un bug technique confirmé.

**Consigne en vigueur :** ne modifier aucun code et ne lancer aucun correctif pendant la phase de recensement. Attendre l'instruction explicite du propriétaire pour la phase de corrections.

**État :** demande inscrite au cahier de bord le 21 décembre 2026. Aucun code ni aucune donnée de production n'a été modifié par cette inscription.

## 2026-12-21 — Deuxième signalement : publication vidéo sans résultat visible et bouton difficile d'accès

**Signalement du propriétaire — publication d'une vidéo :**
- Le propriétaire a lancé la publication d'une vidéo depuis le site.
- L'interface lui a indiqué que la vidéo était « publiée » ou que le processus était en cours ; il a également vu un message indiquant que la vidéo était « en cours d'analyse » (libellé exact et ordre des messages à confirmer).
- Après cette étape, aucune vidéo n'est apparue à l'endroit où il s'attendait à la retrouver.
- Il n'a reçu aucun résultat final explicite lui indiquant si la publication ou l'analyse avait réussi ou échoué.
- Le parcours semble donc rester dans un état intermédiaire sans retour clair à l'utilisateur. Il faut distinguer l'accusé de réception de la demande, l'upload terminé, l'analyse/modération, la publication effective et l'affichage de la vidéo.

**Problème d'ergonomie signalé sur le même parcours :**
- Le bouton « Publier la vidéo » est placé trop bas dans l'écran.
- Sur son appareil, le propriétaire le voit à peine et ne parvient pas à faire défiler la page suffisamment pour l'atteindre ou le voir correctement.
- Vérifier la hauteur du conteneur et des panneaux, le comportement de défilement vertical sur mobile, les éléments qui pourraient bloquer le scroll (overflow, hauteur fixe, zones de défilement imbriquées), ainsi que la position du bouton et la zone visible du clavier/mobile.

**Vérifications à effectuer lors de la phase d'audit (sans action sur la vidéo réelle) :**
1. Reproduire le parcours avec un compte et un fichier vidéo de test, sans republier ni modifier la vidéo réelle du propriétaire.
2. Suivre chaque étape : sélection du fichier, validation du format/de la taille, upload, réponse du serveur, création de l'enregistrement, stockage média, analyse/modération, passage à l'état publié et chargement dans la liste publique/personnelle.
3. Contrôler les statuts possibles et leurs transitions : en attente, upload en cours, analyse/modération en cours, publiée, refusée/échouée ; chaque état doit être cohérent entre frontend, backend et stockage.
4. Vérifier qu'un succès d'upload ou une mise en file d'analyse n'est pas présenté prématurément comme une publication réussie.
5. Ajouter/contrôler un retour final explicite : vidéo publiée avec succès, publication refusée avec motif compréhensible, ou échec avec possibilité de réessayer sans créer un doublon ni perdre le fichier.
6. Vérifier les journaux techniques et erreurs d'upload/traitement (notamment réponses HTTP, identifiant média/vidéo, statut de modération et éventuelle erreur de stockage) sans exposer de données personnelles.
7. Tester l'ergonomie sur petit écran Android : bouton accessible, défilement vertical effectif jusqu'en bas, absence de conteneur qui bloque le scroll et prise en compte de la hauteur disponible.

**Priorité provisoire : élevée — publication de contenu et expérience mobile.** La vidéo absente et l'absence de résultat final sont signalées par le propriétaire, mais la cause technique n'est pas encore confirmée. Le problème de positionnement/défilement du bouton est un défaut d'ergonomie signalé, à reproduire sur l'appareil concerné.

**Consigne en vigueur :** pendant cette phase, consigner et examiner les signalements uniquement. Ne pas corriger le code, ne pas relancer la publication de la vidéo réelle et ne pas modifier/supprimer son enregistrement ou son fichier avant l'instruction explicite du propriétaire.

**État :** deuxième signalement ajouté au cahier de bord le 21 décembre 2026. Aucun code, fichier vidéo, enregistrement de publication, solde ou donnée de production n'a été modifié par cette inscription.
## 2026-12-21 — Nouveau lot de signalements : accueil, chargement et publication de produits

**Consigne explicite du propriétaire — phase de recensement uniquement :** vérifier les signalements, distinguer les constats du code des comportements à reproduire, et consigner les demandes dans ce cahier. **Ne corriger aucun code, ne créer aucune PR corrective, ne fusionner, ne déployer et ne modifier aucune donnée de production pendant cette phase.**

### 1. Accueil — nombre et présentation des catégories sur téléphone et ordinateur

**Signalement / demande du propriétaire :**
- La zone des catégories située sous la zone des publicités ne présente pas suffisamment de catégories.
- Le propriétaire souhaite davantage de catégories aussi bien sur ordinateur que sur téléphone.
- Sur téléphone, les catégories doivent pouvoir être parcourues par glissement horizontal vers la gauche et vers la droite, sans devoir revenir en arrière ni perdre l'accès au reste de la page.
- Sur ordinateur, la présentation doit occuper davantage la largeur disponible, afficher davantage de catégories à l'écran et mieux remplir l'espace, au lieu de conserver des colonnes étroites comme sur petit écran.
- La liste doit rester utile et cohérente : lors de la revue du catalogue, examiner les catégories réellement actives et les sous-catégories pertinentes, éviter les doublons et ne pas inventer de catégories sans contenu ou justification.

**Vérification statique de main (lecture seule) :**
- Dans site/index.html, l'accueil construit le bandeau de catégories à partir de S.rayons et génère un élément .catgrid avec une entrée par rayon chargé.
- Le style actuel de .catgrid utilise deux rangées, des colonnes automatiques fixes de 76 px et overflow-x:auto. Le style des sous-catégories .subgrid utilise également des colonnes fixes d'environ 78 px et un débordement horizontal.
- Les règles consultées ne montrent pas de mise en page desktop spécifique pour élargir la grille ou augmenter le nombre de catégories visibles simultanément.
- Le défilement horizontal est déjà prévu par le CSS de .catgrid. Il reste à vérifier sur les appareils réels que le geste fonctionne bien dans le contexte de la page et que toutes les catégories actives attendues sont effectivement chargées.

**Travail à effectuer lors de la phase de correction :**
1. Contrôler la liste réelle des rayons et sous-catégories actifs, leur ordre, les doublons, les catégories vides et les éventuelles limites de chargement.
2. Déterminer les catégories supplémentaires qui ont une véritable utilité pour le catalogue, puis compléter la taxonomie à partir des données et besoins réels.
3. Conserver une navigation horizontale tactile fluide sur téléphone.
4. Prévoir sur ordinateur une grille ou une répartition responsive qui exploite réellement la largeur disponible et affiche davantage d'entrées sans étirement disproportionné des images ou des libellés.
5. Tester les deux formats, les libellés longs, le changement de langue et le chargement des images.

**Qualification :** amélioration d'interface et de couverture du catalogue demandée. Le manque de catégories est signalé par le propriétaire; la quantité exacte de catégories réellement actives devra être vérifiée dans les données au moment de l'audit. Aucune donnée de catalogue n'a été modifiée.

### 2. Accueil — bandeau clair/jaune des avantages au-dessus des publicités

**Signalement / demande du propriétaire :**
- Le bandeau qui présente notamment « Paiement centralisé VAlex », « Boutiques contrôlées » et « Code de réception » est correctement présenté sur téléphone selon le propriétaire.
- Sur ordinateur, les textes et avantages restent regroupés vers un bord et ne se répartissent pas suffisamment sur la largeur du bandeau. Le déplacement/ défilement attendu n'est pas visible sur ordinateur.
- Le propriétaire demande que le bandeau exploite la largeur disponible, que les phrases soient mieux espacées et visuellement réparties, tout en restant dans une seule bande horizontale. Le comportement mobile déjà satisfaisant doit être préservé.

**Vérification statique de main (lecture seule) :**
- Dans site/index.html, le bandeau est construit avec la classe .promise et contient les trois avantages ci-dessus.
- Le CSS actuel définit un conteneur flex avec un écart fixe de 14 px, overflow-x:auto et des éléments internes en white-space:nowrap.
- Les règles examinées ne prévoient pas de disposition particulière pour ordinateur ni de défilement animé/continu de ces avantages.
- Ce constat correspond à une absence d'adaptation desktop dans les règles consultées; le comportement exact sur le navigateur de production reste à vérifier.

**Travail à effectuer lors de la phase de correction :**
- Faire utiliser toute la largeur du bandeau sur ordinateur, avec des espacements équilibrés entre les phrases et une bonne lisibilité.
- Préserver le format sur une seule ligne et le défilement horizontal tactile sur téléphone.
- Vérifier le comportement sur écran large, petit ordinateur, tablette et téléphone, en français et en créole.
- Ne pas confondre ce bandeau d'avantages avec le carrousel des publicités situé plus bas.

**Qualification :** amélioration responsive demandée; défaut desktop signalé par le propriétaire et cohérent avec les styles consultés. Aucun style n'a été modifié.

### 3. Navigation entre les pages — ancien contenu encore visible après changement de page

**Signalement du propriétaire :**
- Lorsqu'il quitte une page pour en ouvrir une autre, le chargement peut sembler incomplet.
- Exemple observé : depuis l'accueil, il ouvre la page Compte. Le haut de l'interface affiche déjà « Compte », mais une partie importante du contenu de l'accueil demeure visible en dessous.
- Le propriétaire décrit un mélange entre l'en-tête de la page demandée et le contenu de la page précédente. Il ne connaît pas encore la cause exacte.

**Vérification statique de main (lecture seule) — piste technique étayée :**
- Le routeur principal dans site/index.html met à jour les éléments de navigation et l'en-tête, puis appelle la vue correspondant à la route.
- Pour un compte connecté, la fonction V.account() affiche d'abord l'en-tête « Compte », lance ensuite plusieurs lectures de données en parallèle (commandes, favoris, suivis, adresses et informations de boutique), et ne remplace le contenu central avec this.set(...) qu'après la fin de ces requêtes.
- Pendant que ces requêtes sont en attente, le contenu central de la page précédente peut donc rester dans le DOM alors que le titre et l'en-tête ont déjà changé. Ce mécanisme correspond précisément au symptôme décrit.
- Dans site/loading-animations.js, le masque global de chargement est déclenché au changement de route. Son observateur surveille les mutations de #view, mais un délai de repli de 4 secondes peut le masquer lorsqu'aucun changement de contenu n'a encore été observé.
- La logique actuelle repose donc sur un masque global et sur la détection de mutations du DOM; elle ne garantit pas, à elle seule, que l'ancien contenu soit remplacé par une structure de chargement propre à la nouvelle page avant que l'en-tête change.
- Cette lecture de code identifie une cause plausible et un chemin précis à tester. Le comportement complet doit encore être reproduit dans le navigateur, notamment avec des réponses réseau lentes et rapides.

**Proposition du propriétaire pour le futur système de chargement — à respecter et à évaluer, sans l'implémenter maintenant :**
1. Dès le clic vers une autre page, préparer immédiatement le squelette correspondant à la page cible, sans laisser apparaître le contenu de l'ancienne page sous le nouvel en-tête.
2. Afficher par-dessus ce contenu l'animation de chargement VAlex/connexion pendant la transition.
3. Maintenir cette animation jusqu'à ce que la page cible soit réellement chargée à 100 % et prête à être affichée, et non simplement jusqu'à ce que le titre ou une première partie du DOM ait changé.
4. Lorsque l'animation se retire, laisser apparaître le squelette de la page cible déjà préparé.
5. Le squelette doit correspondre avec une très grande précision à la page finale : structure, dimensions, alignements, espaces, cartes, images, titres, boutons, lignes de texte, onglets et détails visuels. Le propriétaire exige que les squelettes ne soient pas des blocs génériques approximatifs.
6. Le squelette doit conserver son animation/clignotement environ 3 secondes après que la page soit prête, avec une durée maximale de 5 secondes, puis laisser place au contenu réel. Cette temporisation doit être vérifiée pour ne pas bloquer indéfiniment l'accès à la page.
7. Prévoir un traitement d'erreur explicite : si la page cible ne termine pas son chargement, afficher un état d'erreur ou une possibilité de réessayer plutôt que de laisser l'ancien contenu ou un chargement trompeur.

**Autre constat statique à examiner :**
- site/loading-animations.js met actuellement en place un masque global translucide avec l'animation du sac VAlex.
- Dans site/_worker.js, la transformation du script principal remplace des appels de squelettes historiques par un marqueur caché et tente facultativement d'appeler window.__vaSkeletonKit.show(...).
- Aucune définition de ce kit n'a été trouvée dans les deux fichiers principaux examinés (site/index.html et site/_worker.js). Il faut donc vérifier le HTML réellement servi et les scripts complémentaires afin de déterminer quel squelette apparaît effectivement en production.
- La fonction skeleton(...) existe dans le code source consulté, mais sa présence dans le fichier ne suffit pas à prouver qu'un squelette détaillé est rendu après transformation par le Worker.

**Vérifications obligatoires lors de l'audit :**
- Reproduire au minimum accueil → Compte, Compte → Accueil, accueil → une page boutique/vendeur, et plusieurs transitions rapides successives.
- Tester avec réseau rapide, réseau ralenti, perte momentanée de connexion et réponses serveur en erreur.
- Relever l'ordre réel des changements d'en-tête, de route, de contenu de #view et de masquage de l'animation.
- Vérifier qu'une ancienne requête terminée tardivement ne peut pas réécrire le contenu d'une route plus récente.
- Tester les squelettes page par page et comparer leurs dimensions et leur structure à la page finale.

**Priorité provisoire : élevée — cohérence de navigation et impression de chargement incomplet.** La piste V.account()/Promise.all et le délai de repli de 4 secondes sont identifiés dans le code; la reproduction de bout en bout reste à faire.

### 4. Publication d'un produit — demander l'image comme toute première étape

**Demande du propriétaire :**
- Lorsqu'un vendeur commence à publier un produit, la première étape doit lui demander de sélectionner ou d'ajouter l'image du produit.
- L'image doit donc venir avant les étapes de nom, détails, variantes, prix et publication, et non être reléguée à une étape ultérieure.

**Vérification statique de main (lecture seule) :**
- Le parcours de publication préparé par site/_worker.js déclare actuellement les étapes dans cet ordre : Produit, Détails, Variantes, Photos, Prix, Publier.
- La sélection des photos générales apparaît donc après les étapes Produit, Détails et Variantes dans le parcours consulté.
- Le propriétaire demande un changement explicite de cet ordre. Le présent constat ne modifie pas le formulaire.

**Travail à effectuer lors de la phase de correction :**
1. Revoir le parcours pour faire de la sélection de l'image la première étape.
2. Vérifier les conséquences de cette image sur la classification automatique, la suggestion de catégorie et la prévisualisation.
3. Conserver la possibilité de corriger la catégorie et les informations proposées automatiquement.
4. Vérifier l'édition d'un produit existant, les produits sans image, l'échec d'upload, les formats et tailles acceptés, ainsi que le retour à l'étape précédente.
5. Contrôler le flux complet vendeur → publication → carte publique → fiche produit acheteur, sans inventer ni publier de produit réel pendant les essais.

**Qualification :** demande d'amélioration du parcours de publication, confirmée par l'ordre actuellement présent dans le code consulté. Aucun produit ni fichier image n'a été modifié.

### 5. Produits numériques — impossibilité signalée de publier des e-books et des formations

**Signalement du propriétaire :**
- Lorsqu'il essaie de publier un produit numérique, il ne parvient pas à publier des e-books ou des formations.
- Il souhaite que VAlex innove et permette de proposer ce type de produit, au lieu de limiter le parcours aux produits physiques classiques.

**Vérification statique initiale (lecture seule) :**
- Dans les éléments examinés — parcours de publication de site/index.html et site/_worker.js, ainsi que supabase/functions/valex-product-api/index.ts — aucun parcours clairement identifiable et dédié à la publication, à la vente et à la livraison d'un e-book ou d'une formation n'a été trouvé.
- Cette recherche ciblée ne suffit pas à prouver qu'aucun champ ou traitement n'existe ailleurs dans le dépôt. Le blocage concret signalé par le propriétaire doit être reproduit avec des données de test et le schéma complet doit être audité.

**Étude nécessaire lors de la phase de correction :**
1. Définir clairement les types de produits numériques à prendre en charge, au minimum e-books et formations, sans les mélanger aux produits physiques.
2. Examiner le formulaire vendeur, les catégories, les champs de produit, les validations, l'API, le stockage et les règles d'accès.
3. Définir le parcours d'achat côté client et la manière dont l'acheteur autorisé accède au contenu après confirmation du paiement VAlex.
4. Prévoir la protection des fichiers et contenus achetés contre l'accès public non autorisé, le partage accidentel de liens privés et la livraison à un acheteur non autorisé.
5. Définir la présentation publique, le prix, les informations du contenu, les mises à jour éventuelles et les modalités de livraison propres à chaque format.
6. Traiter les formations comme un format qui peut nécessiter plusieurs leçons ou ressources, et pas seulement comme une photo ou un fichier joint à un produit physique.
7. Vérifier les conséquences sur commandes, historique d'achat, remboursements internes VAlex, support et espace acheteur.

**Priorité provisoire : élevée — capacité commerciale et type de produit manquant.** Le propriétaire signale l'impossibilité d'effectuer ces publications; l'absence d'un parcours numérique dédié est une première observation dans le périmètre de code examiné, à confirmer par audit complet du modèle et du flux.

### 6. Formulaire produit — gel/blocage au choix « 1 pièce » ou « Ensemble »

**Signalement du propriétaire :**
- Dans le formulaire de publication, à l'étape 2, il choisit entre un produit vendu en une seule pièce et un ensemble composé de plusieurs pièces.
- À ce moment, l'interface se bloque : il ne peut plus continuer à utiliser le site.
- Le propriétaire indique que le problème persiste même après avoir redémarré le site et que l'application reste ensuite bloquée.
- Le parcours est donc considéré comme bloquant pour la création d'un produit.

**Vérification statique de main (lecture seule) :**
- Le code injecté par site/_worker.js crée les choix radio « 1 pièce » et « Ensemble », puis gère le changement avec un gestionnaire d'événement change délégué sur le formulaire.
- Lors du changement, ce gestionnaire met à jour l'état de composition, affiche ou masque la liste des pièces et reconstruit les lignes de pièces.
- Le fichier tests/product-composition-toggle.test.mjs contient deux tests statiques qui vérifient la présence de cette structure et de certains comportements attendus.
- Ces tests vérifient principalement des motifs de code et la structure du gestionnaire. Ils ne constituent pas une reproduction réelle dans un navigateur et ne démontrent pas que le formulaire fonctionne sans blocage sur Android ou ordinateur.
- La cause du gel n'est donc pas confirmée par cette lecture statique. Le fait que le code contienne un gestionnaire et des tests statiques n'invalide pas le symptôme rapporté.

**Vérifications obligatoires lors de l'audit :**
1. Reproduire les deux choix séparément, puis passer plusieurs fois de « 1 pièce » à « Ensemble » et inversement.
2. Tester l'ajout, la modification et la suppression des lignes de pièces.
3. Vérifier les erreurs JavaScript, les exceptions, les événements du formulaire, les mutations DOM, les valeurs de l'état et les données conservées lors du changement d'étape.
4. Vérifier qu'aucun gestionnaire ne remplace ou ne détruit un panneau parent, ne crée des identifiants dupliqués et ne laisse des références DOM invalides.
5. Vérifier si le blocage reste présent après un retour arrière, une navigation vers une autre page et un rechargement, sans supprimer ni réinitialiser les données réelles du propriétaire.
6. Tester sur téléphone Android et ordinateur avec un produit brouillon de test, sans publier de produit ni modifier le stock réel.
7. Ajouter un test navigateur de comportement, pas seulement des assertions de texte source, une fois la cause isolée.

**Priorité provisoire : critique pour le parcours vendeur — formulaire de publication bloqué.** Le symptôme est rapporté par le propriétaire, mais la cause technique doit être reproduite. Ne pas utiliser le compte ou les produits réels pour provoquer volontairement le blocage.

### État général et limites de cette inspection

- Tous les constats techniques ci-dessus proviennent d'une lecture seule de la branche main du dépôt officiel princemacy/Valex-boutique-.
- Les problèmes décrits par le propriétaire sont consignés comme signalements; les observations de code sont séparées des comportements qui nécessitent une reproduction dans le navigateur.
- Aucun fichier applicatif, formulaire, catégorie, produit, image, compte, commande, solde, paiement ou donnée de production n'a été modifié.
- Aucun test de publication réelle, aucun achat, aucun transfert, aucun remboursement, aucune migration et aucun déploiement n'a été lancé.
- **Consigne maintenue : ne rien corriger pour le moment.** Le présent commit ne met à jour que le cahier central. Attendre une instruction explicite du propriétaire avant de commencer la phase de correction.

## Correction P0 — 22 décembre 2026 : gel de « Nouveau produit »

La demande explicite du propriétaire autorise la correction sur une branche dédiée. La consigne historique de ne pas corriger est donc remplacée pour ce seul P0.

**Cause reproduite :** le MutationObserver posé sur #tb relance ensureEditor() à chaque mutation du formulaire. ensureEditor() appelle bindAutoCategory(), puis updateCategoryLock() réécrivait #vx-category-lock.textContent même lorsque le texte était identique. Cette écriture produisait une nouvelle mutation et pouvait entretenir une boucle sans fin. Sur l’étape Photos, setAutoCategoryStatus() réécrivait aussi systématiquement le libellé et le badge, avec le même risque.

**Vérification des autres pistes :**
- Dans main au départ, $ renvoie un élément unique et $$ renvoie Array.from(document.querySelectorAll(...)); updateWizardPaneVisibility() utilisait $$. Les erreurs $(...).forEach du 20 décembre ne correspondaient donc pas à l’expression présente dans ce commit.
- La composition est stockée dans window.__VALEX_PRODUCT_META pendant la session du formulaire. Le runtime injecté ne restaure pas cette composition depuis localStorage.
- Le gel reproduit est une boucle JavaScript/DOM, et non la preuve d’un voile visuel qui bloque uniquement les clics.

**Correctif :** n’écrire les textes de catégorie et de classement que lorsqu’ils changent réellement. Le test navigateur exécute le runtime réel du Worker dans Chromium avec un formulaire synthétique, alterne « 1 pièce » et « Ensemble », teste l’ajout et la suppression de pièces, vérifie les clics hors du formulaire et couvre le statut de classement automatique. Un garde de diagnostic arrête une boucle après 20 rappels pour que le test échoue proprement au lieu de figer le runner.

**Validation avant correctif :** le premier commit de la PR #372 a fait échouer le contrôle unitaire ajouté et le test Chromium sur « selecting Ensemble » (MutationObserver repeated 21 times). Cette exécution confirme la régression avant correction.

**Validation finale sur le commit 45bb3ad5c50710d5ad9e48ab482d18f54fca38ba :**
- npm run check : réussi.
- npm test : 443 tests réussis, 0 échec.
- npm run dry-run : réussi (wrangler deploy --dry-run, aucune publication).
- Smoke test Playwright/Chromium : réussi sur le Worker local, y compris les bascules répétées entre « 1 pièce » et « Ensemble », l’ajout et la suppression de pièces, le statut de classement automatique et les scénarios de navigation déjà couverts.
- Workflows GitHub Verify et VAlex Worker UI smoke tests : réussis. Les quatre workflows de validation associés à la PR, y compris les tests SQL de migrations, sont également terminés avec succès.

Aucun produit réel n’a été créé ou publié, aucune donnée vendeur/Supabase n’a été modifiée, et cette PR n’a pas été fusionnée ni déployée.


## Suivi — 22 décembre 2026 : publicité, portefeuille et produits numériques

### Réservations publicitaires
- Deux tentatives d'achat ont atteint `public.ad_purchase` le 21 décembre; aucune n'a créé de campagne.
- La première a échoué sur le contrôle différé du grand livre, qui ne voyait pas la contrepartie de compensation à cause de RLS. Le correctif est fusionné (#379) et appliqué en production sous `20261222075843_ledger_check_balanced_rls_definer`.
- Vérification production : `SECURITY DEFINER`, `search_path` fixé, `row_security=off`, pas d'exécution directe pour `anon` ou `authenticated`; trigger présent.
- La seconde tentative a été refusée avant débit avec un manque de 50 GDS. Standard 1 h coûte 50 GDS; Premium applique ×10.
- Aucune campagne n'était enregistrée au contrôle. Le cron `valex-ad-tick` tourne toutes les cinq minutes. Après paiement, la campagne reste en attente de modération et de créneau.
- `media-staging` est intentionnel : l'image publicitaire reste privée jusqu'à l'approbation par un modérateur AAL2. Ne pas contourner cette étape.
- L'interface affiche le solde disponible et le manque estimé; le serveur garde le dernier mot avant tout débit.

### E-books et formations
- `products.product_type` accepte `physical`, `book`, `ebook` et `course`, mais le formulaire et l'API produit ne transmettent pas ce champ; les fiches vérifiées en production sont toutes `physical`.
- Aucun fichier numérique, droit de téléchargement ou bucket privé dédié n'a été trouvé.
- `place_order` exige une adresse ou un retrait, calcule la livraison et décrémente le stock des variantes. Aucun accès numérique n'est délivré après paiement.
- Ne pas exposer les types `ebook`/`course` avant de construire le stockage privé, les droits d'achat, les liens temporaires, la livraison dans le compte et les tests d'annulation/remboursement.

PR fusionnées pendant ce suivi : #377 (vidéo), #378 (chargement Compte), #379 (grand livre), #380 (alignement de migration). Les validations unitaires, Worker/Chromium et PostgreSQL 17 sont passées. Aucun achat publicitaire réel n'a été lancé par les tests.

## Correction — 22 décembre 2026 : formulaire Google en double

- Cause : le Worker affichait un formulaire d'inscription Google supplémentaire (iv-google-onboard) sur la route Compte, alors que la SPA possède déjà le formulaire natif googleFinishCard.
- Correction : suppression du rendu et du traitement du formulaire Worker. La route Compte laisse maintenant le formulaire natif de site/index.html gérer la finalisation.
- Conservation : redirections vers les invitations client/vendeur et le consentement partenaire; le rattachement automatique des parrainages pour les profils déjà complets reste en place.
- Le formulaire natif conserve ses contrôles et son enregistrement : prénom, nom, nom d'utilisateur, âge, téléphone, département, mot de passe, confirmation et acceptation des conditions.
- Aucun schéma, aucune migration, aucun compte ni aucune donnée Supabase de production n'ont été modifiés.
- Un test de non-régression vérifie que le formulaire natif reste présent et que le formulaire Worker supprimé ne revient pas.


## Correction P1 — 22 décembre 2026 : navigation sous réseau lent

**Causes confirmées :**
- L’override connecté de `V.account()` ne resynchronisait pas la classe `body.auth-login` après la restauration de session. Cette classe masquait `#tabbar`, même lorsque `S.user` était disponible.
- Le masque `#vaPageLoader.is-visible` utilisait `pointer-events:auto` et pouvait intercepter les clics pendant une requête lente.
- `V.myOrders()` écrivait dans `#view` après sa requête Supabase sans vérifier si la route, le rendu ou la session étaient toujours les mêmes.

**Correctifs :**
- Synchroniser `auth-login` à chaque exécution de l’override du compte.
- Rendre le masque de chargement traversable (`pointer-events:none`) afin de préserver les actions de navigation.
- Protéger `V.myOrders()` par un jeton de navigation, un jeton de rendu et l’identifiant utilisateur; ignorer les réponses et erreurs devenues obsolètes.
- Versionner le CSS de chargement, mettre à jour le préchargement PWA et synchroniser l’empreinte CSP entre `_headers` et le Worker.

**Validation sur la branche dédiée `fix/navigation-races-20261222` / PR #385 :**
- `npm run check` : réussi, CSP et syntaxe valides.
- `npm test` : 460 réussis, 0 échec.
- Contrôles TypeScript/Deno des Edge Functions : réussis.
- `wrangler deploy --dry-run` : réussi; aucune publication exécutée.
- Smoke Playwright/Chromium du Worker local : réussi sur le trajet compte connecté → « Mes commandes » suspendu → Accueil → libération de la réponse tardive; la page d’accueil reste affichée.
- Les tests unitaires ajoutés ont échoué sur le commit de test seul avant l’ajout du correctif, puis réussi après correction.
- Validation navigateur « avant correctif » : le même smoke Playwright sur `main` a échoué avec `pointerEvents: "auto"` au lieu de `"none"` sous requête lente (PR test-only #386, fermée après constat); le smoke a réussi sur la branche corrective.

Aucune migration, donnée de compte/commande, transaction, solde ou paiement réel n’a été modifié.

**Livraison :** PR #385 fusionnée dans `main` le 22/12/2026 (commit `5496cf4a6765f015babae1863ebf46f672ae90eb`). Cloudflare Worker `valexboutique` a reçu la version `442597d1-4350-4120-84c8-9df2e432c945` avec 100 % du trafic. La validation sur le téléphone du propriétaire reste à faire.


## Correction P1 — 22 décembre 2026 : fil vidéo et retour après publication (PR #387)

**Causes confirmées :**
- La branche « Pour toi » de `V.feed(startId)` utilisait `rankedIds` sans jamais déclarer cet identifiant. L'ouverture directe d'une vidéo publiée pouvait donc s'arrêter sur une erreur JavaScript.
- Le fil vidéo attendait plusieurs requêtes Supabase sans délai global. Si l'une d'elles ne répondait jamais, le spinner restait affiché.
- Le délai générique de rendu de `V.set()` était lui aussi de 15 secondes et remplaçait tout le contenu de la page. Un délai vidéo identique entrait en concurrence avec ce mécanisme.
- `moderateVideoRequestWithRetry()` pouvait attendre indéfiniment la réponse de l'Edge Function de modération.

**Correctifs :**
- Construire un `Set` à partir des identifiants vidéo et produit classés, puis utiliser `.has(startId)` avant la recherche directe d'une vidéo.
- Limiter le chargement du fil à 12 secondes, avant le délai générique de 15 secondes; afficher « Chargement bloqué » et un bouton « Réessayer ».
- Vérifier la route, le jeton de rendu et la présence du conteneur DOM avant toute écriture tardive, afin qu'une ancienne requête ne remplace ni le message de reprise ni une autre page.
- Limiter l'appel de modération automatique à 135 secondes. En cas de dépassement, garder le média privé, retourner `moderation_request_timeout`, afficher un message explicite demandant de ne pas renvoyer le même fichier et ne pas relancer immédiatement le même traitement IA en parallèle.
- N'ouvrir le fil directement après l'envoi que si la modération a confirmé le statut `published`.
- Recalculer et synchroniser le hash CSP entre `site/index.html`, `site/_headers` et `site/_worker.js`.

**Validation sur la branche dédiée `fix/video-feed-deadlines-20261222` / PR #387 :**
- Les tests de régression ajoutés en premier ont reproduit les trois défauts; les 460 tests déjà présents passaient sur ce commit de test.
- `npm run check` : réussi; secrets absents, syntaxe valide et hash CSP synchronisé.
- `npm test` : 463 réussis, 0 échec.
- `npm run dry-run` : réussi; aucune publication exécutée.
- Workflows PostgreSQL isolés : migration smoke, audience produit, vues/recherche/Excel et quota IA réussis. Aucune migration n'a été appliquée à la base de production.
- Smoke Playwright/Chromium du Worker local : réussi, y compris l'ouverture directe d'une vidéo publiée et l'affichage du bouton de reprise lorsque `feed_get` est volontairement bloqué.
- Aucun fichier vidéo réel, compte client, commande, solde, achat ou paiement réel n'a été utilisé.

**Statut de livraison :** PR #387 fusionnée dans `main` le 22/12/2026 (commit `37912b48184c408ecf10d954da2b0f17f9e5a7d5`) et déployée sur Cloudflare Worker `valexboutique` (version `3049d5e3-3205-477d-908e-42e5b3a051f9`, 100 % du trafic lors du contrôle). La validation sur le téléphone du propriétaire reste à faire.


## 2026-12-22 — réconciliation de la migration publicitaire déjà appliquée

- Comparaison de `supabase_migrations.schema_migrations` en production avec le répertoire `supabase/migrations` de `main` : la version `20261221102002`, nommée `fix_ad_payment_queue_seq_and_ad_tick_cron`, était enregistrée comme appliquée dans Supabase mais son fichier SQL manquait dans GitHub.
- Le SQL exact a été relu dans l'historique Supabase et restauré dans le dépôt sous `supabase/migrations/20261221102002_fix_ad_payment_queue_seq_and_ad_tick_cron.sql`.
- Cette migration corrige l'ancienne fonction `ad_payment_prepare` afin de ne plus fournir manuellement `queue_seq` (colonne identité ALWAYS), et programme `valex-ad-tick` toutes les cinq minutes.
- Vérifications de production en lecture seule : le cron existe, est actif et a réussi 288 exécutions sur les dernières 24 heures, sans échec observé; sa dernière exécution contrôlée a réussi. La fonction `private.ad_moderate_legacy` appelle également `public.ad_tick()` après approbation.
- **Important :** cette restauration est uniquement un rétablissement du fichier historique dans GitHub. La migration a déjà été appliquée en production; elle ne doit pas être rejouée ni réappliquée.
- Audit des tentatives publicitaires du 21/12, en cohérence avec les notes du suivi déjà consignées : deux appels ont atteint `ad_purchase`, sans création de campagne. Le premier a échoué au contrôle d'équilibre du grand livre (corrigé ensuite par #379 et la migration `20261222075843_ledger_check_balanced_rls_definer`); le second a été refusé avant débit faute de 50 GDS. Le tarif standard d'une heure est de 5 000 centimes (50 GDS), le Premium de 50 000 centimes (500 GDS).
- État actuel contrôlé : 0 campagne, 0 événement publicitaire et 0 tentative de paiement publicitaire dans la base. Aucune écriture de débit publicitaire n'a été trouvée dans le grand livre. Aucun remboursement ni crédit de compensation n'est à exécuter sur la base de ces deux tentatives.
- Aucun achat réel, aucune écriture financière, aucune migration de production et aucun changement de fonction en production n'ont été effectués pendant cet audit.


## Correction P1 — 22 décembre 2026 : formulaire Ambassadeur (PR #389)

**Bugs reproduits depuis la vidéo :**
- Le numéro de téléphone pouvait être saisi avec une longueur libre; le préfixe pays n'était pas verrouillé.
- Un retour depuis TikTok ou une actualisation réinitialisait le formulaire.
- Les espaces répétés permettaient de contourner le minimum utile de caractères.
- Les erreurs n'étaient pas toujours rattachées au bon champ avec un état rouge visible.
- La section « Votre objectif » n'était pas suffisamment claire.

**Correctifs apportés sur `fix/ambassador-draft-haiti-phone-20261222` :**
- Le préfixe `+509` est affiché à part dans un élément non éditable. Le champ accepte exactement huit chiffres; coller un numéro complet haïtien enlève le `509` et conserve les huit chiffres locaux. Un collage non haïtien est rejeté, pas tronqué silencieusement.
- Le brouillon est sauvegardé automatiquement dans le `localStorage` du navigateur, sous une clé distincte par identifiant utilisateur, avec version et expiration de sept jours. Il restaure aussi le téléphone, le nombre d'abonnés, les catégories et les cases cochées après un rechargement ou un retour vers le navigateur depuis TikTok. Il est effacé après l'enregistrement réussi de la candidature.
- **Limite connue :** le brouillon est local à cet appareil/navigateur; il n'est pas synchronisé entre appareils et il disparaît si l'utilisateur efface les données du navigateur. Aucun brouillon n'est envoyé au serveur avant l'envoi explicite de la candidature.
- Les champs texte sont normalisés avant validation (espaces, espaces insécables et caractères invisibles). Le plan de promotion exige 40 caractères utiles : le contrôle serveur existant impose au moins 40 caractères pour `store_content_plan`, et le même texte alimente ce champ ainsi que `collaboration_goal` (minimum serveur de 30).
- La section est intitulée « Votre objectif » et contient le choix d'objectif et le plan de promotion.
- Les erreurs ont un message sous le champ concerné, une bordure/fond rouge, un résumé accessible en haut et un focus/scroll automatique. Une validation dédiée des abonnés exige un entier non vide; les valeurs valides ne sont pas rejetées par une expression régulière incorrecte.
- Les URL des assets Ambassadeur et CSS ont été versionnées. Le cache PWA est passé à `valex-static-v91` dans `site/sw.js` et dans la copie embarquée par `site/_worker.js`, afin de ne pas conserver l'ancien formulaire sur Android.

**Vérifications avant fusion sur le commit `a772270b4d72cb8356f9406e9851ae045f2e538d` :**
- `npm run check` : réussi (secrets, syntaxe et intégrité des assets/CSP).
- `npm test` : **468 tests réussis, 0 échec**.
- Workflows PostgreSQL isolés (migrations, quota, catalogue, vues/recherche/Excel) : tous réussis. Aucun SQL n'a été appliqué à la base Supabase de production.
- Playwright/Chromium avec le Worker réel local : réussi. Le scénario utilise un compte synthétique, intercepte Supabase, colle un numéro `+509`, refuse un collage incorrect, sauvegarde le brouillon, recharge la route et vérifie la restauration du nom, du téléphone, du nombre d'abonnés, du plan et des catégories; il vérifie aussi l'erreur rouge du plan avec espaces répétés. Aucune RPC de candidature réelle n'est envoyée.
- Contrôles GitHub sur le commit fusionné : `verify`, `worker-ui-smoke`, `quota-migration`, `migration-smoke`, `product-audience`, `views-search-excel` et `validate` tous réussis.

**Fusion et publication :**
- PR #389 fusionnée dans `main` le 22/12/2026 à 20:57 UTC, commit de fusion `8329c44a33b150518ec4752d8a0279bda3167a5c`.
- Cloudflare Workers Builds a exécuté avec succès `npm run check && npm test` pour ce commit; build `8ba2bf65-66e2-451e-abba-fa9b24e9f594`, résultat `success`.
- Déploiement Cloudflare du Worker `valexboutique` : déploiement `0594905c-e464-445f-959e-48d19f2b7dea`, version `15ea81e0-a0e1-4271-b005-f3f26945798f`, **100 % du trafic**. Le domaine `valexboutique.store` est relié à cette version.
- Vérification publique : `sw.js` sert `valex-static-v91` et les nouvelles URL d'assets; le JS public `account-programs.js?v=20261222-ambassador-draft1` contient les fonctions de brouillon, le préfixe `+509` non éditable, la limite à 8 chiffres, le collage normalisé et la validation du plan. La feuille `app.css?v=20261222-ambassador-form1` contient les styles d'erreur rouge.
- Smoke test navigateur sur le domaine public, route `#/programme-ambassadeur` : réussite. La route reste ouverte, le script se charge sans erreur navigateur visible, et un visiteur non connecté reçoit le bloc « Ou dwe konekte » avec le lien vers son compte. Aucun formulaire n'a été soumis et aucune RPC d'écriture n'a été déclenchée.

**Limites et recette propriétaire :**
- Le brouillon est local au navigateur/appareil et n'est pas synchronisé entre appareils.
- Le test public a été effectué en visiteur non connecté. La vérification finale sur un compte propriétaire, sur son téléphone Android, reste à faire pour confirmer l'enregistrement local en situation réelle et le retour de TikTok.
- Aucun compte, candidature, solde, achat, commande ou paiement réel n'a été modifié; aucune migration Supabase de production n'a été exécutée pour L6.


## Correction P1 — 22 décembre 2026 : récupération du quota de photos bloqué (PR #390)

**Signalement du propriétaire :** la sélection de plusieurs photos est affichée, mais l’ajout est refusé dès la première photo avec le message indiquant que la limite quotidienne de photos de la boutique est atteinte.

**Diagnostic en lecture seule de la production Supabase :**
- La politique active autorise 20 images par boutique et par jour; la limite par produit est 10 médias en base (le formulaire conserve la limite d’interface de 8 photos par produit).
- Le compteur de la journée était à 20/20.
- Les 20 réservations correspondaient à 20 images approuvées dans l’ancien bucket public `product-images`, envoyées par le propriétaire de la boutique, sans `product_id`.
- Les 20 fichiers Storage existaient encore, mais aucune référence n’a été trouvée dans `product_images` (chemin brut ou préfixé), les campagnes publicitaires, les logos/bannières des boutiques ou les avatars.
- Aucun objet n’a été supprimé pendant le diagnostic. Aucun compteur ni paramètre de quota n’a été modifié en production.

**Cause :** les anciennes images publiques non rattachées continuaient de consommer le compteur quotidien même si elles n’étaient plus utilisées. Le correctif multi-sélection précédent (#383) n’avait pas réparé cet état hérité.

**Correctif sur `fix/product-photo-quota-reclaim-20261222` / PR #390 :**
- La récupération n’est déclenchée qu’après un refus explicite du serveur pour quota quotidien, et au plus une fois par sélection.
- Elle cherche uniquement les images approuvées de la même boutique, envoyées par le propriétaire courant, dans l’ancien bucket public `product-images`, sans produit lié, non supprimées et âgées de plus d’une heure.
- Les chemins déjà présents dans le brouillon produit en cours sont exclus. La référence `product_images` est vérifiée avec le chemin brut et le préfixe historique.
- Le client appelle le service existant `valex-media-moderation` avec l’action `retire`. Le serveur revérifie les références avant de supprimer l’objet Storage puis d’appeler `storage_release` pour libérer le quota et les octets réservés.
- Le fichier refusé est retenté une seule fois si au moins une ancienne image a été retirée. Si aucune image sûre n’est récupérable, l’erreur de quota reste affichée.
- Les nouvelles images continuent d’être téléversées dans le bucket privé `media-staging` et restent soumises à la modération.
- Le plafond de 20 images/jour, le maximum de 8 photos dans le formulaire, le maximum DB de 10 médias par produit et le stockage maximal de 1 Gio ne sont pas augmentés. Aucune migration SQL n’est nécessaire.

**Validation sur le commit corrigé `c0e943de25bbb940cc081e43a69efbfc7b417b54` :**
- `npm run check` : réussi; secrets absents, syntaxe et hash CSP synchronisés.
- `npm test` : **469 tests réussis, 0 échec**.
- `npm run dry-run` : réussi.
- Workflows PostgreSQL isolés : tests de quota IA, cohérence produit, migrations, vues/recherche/export réussis.
- Smoke test Playwright/Chromium avec le Worker local : réussi.
- Cache PWA incrémenté de `valex-static-v91` à `valex-static-v92`; copie embarquée dans `site/_worker.js` synchronisée.
- Hash CSP recalculé et synchronisé entre `site/_headers` et `site/_worker.js`.

**Portée et recette :**
- Aucun produit réel, commande, paiement, solde, transaction ou schéma Supabase n’a été modifié par les tests.
- Le nettoyage se déclenche uniquement lors d’un prochain envoi bloqué par le quota, après publication de cette correction. Le diagnostic n’a pas supprimé les 20 anciens objets.
- Le smoke test automatisé couvre le Worker et les parcours responsives généraux; il ne remplace pas la recette finale du formulaire photo connecté sur le téléphone Android du propriétaire.


## Correction P1 — 22 décembre 2026 : formulaire produit en trois étapes, photos par variante et minimum de commande (PR en préparation)

**Demande issue des captures du formulaire vendeur :**
- Retirer le supplément de prix facultatif par couleur.
- Corriger l’import des photos associées aux variantes.
- Ajouter un minimum facultatif de pièces par commande.
- Réduire les textes et commandes à l’écran, sans supprimer les règles de stock, les prix de variantes ni les tarifs de lots.
- Passer le parcours de six à trois étapes et corriger le retour de défilement au bas de page après « Continuer ».

**Diagnostic :**
- La base de production ne contenait pas de colonne `minimum_order_quantity`. `max_per_buyer` est un plafond par acheteur et ne constitue pas un minimum.
- La sélection de plusieurs photos par produit existait déjà; le point fragile était le parcours de photos propres aux variantes, avec un sélecteur et un import répétés dans chaque carte.
- Le Worker réécrivait lui aussi l’interface du formulaire; les changements ont donc été synchronisés entre le HTML de base et ses remplacements.
- Deux commits ajoutés sur `main` par Claude pendant cette tâche conservent la reprise de page et les brouillons locaux. La branche finale a été recréée depuis ce `main` récent pour préserver cette fonction.

**Interface proposée :**
1. **Produit** — photos générales, nom, catégorie et description.
2. **Variantes** — options, tailles/modèles, couleurs, prix, stock et photos ciblées.
3. **Vente** — prix, livraison et minimum facultatif de pièces.

- Le compteur est désormais « Étape 1 sur 3 » dès le premier rendu.
- « Continuer » fait défiler le conteneur réellement scrollable vers le haut de la nouvelle étape (`#cmain` si nécessaire, sinon la fenêtre).
- Le bloc « Une couleur coûte plus cher ? » est retiré. Les prix par variante restent disponibles.
- Les prix de lot/carton sont conservés mais repliés dans « Tarifs de lots — facultatif ».
- Les explications longues du configurateur sont raccourcies.

**Photos des variantes :**
- Un seul sélecteur permet de choisir la variante cible et d’importer plusieurs images.
- La cible est capturée avant les opérations asynchrones; les clés temporaires `new:index` sont conservées jusqu’à la création des variantes, puis converties en vrais identifiants par le mécanisme de persistance existant.
- La galerie générale n’affiche que les photos sans variante. Les photos de variante restent visibles dans le gestionnaire central.
- La limite de 8 photos par produit, le mécanisme d’upload, le staging/modération et la récupération contrôlée du quota quotidien sont conservés.

**Minimum de pièces :**
- Migration `20261222110000_product_minimum_order_quantity.sql` : ajout de `products.minimum_order_quantity`, nullable, avec contrainte `NULL ou entier >= 1`.
- La vue `catalog_products` expose le champ sans retirer ses colonnes existantes.
- `place_order` totalise les quantités de toutes les variantes du même produit et refuse une commande insuffisante avant l’insertion de la commande et toute réservation de stock.
- Le formulaire vendeur enregistre le minimum; les fiches produit l’affichent; les ajouts au panier tiennent compte des quantités déjà présentes dans d’autres variantes; le panier et le checkout avertissent et bloquent si le minimum n’est pas atteint.
- Les produits dont le champ est `NULL` gardent le comportement actuel.

**Fichiers et validations préparés :**
- `site/index.html`, `site/_worker.js`, `site/app.css`, `site/sw.js`, `site/_headers`.
- Cache PWA passé de `valex-static-v92` à `valex-static-v93`; CSS versionné `20261222-product-wizard3`.
- Service Worker embarqué synchronisé dans le Worker Cloudflare.
- Hash CSP recalculé et synchronisé entre `site/_headers` et `site/_worker.js`.
- Simulation des 40 remplacements du Worker sur le HTML courant : toutes les ancres sont trouvées; le rendu simulé contient trois étapes, le gestionnaire photo central, le retrait de l’import par carte et les tarifs de lots repliés.
- Tests ajoutés/mis à jour pour le parcours, les photos, le minimum SQL, le panier et le cache PWA. La validation CI complète et la publication restent à confirmer avant fusion.


## Complément L6 — 22 décembre 2026 : identifiant technique des règles masqué

- Le libellé public de la case d’acceptation ne montre plus l’identifiant technique `2026-12-18-v2`; il indique simplement l’acceptation des Règles de partenariat Ambassadeur VAlex.
- La constante interne `RULES_VERSION`, le contrôle de version et l’enregistrement `partnership_rules_version` sont conservés. La preuve de la version acceptée n’est donc pas supprimée.
- L’examen du texte statique des règles n’a pas révélé de donnée personnelle directement identifiable dans les paragraphes. Aucun contenu métier des règles ni aucune donnée de candidature n’a été modifié.
- Le test de régression vérifie simultanément l’absence de l’identifiant dans le libellé visible et le maintien de la version dans l’enregistrement de consentement.
- Correctif isolé proposé dans la PR #393. La fusion et le déploiement ne sont pas considérés comme acquis tant que les contrôles GitHub et la vérification de production ne sont pas terminés.

## 2026-12-23 — Correctif P1 préparé : connexion au QG et validation du formulaire

- Audit de la PR historique #368 : elle avait un seul commit fonctionnel, mais sa base était 104 commits derrière \`main\`; elle n'a pas été fusionnée directement.
- Le code actuel envoyait toujours un utilisateur vers \`#/profil/me\` après une connexion réussie, même sur le sous-domaine \`qg.valexboutique.store\`. Le mot de passe vide n'était pas contrôlé avant l'appel Auth et les styles d'erreur du formulaire ne ciblaient pas les conteneurs \`.vlogin__field\`.
- Portage sur la ligne \`main\` : validation email/mot de passe avant authentification, erreurs visibles et reliées par \`aria-describedby\`, correction en direct à la saisie, retour vers \`#/qg\` lorsque l'hôte commence par \`qg.\`, profil standard sur le site public.
- CSS renommé en \`20261223-qg-login1\`; cache PWA incrémenté de \`valex-static-v93\` à \`valex-static-v94\`; Service Worker embarqué synchronisé dans \`site/_worker.js\`; hash CSP recalculé pour le script inline.
- Aucun accès privilégié n'est accordé par le frontend : la route \`#/qg\` garde ses contrôles d'autorisation côté serveur. Aucun secret, compte, paramètre Supabase, solde ou donnée financière n'est changé.
- Validation attendue : tests statiques et workflows isolés/Chromium. La connexion réelle sur le sous-domaine QG avec un compte administrateur autorisé reste une recette propriétaire séparée; aucun compte réel ne sera utilisé dans la CI.

## 2026-12-23 — Plafonnement global de la concurrence vidéo Elixir (PR #401)

- **Défaut identifié dans #398 :** le plafond `max_concurrency: 8` s'appliquait à chaque lot HTTP séparément. Plusieurs lots simultanés pouvaient donc lancer plus de huit RPC Supabase chacun et dépasser le plafond prévu par instance.
- **Correctif fusionné :** PR #401, squash commit `3f889243319f62819bc6d5d3b9b5ec91dcc98a82`. Un GenServer `Valex.Video.TaskPool` partagé par toutes les requêtes d'une instance BEAM gère maintenant une file FIFO et plafonne les RPC actifs à huit au total par instance.
- La file compte les événements actifs et en attente, avec un plafond de 40. Lorsqu'elle est pleine, le service répond HTTP 503 (`engine_busy`) et le navigateur reprend via le RPC Supabase existant. Chaque RPC conserve un délai HTTP de 5 secondes et une échéance de tâche de 5,5 secondes; l'appel d'un lot attend au maximum 29 secondes.
- **Test ajouté :** deux lots de 20 événements sont lancés simultanément; le test ExUnit vérifie que les 40 événements sont traités et que le pic de tâches actives ne dépasse jamais huit. Le faux RPC signale la fin seulement après avoir libéré son emplacement afin d'éviter une assertion sensible à l'ordonnancement.
- **Contrôles PR #401 sur le commit final `32743171f58c95ffd72953fa97c72d1ad989c021` :** Verify, formatage Elixir, ExUnit, smoke Worker/Chromium, quota PostgreSQL, migrations SQL isolées, audience produit, vues/recherche/export Excel et validation des scripts ont tous réussi. La revue automatique Codex n'a pas pu s'exécuter, car son quota de revue était atteint; aucun thread de revue inline n'était ouvert. Le diff a été relu manuellement.
- **Build et livraison Cloudflare après fusion :** Workers Builds a construit avec succès le commit `3f889243319f62819bc6d5d3b9b5ec91dcc98a82` (`npm run check && npm test`, puis `npm run deploy`). Build ID `ac8ad6a6-3c88-4030-aca9-a93252e7e138`. Déploiement `d3d9a3e4-604f-4f9d-a038-675af05e7650`; version Worker **805**, ID `b18fdf6e-7158-4a1c-85e5-2061c1dee8fa`, confirmée à 100 % du trafic au contrôle du 23/12/2026.
- **Limite de validation publique :** le contrôle d'API Cloudflare confirme la version active et le build réussi, mais l'outil de lecture web n'a pas pu ouvrir directement `https://valexboutique.store/`; aucune recette HTTP indépendante du domaine n'est donc déclarée ici.
- **Elixir en production : non activé.** Le Worker garde le repli Supabase tant que `VIDEO_ENGINE_URL` et `VIDEO_ENGINE_SECRET` ne sont pas configurés. Le compte Cloudflare connecté a refusé l'accès à Containers en indiquant que l'offre Workers Paid est requise. Aucun changement d'offre, achat d'hébergement, ajout de secret, migration SQL ou écriture financière n'a été effectué. La facturation Workers Paid (minimum documenté de 5 USD/mois, puis usage éventuel) doit être évaluée séparément avant activation.
- **Préparation de production restant à faire avant hébergement :** provisionner un runtime privé Elixir, générer et versionner `mix.lock`, configurer les variables/secrets côté hébergeur et Worker, tester `/healthz`, l'authentification Worker→Elixir, le repli Supabase et la charge avec un protocole contrôlé. Ne pas annoncer le moteur comme actif en production avant ces étapes.
## 2026-12-23 — Correction du timeout du pool vidéo Elixir (PR #403)

- **Régression démontrée avant correctif :** le test ExUnit ajouté dans la PR #403 a échoué sur le code initial après 1 seconde : Task.await n'a reçu aucune réponse après l'envoi du message {:task_timeout, ref}. Le journal de compilation signalait également que le gestionnaire de timeout ne pouvait jamais être atteint, car le gestionnaire générique {ref, result} interceptait tous les tuples à deux éléments.
- **Correction proposée :** le gestionnaire {:task_timeout, ref} est placé avant le gestionnaire de résultat générique, et ce dernier est limité aux références (when is_reference(ref)). Le délai de tâche reste à 5,5 secondes en production; une configuration interne au service permet de le raccourcir dans le test isolé.
- **Test de régression :** le faux RPC reste bloqué, le délai réel du TaskPool expire, et ExUnit vérifie que le lot reçoit failed_ids, que la tâche RPC est arrêtée et que le nombre d'emplacements actifs revient à zéro.
- La modification ne touche ni le Worker public, ni la base Supabase, ni les migrations, ni les soldes/paiements, ni les secrets. Le moteur Elixir reste désactivé en production tant que l'hébergement Containers n'a pas été volontairement activé et validé.
- Statut de livraison : PR #403 fusionnée dans main le 23/12/2026 par squash (commit `4dbaa5bd8c32b871be66006baf02d96f99ee3b2b`). Les cinq workflows CI de sa PR ont réussi. Aucun déploiement Workers/Containers ni activation du moteur Elixir n'a été effectué.

## 2026-12-24 — Correction du routage des conversations boutique vers Chat V2

- **Cause racine confirmée dans Supabase production, en lecture seule :** `public.open_conversation(p_shop,p_product,p_order)` délègue à `public.chat_start_shop(p_shop,p_product)`, qui crée/retrouve une ligne dans `public.chat_threads` et retourne son UUID. De même, `public.seller_open_conversation(p_order)` retourne un UUID de `chat_threads`.
- **Défaut frontend :** les quatre parcours qui consomment ces RPC naviguaient ensuite vers `#/messages/<uuid>`. Ce chemin était traité par l'ancien `V.chat()`, qui recherchait le même UUID dans `public.conversations`. Les deux tables ont des identifiants distincts : une ligne `chat_threads` n'existe pas dans `conversations`, d'où l'écran « Conversation introuvable ».
- **Correction préparée :** les parcours acheteur et vendeur issus de ces RPC doivent naviguer vers `#/messages/v2-<uuid>`. Pour les anciens liens déjà émis au format `#/messages/<uuid>`, le lecteur historique tente d'abord la table `conversations`; en l'absence de ligne, il délègue à `V.chatV2()`, dont le contrôle serveur vérifie que le membre courant appartient effectivement au fil. Les conversations historiques restent donc sur leur ancien lecteur, sans assouplissement RLS.
- **Brouillon conservé :** le texte préparé par `chatify()/startChat()` sous `valex_draft_<uuid>` doit être restauré dans le composeur V2 après l'ouverture du fil boutique.
- **Aucune migration supplémentaire requise pour cette correction de routage :** les RPC et les tables Chat V2 sont déjà présentes en production. La migration complémentaire de la PR #404 reste non appliquée et sert aux fonctions V2 complémentaires.
- **Test de régression :** test ajouté pour les quatre parcours vendeur/acheteur et le fallback des anciens liens. Il doit échouer sur le code non corrigé puis réussir après le correctif.
- **Compatibilité avec le schéma actuellement présent en production :** le module vérifie avant envoi si la colonne `client_msg_id` existe. Si elle manque, il n'envoie pas une colonne inconnue et affiche un avertissement explicite en cas d'envoi non confirmé; l'idempotence renforcée reste disponible après migration. Les RPC optionnelles de curseur lecture/livraison sont désactivées en mémoire après leur première absence et ne bloquent plus l'affichage des messages.

- Aucun message réel, conversation réelle, compte, fichier, solde ou paiement n'a été créé ou modifié. Les contrôles de Supabase ont été en lecture seule.
- État : PR #404 ouverte, prête pour revue et basée sur le main post-#406. Sur le head testé `fe88319ce15063dc978a8dc8f32cdb904d4e063e`, les cinq workflows sont verts : Verify, Chat V2 isolated PostgreSQL 17, AI quota PostgreSQL, Partner migration isolated SQL (3 jobs) et VAlex Worker UI smoke/Chromium. Le smoke ajoute désormais un fil boutique simulé avec message existant : il vérifie le rendu du message, la restauration du brouillon, l'envoi texte sans `client_msg_id` et la tolérance à l'absence des deux RPC de curseur.

- **Limite d’activation :** la migration complémentaire Chat V2 n'a pas été appliquée à Supabase production. La recherche de contacts V2 et les accusés de lecture/livraison renforcés restent indisponibles tant que cette migration n'est pas revue puis appliquée séparément. Le correctif de routage boutique et l'envoi texte sur les tables/fonctions existantes sont compatibles avec le schéma actuel; le smoke correspondant est simulé, pas une validation avec un compte réel.
- **Séparation des preuves :** test CI/Chromium local réussi; audit de schéma Supabase réel en lecture seule; aucune conversation, aucun message, compte, fichier, solde, paiement ou commande réelle créé/modifié; aucun déploiement Cloudflare; validation propriétaire sur téléphone encore requise.

## Mise à jour de production — 24 décembre 2026 (Chat V2 / L7)

Cette note remplace les limites d'activation indiquées dans la note de portage PR #404 ci-dessus : les étapes de fusion, déploiement Worker et migration Supabase sont maintenant réalisées.

- **Règle métier confirmée :** les conversations directes sont ouvertes entre tout type de compte : vendeur ↔ vendeur, vendeur ↔ acheteur et acheteur ↔ acheteur. La possession d'une boutique ou le rôle du profil ne constitue pas un filtre. Les protections légitimes restent actives : auto-message interdit, compte bloqué, blocage entre les deux participants et préférences de confidentialité du destinataire.
- **GitHub :** PR #404 fusionnée dans `main` par squash, commit `91ec4eca24b56476cb394adc79b87c09adacd393`. Les cinq workflows étaient verts avant fusion, dont le test PostgreSQL isolé comportant deux comptes vendeurs possédant chacun une boutique : recherche du second vendeur, ouverture d'un fil direct et messages dans les deux sens.
- **Cloudflare :** Worker `valexboutique` publié automatiquement le 24 décembre 2026 à 04:03:43 UTC. Déploiement `82453b44-0352-4a54-94ff-950e1ff506f1`, version `5a684692-9d0b-45d1-87bd-ba3439a43dcf` (version 810), 100 % du trafic. La version conserve les liaisons `ASSETS`, `MEDIA_BUCKET` et les secrets existants. Vérification HTTP publique : le module `/chat-v2.js?v=20261222-chat-v2a` et le Service Worker `/sw.js` sont servis par le site.
- **Supabase production :** migration complémentaire appliquée avec succès le 24 décembre 2026. Version distante enregistrée : `20261224041108`, nom `20261220020000_chat_v2_contacts_privacy_first`. Pour maintenir l'historique local/remote aligné, le fichier de migration du dépôt est renommé en `20261224041108_chat_v2_contacts_privacy_first.sql`; les workflows Verify, Chat V2 isolated PostgreSQL et les tests unitaires pointent désormais vers ce chemin.
- **Vérifications après migration :** colonnes `chat_privacy.show_in_directory` (défaut true) et `chat_messages.client_msg_id` présentes; RPC `chat_search_contacts`, `chat_start_direct`, accusés de lecture/livraison et vérification de blocage présents; permissions vérifiées : recherche et RPC réservées au rôle `authenticated`, pas à `anon`; trigger de limitation du premier message présent. Les politiques RLS membres/messages restent restreintes aux membres du fil et le paramètre de confidentialité reste propre à chaque utilisateur.
- **Non effectué sur données réelles :** aucun compte, message, conversation, commande, paiement ou solde n'a été créé ou modifié pour tester la communication en production. Le scénario vendeur-vendeur a été exécuté dans PostgreSQL isolé; la base de production a été contrôlée après migration en lecture de schéma, fonctions, permissions, triggers et historique.
- **Validation finale restante :** vérifier sur deux comptes vendeur réels, sur téléphone, que « Ajouter un contact » trouve l'autre vendeur et que chacun peut répondre. Cette validation propriétaire n'est pas simulée ni déclarée terminée.


## 2026-12-31 — Tarifs du portefeuille, plafonds et retrait Kobara (branche corrective)

**Demande du propriétaire et limites d’intervention :**
- Travail autorisé sur une branche dédiée, avec tests puis PR vers `main`.
- Ne pas fusionner, ne pas déployer, ne pas publier en production sans accord explicite.
- Aucun vrai paiement, aucun vrai retrait, aucune recharge et aucune opération financière de test.
- **Aucune modification Supabase** : ni table, ni donnée, ni paramètre, ni RPC, ni migration, ni déploiement Edge Function.

**État Supabase contrôlé en lecture seule le 31 décembre 2026 :**
- Le propriétaire confirme que `public.fee_grid` et la limite quotidienne de 20 sont déjà activées depuis le 31/12/2026.
- Les réglages lus sont `fee_grid_enabled=on`, `fee_grid_free_per_day=10`, `wallet_daily_limit=20` et `wallet_daily_limit_enabled=on`.
- Le déclencheur `wallet_daily_limit` appelle `private.guard_wallet_daily_limit()`. Le message serveur constaté est : `Limite atteinte : 20 recharges et retraits par jour. Réessayez demain. Les transferts restent possibles.`
- Le RPC `public.my_wallet_fee_quote(p_operation text, p_amount_cents bigint)` existe déjà et délègue à `private.wallet_fee_quote`. Il est utilisé côté portefeuille pour obtenir les montants exacts sans recalculer les taux dans le navigateur.
- **Écart de configuration important, à résoudre séparément avec l’accord du propriétaire :** `fee_grid_cap_to_displayed=on` est encore actif. Ce réglage plafonne les devis au taux historique affiché (3 % recharge, 5 % retrait), même lorsque `fee_grid` contient un taux supérieur. Le devis en lecture seule pour 75 000 GDS retournait 2 250 GDS de frais en recharge (3 %) et 3 750 GDS en retrait (5 %), et non les montants non plafonnés de la grille. À 5 000 GDS, il retournait également 3 % et 5 % au lieu de 3,9 % et 5,5 %. **Aucun paramètre n’a été changé.** Tant que ce réglage reste actif, les taux publiés sont présentés comme barème de référence et le devis affiché par VAlex avant confirmation prévaut.
- La fonction Edge `valex-kobara-recheck` existe déjà, est active en version 2 et n’a pas été modifiée ni redéployée. Son code actuel lit d’abord `GET /payments/{id}`; si Kobara répond 404, il consulte `GET /payments?limit=100` et cherche l’identifiant exact avant de conclure à l’absence du paiement. Le présent correctif reproduit cette précaution dans le lecteur de statut de `valex-kobara`.

**Correctifs préparés dans le dépôt sur `fix/wallet-fee-grid-withdrawal-20261231` :**
1. **Portefeuille — devis serveur :** suppression du calcul local fixe de 3 % et des libellés fixes 3 % / 5 %. Avant confirmation, l’interface appelle `my_wallet_fee_quote` avec `topup` ou `withdrawal`, ainsi que le montant en centimes. Elle ne présente que le montant payé ou débité et le montant reçu. Si le devis manque ou est incohérent, l’opération n’est pas lancée. Le lien discret « Tarifs » pointe vers `/documentation/frais-portefeuille/`.
2. **Plafonds :** le maximum de recharge est désormais 75 000 GDS par opération dans les limites chargées du portefeuille, le champ de saisie, les montants rapides et la validation serveur de `valex-kobara`. Le retrait reste plafonné à 75 000 GDS. Le transfert interne conserve sa limite indépendante et n’est pas modifié par ce plafond.
3. **Retrait Kobara :** pour un montant demandé `A`, la fonction envoie à Kobara `round(A / 0,95)` en centimes, afin qu’après la retenue externe de 5 % le net versé corresponde au montant demandé, avec arrondi monétaire au centime le plus proche. La retenue Kobara est absorbée par VAlex ; le calcul des frais internes du portefeuille reste séparé dans le RPC existant.
4. **Limite quotidienne :** si l’insertion de la recharge est refusée par le déclencheur et que le message commence par « Limite atteinte », `valex-kobara` transmet le vrai message au client avec HTTP 429, au lieu d’un message générique.
5. **Statut de paiement Kobara :** le lecteur de recharge interroge d’abord le point de lecture individuel. Sur 404, il lit la liste `/payments?limit=100`. Il ne marque la tentative échouée que si la liste a été lue correctement et que l’identifiant est absent. Si la liste est indisponible ou invalide, la tentative reste protégée en attente de vérification.
6. **Documentation :** ajout de `site/documentation/frais-portefeuille/index.html`, avec le tableau de taux demandé, les 10 opérations gratuites de moins de 250 GDS, le plafond 75 000 GDS, les 20 opérations quotidiennes, le calcul journalier à partir de 5 000 GDS et les transferts illimités à 3,5 %. Ajout du lien dans l’index de documentation, `llms.txt`, `llms-full.txt`, la FAQ et le guide acheteur. La documentation distingue le barème de référence du devis effectivement calculé tant que le plafonnement serveur est actif.
7. **Cache PWA / routage :** version du script portefeuille `20261231-wallet-fee-grid1`, cache PWA passé à `valex-static-v124`, copie du Service Worker embarquée dans `site/_worker.js` synchronisée. Le Worker sert la route documentaire dédiée et son URL figure dans le sitemap dynamique.
8. **Reçus :** le libellé historique du reçu de recharge n’affiche plus un taux fixe ; il indique « Frais de recharge VAlex » et conserve le montant calculé.

**Tests de régression mis à jour ou ajoutés :**
- Devis portefeuille par le RPC serveur, affichage de seulement deux montants, suppression des anciens libellés fixes et plafond de 75 000 GDS.
- Retrait Kobara majoré par `/0,95`, plafond serveur et message de limite quotidienne.
- Lecture individuelle Kobara suivie de la liste du marchand après un 404 ; aucune clôture en échec si la liste est indisponible.
- Page de tarifs publique, lien dans le portefeuille, ressources IA, Worker, sitemap et correspondance exacte entre le Service Worker source et sa copie embarquée.
- Les attentes de version PWA des tests existants sont mises à jour de v123 à v124.

**État de sécurité et livraison au moment de cette note :**
- Modifications limitées au dépôt GitHub sur la branche mentionnée ; PR et résultats CI à inscrire après leur création et leur vérification.
- Aucune fusion vers `main`, aucun déploiement Cloudflare, aucune publication du site public.
- Aucune modification de `fee_grid`, de `app_settings`, des fonctions SQL, des fonctions Edge en production ou des données Supabase.
- Aucun paiement, retrait, recharge, transfert, solde, compte ou reçu réel créé ou modifié.
- Le réglage `fee_grid_cap_to_displayed=on` reste un point bloquant pour appliquer effectivement les taux supérieurs de la grille ; il est laissé intact en attendant une autorisation distincte.


## Complément du 31 décembre 2026 — PR #509, version de reçu et état CI

- Le retrait Kobara utilise maintenant `Math.round(montant demandé en centimes / 0,95)` au centime le plus proche. La documentation officielle Kobara décrit une retenue de 5 % sur le montant brut et un versement net de 95 % (exemple public : 1 000 HTG brut → 950 HTG net). Le choix d'arrondi au centime proche évite un excédent inutile sur certains petits montants.
- Le reçu de recharge a remplacé le libellé fixe « Retenue VAlex (3 %) » par « Frais de recharge VAlex ». Son import et son entrée de cache portent désormais la version `20261231-receipt1`. La copie du Service Worker dans le Worker est de nouveau comparée octet pour octet à `site/sw.js` : égalité confirmée en lecture du dépôt.
- **PR #509** : ouverte vers `main`, puis convertie en brouillon car les workflows n'exécutent pas leurs étapes. À la dernière vérification, la branche était `fix/wallet-fee-grid-withdrawal-20261231`, head `46ca618e2e95dc6f3e734c0e38adb28171c5b5e6`, PR ouverte/non fusionnée.
- Première tentative CI sur le commit précédent : `Verify`, `Partner migration isolated SQL`, `AI quota isolated PostgreSQL`, `Chat V2 isolated PostgreSQL` et `VAlex Worker UI smoke tests` échouent sans étapes visibles (`steps=null`). Une relance de ces cinq workflows a été acceptée mais a reproduit le même résultat.
- Deuxième tentative sur le commit `46ca618e2e95dc6f3e734c0e38adb28171c5b5e6` : workflows `Chat V2 isolated PostgreSQL`, `VAlex Worker UI smoke tests`, `AI quota isolated PostgreSQL` et `Partner migration isolated SQL` échouent à nouveau sans étapes. Le job Worker UI `validate` échoue et son job Chromium est ignoré. La tentative `Verify` est encore en file d'attente au moment du contrôle. Les journaux du job Worker UI renvoient `BlobNotFound` ; aucune étape de test n'est donc prouvée.
- **Conclusion de validation :** les tests de régression sont présents dans le dépôt, mais les suites n'ont pas été exécutées par ces jobs. Aucun résultat vert n'est revendiqué. Ne pas fusionner ni déployer tant que les runners GitHub ne lancent pas réellement les étapes et que les workflows requis ne passent pas.
- Aucun paiement réel, aucune écriture ou modification Supabase, aucune migration ni publication d'Edge Function ; aucun déploiement Cloudflare et aucune fusion.


## 31 décembre 2026 (soir) — vidéo, menu vendeur, fin du parrainage

- **Vidéo :** `video-experience.js` avait changé (#510) sans changer d'adresse ; des téléphones gardaient l'ancien affichage. Nouvelle version `20261231-reference1`, cache PWA `v125`.
- **Fil vide :** au démarrage, plusieurs rendus appelaient `feed_get`, qui ne sert jamais deux fois une vidéo. Le dernier rendu recevait seulement des articles et affichait « Aucune vidéo ». Une seule demande est partagée et le repli couvre ce cas.
- **VAlex Pro :** le vendeur garde le menu de sa boutique.
- **Supprimé de l'interface :** parrainage, codes partenaires, partenaire vendeur à 5 %, bloc parrainage du QG. Les tables Supabase ne sont pas touchées.
- **Repris de `corrections-audit` (affichage seulement) :** remboursements, publicités de l'équipe, modération, préférences de notifications, fiche produit en triple, gratuité au 31 janvier 2027. Le paiement et la migration SQL n'ont pas été repris.
- **Langue :** tableau de bord vendeur, menu et Compte traduits en kreyòl.

## 31 décembre 2026 (nuit) — boutique officielle VAlex et produits importés (branche, non publiée)

Branche `feat/boutique-officielle-import-20261231`. Rien n'est appliqué à Supabase ni publié.

- **Panne trouvée :** l'écran Livraison propose un tarif pour les autres départements, mais la contrainte `shop_delivery_no_department_grid` refusait l'enregistrement. Elle est remplacée par un contrôle des 10 départements. Le vendeur peut aussi régler un prix pour chacun.
- **Chrono :** il suit le délai annoncé par la boutique (« 1 à 3 semaines » = 21 jours). « Sur rendez-vous » garde la durée générale de 72 h.
- **Connecteur :** nouvelle case « Modifier mes produits » (jamais cochée d'avance), outils pour masquer un produit et garder son lien d'achat en privé.
- **Commande payée :** le propriétaire reçoit la liste exacte à acheter (lien, variante, quantité, coût).
- **Règles changées pour toutes les boutiques (accord de la propriétaire) :** le plafond de 20 % ne s'applique plus quand la boutique a réglé ses prix par département ; un produit peut baisser de prix plusieurs fois, mais une promotion s'affiche seulement si l'ancien prix a duré 7 jours.
- **Ordre de mise en ligne :** migration `20261231235000`, fonction `valex-product-api`, puis le site.
- **Essais :** `scripts/official-shop-imports-fixture.sql`, la migration, puis `scripts/official-shop-imports-smoke.sql` dans une base PostgreSQL vide.

## Frais par produit et visibilité (31 décembre 2026, soir)

- **Plafond de 20 % supprimé** pour toutes les boutiques (décision de la propriétaire). Le vendeur règle la livraison de chaque produit ; les paramètres de la boutique servent quand le produit n'a pas de frais. Maximum technique : 50 000 gourdes par produit. Migration `20270101060000`.
- **Visibilité :** avant sa première publication, le vendeur accepte ou refuse que VAlex montre ses produits sur les réseaux sociaux. Le choix se change dans « Ma boutique ». Sans choix, c'est non. Chaque choix est gardé dans `shop_visibility_choices`. Toute publication sociale doit lire le dernier choix juste avant de publier.
- **Connecteur 2.4.0 :** frais par produit (`ship_fee_cents`) et photo par lien. Un produit importé refuse la photo tant que le droit de l'utiliser n'est pas noté (`photo_rights`).

## Désabonnement des emails d'information (1er janvier 2027)

- **Page :** `/desabonnement?t=…`, en kreyòl et en français. Le lien est personnel et marche sans connexion. Ouvrir le lien ne désabonne pas : il faut appuyer sur le bouton.
- **Choix :** gardé dans `notification_preferences` (type `marketing`, canal email). Les emails de commande, d'argent et de sécurité ne changent pas.
- **Avant chaque envoi d'information :** prendre les destinataires uniquement dans `marketing_email_audience()`. Mettre `page_url` en bas de l'email, et les en-têtes `List-Unsubscribe: <one_click_url>` et `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
- **Réponses STOP :** les voeux du 1er janvier 2027 demandaient de répondre STOP. Ces personnes sont à désabonner à la main.

## Contrôle « verify » (1er janvier 2027)

- **Panne :** l'audit npm refusait `ws` 8.23.1, apporté par `wrangler` (outil de publication, absent du site). Les contrôles suivants ne tournaient donc plus.
- **Correction :** `overrides` impose `ws` 8.23.4 dans `package.json`. À retirer quand `wrangler` apportera lui-même une version corrigée.

## Administration et QG — travaux du 31 décembre 2026 et du 1er janvier 2027

Plan en 12 lots. Le lot 1 est fini, les lots 2 et 3 sont en cours. Le détail interne du plan n'est pas recopié ici : ce dépôt est public.

### Lot 1 — urgences (fini, PR #511)
- Publicités examinées automatiquement, trois publicités remboursées une seule fois, fausse alerte sur VX-1066 corrigée.
- Historique des tâches automatiques : 7 jours gardés.

### Lot 2 — argent et journal (en cours, PR #513 à #516)
- **Codes de secours du QG** : ils ne marchaient pas (le tiret était compté à l'enregistrement, pas à la vérification). Corrigé.
- **Preuve avant toute sortie d'argent** : mot de passe ou code du portefeuille, puis visage ou empreinte (`valex-passkey`). Le déclencheur `require_wallet_proof` refuse tout retrait ou transfert sans preuve. Personne ne peut retirer d'argent depuis l'administration.
- **Vérifié en réel** : le 1er janvier 2027, un retrait de 200 HTG vers NatCash confirmé par le prestataire en 8 secondes.
- **Code de réception** : les essais ratés sont vraiment comptés (le compteur était annulé avec l'erreur).
- **Journal unique** : `private.journal`, non modifiable, lu dans le QG avec double vérification.
- **Reste** : appareils enregistrés et leur retrait, bouton « Ce n'est pas moi », plafond de retraits par heure pour tout le site, attente de 24 h après un changement de mot de passe ou de numéro, gel du site, refus des mots de passe déjà connus, limite d'essais du code en point relais.

### Lot 3 — visiteurs (en cours, PR #517 à #519 et suivante)
- **Deux pannes de mesure** : `/api/t` lisait le message après la réponse (Cloudflare l'avait déjà fermé), et la clé `TRACK_SECRET` avait disparu. Aucune visite humaine n'était donc détaillée avant le 1er janvier 2027.
- **Cause des clés perdues** : le 30 décembre à 21:04 UTC, une version « preflight » envoyée par l'API Cloudflare sans les liaisons existantes a effacé toutes les clés du Worker. **Règle : ne jamais envoyer une version du Worker par l'API sans reprendre toutes ses liaisons (`inherit`), même sans la déployer.**
- **Essais automatiques** : les tests GitHub comptaient comme des clients (35 visites le 31 décembre). `private.is_automated_request()` les refuse ; l'historique est classé `visit_test`.
- **Commande et paiement** : `firebase-analytics.js` rangeait `#/commander`, `#/paiement` et `#/merci` dans « other ». Les chiffres « 0 commande ouverte » d'avant le 1er janvier 2027 ne prouvent rien.
- **QG** : adresse IP, opérateur, temps moyen, pages lentes ou blanches, onglet Semaine et résumé du lundi.
- **Alertes** : mesure muette (`visit_measure_silent`) et même panne chez 3 personnes en une heure (`site_failure_shared`).
- **IP** : effacée après 30 jours, 90 jours pour une visite suspecte ou un robot inconnu.
- **Reste** : abandon de l'inscription, question courte aux visiteurs, carte des clics, robot de contrôle, blocage d'une IA depuis le QG.

### Vitesse (1er janvier 2027)
- **Constat réel** : 4 à 44 secondes avant l'affichage chez des visiteurs en 3G en Haïti.
- **Page gardée par le téléphone** : `/` et les scripts servis par le Worker ont une étiquette (`etag`) et répondent 304 si rien n'a changé. Une réponse 304 ne renvoie jamais de CSP, pour garder le nonce de la page gardée.
- **`modules-tardifs.js`** : les modules de compte, de vente et d'administration se chargent après la page publique, ou tout de suite si l'adresse en a besoin. Ajouter un nouveau module de ce genre dans cette liste, pas dans `index.html`.
- **Cache PWA `v130`** : vérifie les fichiers sans les retélécharger, trois à la fois.
- **Chargeur Sentry retiré** : la CSP bloquait son programme, il ne remontait rien. Les pannes arrivent par `trace.js`.
- **Mesure sur 3G simulée** : page visible en 9,1 s au lieu de 10,2 s à la première visite, et en 2,4 s au lieu de 7,5 s ensuite. Une nouvelle visite télécharge 0 à 6 Ko au lieu de 250 Ko.
- **Reste** : `index.html` pèse 937 Ko (250 Ko compressés) ; c'est le premier frein de la première visite.
- **Statistiques Google (Firebase)** : arrêtées depuis la perte de la clé `FIREBASE_WEB_API_KEY`. Notre mesure les remplace. Sans clé, `/api/firebase-config` répond 204 au lieu d'une erreur 503. Les remettre est une décision de la propriétaire : environ 50 Ko de plus par visiteur d'accord.
- **Autres clés perdues le 30 décembre** : `Cantrust_api_key`, `Groq_api_key`, `Tokenroute_api_key`. Le code actuel du Worker ne les lit pas.
- **Étiquette retirée par Cloudflare** : vérifié en ligne, l'`etag` de `/` n'arrive pas au téléphone (Cloudflare complète la page). Une date `last-modified` tirée du contenu le remplace.

### Connecteur VAlex sans limite de durée (1er janvier 2027)
- **Décision de la propriétaire** : une personne utilise le connecteur sans limite de durée. Le menu « 90 jours, 30 jours, 180 jours, 1 an » est retiré ; toute nouvelle clé créée sur le site reste valable jusqu'à sa révocation.
- **Connexion par compte (OAuth)** : elle n'avait déjà aucune date de fin. Le jeton technique se renouvelle tout seul.
- **Gardé** : bouton « Révoquer » et 60 demandes par minute par connexion, pour protéger le site.
- **Cache PWA `v131`**.
- **Rappel d'accès inutilisé** : une clé ou une connexion sans utilisation depuis 90 jours déclenche une notification et un email (`security_connector_unused`, tâche `valex-connector-unused-reminder`, chaque jour). Un seul rappel par période. Le lien ouvre « IA & API », où la personne choisit « Garder » (`valex_connector_key_keep`, rappel repoussé de 90 jours) ou « Révoquer ». Rien n'est coupé automatiquement.
- **Cache PWA `v132`**.

### Boutique officielle : délai 3 à 15 jours et lots clairs (1er janvier 2027)
- **Décision de la propriétaire** : le délai annoncé passe de « 1 à 3 semaines » à « 3 à 15 jours ». Le chrono le compte comme 15 jours (360 h). Migration `20270101100000`. Sans elle, le chrono retombait sur 72 h.
- **Vente par lot** : le choix « Par lot » est ajouté. La fiche affiche le nombre d'articles dans le lot et le prix de chacun (`sell_unit = lot`, `units_per_pack`).
- **Descriptions** : le délai de livraison n'y est plus écrit, la fiche le montre déjà.
- **Page boutique** : la présentation est maintenant juste sous le nom. La fiche confiance s'affichait deux ou trois fois quand la page se dessinait plusieurs fois ; elle est unique.
- **Fiche produit** : « Une seule pièce : Lo 60… » est remplacé par « 1 lot = 60 pièces » pour les ventes par lot.

### Vidéos par le connecteur VAlex (1er janvier 2027)
- **Outils** : `valex_video_post` (tout genre, ou liée à un produit), `valex_video_list` (statut, raison, vues, lien), `valex_video_retry` (après une panne technique). Autorisation séparée `videos:publish`.
- **Fichier** : lien public direct en https, MP4, WebM ou MOV, 30 Mo maximum.
- **Mêmes règles que le site** : quota `video-post` (2 par minute, 8 par heure, 20 par jour), droits sur la boutique, contrôle automatique et refus des filigranes d'autres plateformes avant toute publication.
- **Ticket** : chaque vidéo a un secret de 20 minutes, gardé haché dans `private.connector_videos`, qui n'ouvre que son propre fichier. La clé de service ne sort pas de Supabase.
- **Déploiement des fonctions** : `valex-product-api`, `valex-auto-moderate` et `valex-connector-video` sont déployées par un petit fichier qui importe le code de ce dépôt à un commit précis. Pour connaître le code en ligne, lire ce commit. Pour mettre à jour, redéployer avec le nouveau commit.
- **Lien d'envoi depuis le téléphone** : `valex_video_upload_link` donne une adresse privée `/envoi-video#…`. La personne y choisit sa vidéo, sans se connecter. Un lien = une vidéo, 30 minutes, cinq liens ouverts au maximum par accès. Le secret est après le `#` (absent des journaux) et gardé haché dans `private.connector_video_links`. Même quota et même contrôle que les autres vidéos. Une fiche vide laissée par un envoi abandonné est retirée à la création du lien suivant.

### Prix par 3 et par 12 par le connecteur (1er janvier 2027)
- **Cause** : `valex_product_api_variant_update` exigeait un produit avec tailles ou couleurs, alors que le site et le panier acceptent les lots sur tous les produits.
- **Maintenant** : accepté sur la variante unique d'un produit simple. Le prix envoyé est le total du lot, et doit être plus avantageux que les pièces séparées.
- **Baisse du prix à l'unité** : un lot devenu plus cher que les pièces séparées est retiré tout seul.

### Nouveau bandeau publicitaire de l'accueil (1er janvier 2027)
- **Décision de la propriétaire** : les quatre anciens cadres SVG sont retirés et remplacés par ses quatre images.
- **Liens** : Bonne année → `#/boutiques` ; boutique disponible → `#/boutique/valex` ; visibilité (« J'accepte ») → `#/visibilite` ; 25 000 GDS → `#/defis-influenceur`.
- **Page `#/visibilite`** : nouvelle. Elle enregistre ou retire l'accord avec `shop_visibility_set`, comme la case de « Ma boutique ».
- **Bonne année** : se retire seule le 1er février 2027 (`until` dans `ads-core.mjs`).
- **Réseau lent** : deux tailles par image (800 et 1440). Chaque image est demandée juste avant son passage, jamais préchargée par la PWA.
- **Image retouchée** : le bas du mot « confiance » était effacé sur « boutique disponible ».
- **À surveiller** : aucune campagne d'influenceur n'existe encore ; le montant de 25 000 GDS n'est donc couvert par aucune récompense réservée. Seul TikTok est accepté aujourd'hui dans les défis.
- **Cache PWA `v134`**.

### Bandeau invisible pour les comptes connectés (1er janvier 2027)
- **Cause** : `ad_home` reçoit 429. Les fonctions de droits appelées pour chaque produit ajoutent chacune une demande au budget du compte (120 par minute).
- **Réparé sur le site** : les images VAlex s'affichent tout de suite ; les publicités payées s'ajoutent ensuite. Une erreur du serveur ne cache plus le bandeau.
- **Reste en base** : rendre `ad_home` en lecture seule (migration de la PR 533), sinon les publicités payées des boutiques peuvent encore manquer.
- **Cache PWA `v135`**.

### Quota de photos de la boutique officielle (2 janvier 2027)
- **Décision de la propriétaire** : la boutique officielle VAlex fait exception au quota de photos. 300 par jour au lieu de 20 (15 passages x 5 produits x 4 photos). Les autres boutiques restent à 20.
- **Réglage** : table `private.storage_quota_exceptions`. Remise à zéro à minuit UTC, soit 19 h en Haïti l'hiver.
- **À surveiller** : le volume total des fichiers (1 Go par boutique).

## 2 janvier 2027 — photos des produits servies depuis Cloudflare R2

- **Décision de la propriétaire** : ranger les photos des produits sur Cloudflare R2.
- Le site demande les photos à `/media/public/product-images/…`. Le Worker lit R2 (`photos/product-images/…`), sinon Supabase, puis copie la photo dans R2.
- L'original Supabase reste la référence. Au plus une fois par heure, le Worker vérifie qu'il existe : une photo retirée par le vendeur ou la modération disparaît aussi de R2. En panne de Supabase, la photo R2 reste visible.
- L'envoi, le contrôle automatique, les quotas et `storage_path` ne changent pas. Aucun original n'est supprimé.
- Effet : la bande passante Supabase baisse. L'espace de 1 Go n'est **pas** libéré tant que les originaux y restent ; les supprimer demande une autre vérification que celle décrite ci-dessus et l'accord de la propriétaire.
- À surveiller : chaque photo non gardée par le téléphone compte comme une requête du Worker (limite quotidienne de la formule gratuite).
- L'en-tête `x-valex-photo` indique la provenance (`r2` ou `supabase`).

### Défis payés au clic, pour toutes les boutiques (2 janvier 2027)
- **Décision de la propriétaire** : on ne paie plus à la vue. Chaque participant reçoit un lien unique `valexboutique.store/d/CODE`, à mettre sous sa vidéo ou dans sa bio, sur la plateforme de son choix.
- **Règles** : trois paliers choisis par la boutique ; participation illimitée, sans candidature ; le premier arrivé gagne chaque palier ; 5 % pour VAlex ; publication gratuite ; budget réservé d'avance.
- **Un clic compte** une fois par téléphone et par adresse IP, pour chaque lien. La page du lien doit être vue : les aperçus et les robots ne comptent pas.
- **Gagnant** : attribué automatiquement ; l'administration vérifie (pays, modèle de téléphone, clics refusés, lien de la publication), puis paie. Un refus passe le palier à la personne suivante.
- **Défi VAlex** : 120 clics = 5 000 GDS, 350 = 15 000 GDS, 580 = 25 000 GDS, jusqu'au 31 mars 2027. « Ouvre bientôt » tant que 47 250 GDS (45 000 + 5 %) ne sont pas réservés.
- **Limite connue** : plusieurs clients d'un opérateur mobile peuvent partager la même adresse IP. Le compteur peut donc compter moins que la réalité, jamais plus.
- **Bandeau** : `ad_home` est en lecture seule ; les comptes connectés ne reçoivent plus d'erreur 429.
- Remplace la PR 533. **Cache PWA `v137`**.

### Défi VAlex ouvert sans budget réservé (2 janvier 2027)
- **Exception décidée par la propriétaire** : pour les défis de VAlex seulement (`pay_on_win`), rien n'est bloqué à l'ouverture. Elle recharge plus tard ; le paiement d'un gagnant est refusé tant que le solde est insuffisant.
- Les autres boutiques réservent toujours leur budget avant l'ouverture.
