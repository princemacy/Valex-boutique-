# VAlex — console QG privée

Dernière mise à jour : 27 décembre 2026.

Le QG privé reste un Worker Cloudflare distinct du site public : `valex-qg`, servi sur `https://qg.valexboutique.store/` et protégé par Cloudflare Access. Supabase Auth vérifie l’identité, le rôle administrateur et le niveau AAL2. Le code du Worker est versionné dans le dépôt privé `princemacy/Valex-boutique`, sous `qg/worker.js`.

## Modules synchronisés

Le tableau de bord garde les modules existants (comptes, boutiques, catalogue, commandes, finances, portefeuilles, retraits, litiges, service client, modération, publicités, VAlex Pro, influenceurs, ambassadeurs, partenaires, IA, sécurité et services) et ajoute :

- Paiements & notifications : intentions, webhooks, remboursements, file d’envoi et livraisons.
- Campagnes & flux : sponsorisation, audit des clics, boosts et étapes de distribution.
- Communauté & vidéos : signalements de messagerie et modération vidéo.
- API & intégrations : métadonnées des clés de publication, journal d’usage et découverte d’images.
- Médias & validation IA : état des fichiers, quarantaine et tâches de validation de boutiques.
- Livraison & relais : tarifs inter-départements et points relais.

La rubrique Partenaires intègre aussi les demandes, contre-propositions, renouvellements, suspensions et évènements de négociation. La rubrique Sécurité ajoute la liste des membres d’équipe et leur état MFA.

## Sécurité et limites

- Les nouvelles données administratives transitent par `admin_qg_extended_ops`, contrôlée côté SQL par `is_admin()` (rôle admin/owner, AAL2 et session non révoquée).
- Les clés API sont limitées à leurs métadonnées : préfixe, libellé, scopes, état et dernière utilisation. Les hashes et secrets ne sont jamais renvoyés.
- Les payloads bruts des webhooks ne sont pas affichés.
- Les décisions de signalement et de vidéo utilisent des RPC dédiées, limitées aux états autorisés et inscrites dans `admin_logs`. Le QG peut placer une vidéo en revue technique privée ou la refuser ; il ne peut pas la passer directement à `published`. La publication reste réservée au pipeline R2/IA qui prépare effectivement l’objet public.
- L’annulation d’un clic sponsorisé peut affecter le ledger ; elle nécessite une raison et une confirmation dans le QG.
- Les inventaires média ne publient ni ne suppriment de fichiers. Les aperçus privés vidéo passent par `valex-qg-video-preview` : JWT Supabase vérifié, `is_admin()`/AAL2, contrôle du propriétaire R2, états vidéo autorisés, limite 30 Mo et retour des octets en `private, no-store`. Aucun lien signé n’est exposé.
- Les réglages de sponsorisation, du flux, des routes et des relais sont en lecture seule dans cette première synchronisation.

## Déploiement et vérifications

Le Worker privé est mis à jour par upload de module Cloudflare ; le déploiement du 27 décembre 2026 est confirmé à 100 % sur le domaine personnalisé. La fonction Edge `valex-qg-video-preview` est active avec `verify_jwt=true` et son propre contrôle `is_admin()`. Les migrations Supabase sont versionnées avec leurs identifiants distants. Le workflow privé `QG Worker checks` vérifie la syntaxe du module, du JavaScript HTML embarqué et la présence des routes/RPC attendues.

Une recette visuelle dans le navigateur administrateur reste nécessaire pour confirmer les parcours interactifs sur un compte réel avec Cloudflare Access et MFA.


## Évaluations de réception des commandes

La section Commandes affiche aussi les évaluations de réception enregistrées après la livraison confirmée. La RPC dédiée retourne la note, le commentaire, la référence de commande, la boutique et l'auteur, après contrôle administrateur AAL2. La table privée n'est jamais interrogée directement depuis le navigateur.


## Visiteurs, trafic et provenance

La rubrique « Visiteurs & trafic » combine Cloudflare Analytics et les événements first-party VAlex. Cloudflare fournit les requêtes entrantes, les visites estimées, le volume transféré, les pays, catégories d'appareils, navigateurs, systèmes et pages HTTP. `requestSource=eyeball` ne signifie pas « humains uniquement » : certains robots et crawlers peuvent être inclus. Les visites Cloudflare ne sont pas des personnes uniques.

Les sources, domaines référents et campagnes/canaux UTM VAlex proviennent d'une collecte facultative, activée uniquement après acceptation du consentement analytics. L'identifiant de session est temporaire (`sessionStorage`) et effacé lors de la révocation. Aucun IP, user-agent ou URL complète n'est persisté dans les événements d'attribution. Les anciens événements ne peuvent pas être enrichis rétroactivement avec des référents ou des UTM manquants.

La fonction `admin_qg_activity_traffic` agrège les données côté SQL sous contrôle AAL2 ; elle ne retourne pas les lignes brutes au navigateur.

## Fournisseurs IA et quotas

La fonction Edge `valex-qg-observability` fournit les vues de trafic et de santé IA. Elle vérifie l'origine QG, le JWT, le rôle administrateur et AAL2 ; les secrets sont lus côté serveur depuis Vault et ne sont jamais transmis au navigateur.

Le tableau IA distingue les familles et les catégories de services, les clés actives/auxiliaires, les fournisseurs réellement testés, les modèles visibles, l'utilisation consignées dans `ai_log`, les échecs, la dernière utilisation et les quotas. L'absence de journal d'utilisation est signalée comme « non journalisé » ; un quota externe non disponible par API est « non exposé », jamais inventé.

Les limites internes mesurées par VAlex sont : Gemini Vision 40/minute, Pixabay 80/minute, Serper/Google Images 30/minute, découverte d'images 12/utilisateur/jour, et compteur quotidien partagé Bria/FLUX avec des plafonds d'action distincts. Les quotas internes ne sont pas des crédits des fournisseurs.

Pour OpenRouter, le QG sépare le plafond de dépense de la clé, le budget effectif et le quota des modèles gratuits. `GET /api/v1/key` retourne l'usage et les plafonds de la clé, pas le solde total du compte ; le solde global exige une clé de gestion et `GET /api/v1/credits`. Voir la documentation officielle [OpenRouter — limites et crédits](https://openrouter.ai/docs/api_reference/limits).


## Visiteurs, trafic et provenance

La rubrique « Visiteurs & trafic » combine Cloudflare Analytics et les événements first-party VAlex. Cloudflare fournit les requêtes entrantes, les visites estimées, le volume transféré, les pays, catégories d'appareils, navigateurs, systèmes et pages HTTP. `requestSource=eyeball` ne signifie pas « humains uniquement » : certains robots et crawlers peuvent être inclus. Ces visites ne sont pas des personnes uniques.

Les sources, domaines référents et campagnes/canaux UTM VAlex proviennent d'une collecte facultative, activée après acceptation du consentement analytics. L'identifiant de session est temporaire (`sessionStorage`) et est effacé lors de la révocation. Les URL complètes, IP et user-agents ne sont pas stockés dans les événements. Les anciennes visites ne peuvent pas être enrichies rétroactivement avec des référents ou des UTM qui n'avaient pas été collectés.

La RPC `admin_qg_activity_traffic` agrège les données côté SQL sous contrôle AAL2 et ne retourne pas de lignes brutes au navigateur. Le rate limit utilise le header IP de confiance Cloudflare pour calculer une clé hachée de limitation ; l'IP brute n'est pas enregistrée dans `activity_log`.

## Fournisseurs IA et quotas

La fonction Edge `valex-qg-observability` fournit les vues de trafic et de santé IA. Elle vérifie l'origine QG, le JWT, le rôle administrateur et MFA AAL2 ; les secrets sont lus côté serveur depuis Vault et ne sont jamais renvoyés au navigateur.

Le tableau IA distingue les familles de services, clés actives/auxiliaires, fournisseurs testés, modèles visibles, usage consigné dans `ai_log`, échecs, dernière utilisation et quotas. Un usage non présent dans `ai_log` s'affiche comme « non journalisé » ; un quota que l'API du fournisseur ne publie pas s'affiche comme « non exposé ».

Limites internes suivies : Gemini Vision 40/minute, Pixabay 80/minute, Serper/Google Images 30/minute, découverte d'images 12/utilisateur/jour, et compteur journalier partagé Bria/FLUX avec plafonds d'action distincts. Ces limites internes ne sont pas les crédits des fournisseurs.

Pour OpenRouter, le QG sépare le plafond de dépense de la clé, le budget effectif et le quota gratuit journalier. L'épuisement du quota des modèles gratuits ne signifie pas que les appels payants sont tous bloqués. `GET /api/v1/key` retourne l'usage et les plafonds de la clé, pas le solde total du compte ; ce dernier exige une clé de gestion et `GET /api/v1/credits`. Référence : [OpenRouter — limites et crédits](https://openrouter.ai/docs/api_reference/limits).


## Autorisations Analytics et solde global OpenRouter

Les jetons Cloudflare actuellement présents dans Vault ne possèdent pas le droit `com.cloudflare.api.account.zone.analytics.read` sur la zone de VAlex. La fonction Edge renvoie donc le suivi first-party normalement et marque les métriques Cloudflare comme indisponibles (au lieu de retourner de faux zéros). Pour réactiver les statistiques Cloudflare, ajouter un jeton dédié limité à la zone `valexboutique.store`, permission `Zone Analytics:Read`, dans Vault sous `cloudflare_analytics_read_token`. Ne pas réutiliser automatiquement un jeton Workers AI ni élargir ses permissions.

Le solde global OpenRouter est facultatif et distinct du plafond par clé. `GET /api/v1/key` fonctionne avec la clé d'inférence et affiche le plafond/usage de cette clé ; pour le crédit global, une clé de gestion séparée doit être stockée dans Vault sous `openrouter_credits_management_key`. Sans cette clé, le QG affiche explicitement « clé de gestion non configurée » et continue d'afficher les autres quotas vérifiables.

L'inventaire des intégrations spécialisées comprend également OCR.Space (OCR / extraction de texte) et Geoapify (géocodage / cartographie), séparés des familles LLM.
