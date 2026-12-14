# Mesure des visites et détection des agents IA — VAlex

**Version :** 1.0  
**Date :** 14 décembre 2026  
**Branche de travail :** `feat/consented-visitor-analytics`

## Objectif

Distinguer deux flux qui n'ont ni le même fonctionnement ni les mêmes limites :

1. **Navigation humaine dans le navigateur**, mesurée par Firebase Analytics uniquement après un consentement explicite.
2. **Requêtes d'agents et de robots IA**, observées côté Cloudflare à partir d'un signal vérifié par Cloudflare ou d'un User-Agent revendiqué.

Cette architecture mesure l'utilisation et les accès automatisés. Elle ne cherche pas à identifier une personne réelle, à reconstituer ses conversations ou à découvrir le modèle interne exact qui a produit une requête.

## Flux A — navigation humaine consentie

Le module `site/firebase-analytics.js` ne charge les SDK Firebase qu'après que le visiteur a choisi « Autoriser la mesure ». Le choix est enregistré dans le navigateur sous `valex.analytics.consent.v1`. Le refus maintient la collecte facultative désactivée. Un visiteur peut rouvrir les préférences depuis la page de confidentialité ; le retrait du consentement arrête les écouteurs de navigation et désactive la collecte Analytics.

### Événements enregistrés

| Événement | Champs envoyés | Ce que cela permet de mesurer |
|---|---|---|
| `screen_view` | catégorie d'écran, titre fixe « VAlex Boutique », catégorie appareil, famille système, famille navigateur, classe de largeur, langue, domaine référent sans sous-domaine | pages/catégories consultées, appareil au niveau grossier, provenance par domaine |
| `page_engagement` | catégorie d'écran, temps visible en millisecondes, motif de sortie | temps passé sur un écran lorsque l'onglet est visible |
| `navigation_select` | catégorie d'écran de départ et de destination | navigation interne entre les grandes sections |
| `search` | catégorie d'écran et longueur de la requête (0–100) | fréquence et taille des recherches sans conserver les termes saisis |

Les champs Google Analytics standard `page_location` et `page_referrer` sont également neutralisés : les événements utilisent une URL synthétique `/analytics/<catégorie>` et un référent vide. L'URL réelle du navigateur, ses fragments et ses paramètres ne sont donc pas transmis par ces événements.

Le temps de consultation est cumulé uniquement lorsque le document est visible. Le code ne transmet pas le texte saisi dans la recherche.

### Exclusions côté navigateur

Le module n'envoie pas : adresse IP en tant que paramètre d'événement, GPS, modèle exact du téléphone, User-Agent brut, URL complète ou fragment de route, identifiant de produit/boutique, mots recherchés, texte de formulaire, contenu des messages, adresse e-mail, identifiant de compte, panier, montant de commande ou informations de paiement.

Firebase/Google peut traiter des informations techniques nécessaires à son service, notamment des informations réseau et de l'appareil. Le code VAlex n'ajoute pas d'adresse IP brute aux événements. Les signaux publicitaires et la personnalisation publicitaire restent refusés dans la configuration Firebase.

## Flux B — requêtes d'agents IA au niveau Worker

Le Worker `site/_worker.js` observe uniquement les requêtes `GET` et `HEAD` reconnues comme des documents publics. Deux signaux sont utilisés :

- catégorie d'agent IA déclarée comme vérifiée par Cloudflare (`AI Assistant`, `AI Crawler` ou `AI Search`), lorsque la métadonnée est fournie ;
- User-Agent correspondant à un agent connu. Dans ce cas, l'étiquette est marquée `user_agent_claim` et n'est **pas** considérée comme une authentification de l'émetteur.

Les étiquettes incluses dans cette version sont `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot` et `Perplexity-User`. Leur usage est séparé : par exemple, OpenAI distingue son robot d'exploration GPTBot, son robot de recherche OAI-SearchBot et l'agent ChatGPT-User déclenché par une action de l'utilisateur ; Perplexity distingue pareillement PerplexityBot et Perplexity-User. Les User-Agents et catégories doivent être réexaminés périodiquement : ils peuvent évoluer et un User-Agent peut être falsifié.

### Champs du journal Cloudflare

Chaque événement structuré `valex_ai_agent_request` contient uniquement :

- nom normalisé de l'agent ou catégorie générique Cloudflare ;
- mode d'accès (exploration, recherche ou récupération déclenchée par un utilisateur) ;
- preuve (`cloudflare_verified` ou `user_agent_claim`) ;
- catégorie Cloudflare lorsqu'elle existe ;
- code pays Cloudflare lorsqu'il existe ;
- catégorie de page publique (accueil, produit, boutique, juridique, FAQ, robots.txt, llms.txt ou sitemap) ;
- méthode HTTP et horodatage.

Le journal n'inclut ni IP, ni User-Agent complet, ni URL complète, ni chemin/identifiant de produit, ni paramètre de requête, ni contenu de page. Les événements ne sont émis que pour des routes publiques reconnues ; les API et contenus privés sont exclus.

### Limites de détection

- Un User-Agent est une déclaration technique : il peut être falsifié. Le code l'indique explicitement.
- Un agent qui utilise un navigateur ordinaire et un User-Agent de navigateur peut ne pas être distingué d'un visiteur humain.
- Le nom d'un robot ou d'un agent ne révèle pas le modèle LLM réellement utilisé par le service. VAlex ne doit pas afficher une valeur de modèle supposée.
- Les robots sans JavaScript sont visibles uniquement dans la couche serveur, pas dans Firebase Analytics.
- Les catégories Cloudflare vérifiées dépendent des signaux réellement fournis au Worker et du produit Cloudflare disponible pour le compte.

## Stockage, accès et conservation

- **Firebase Analytics :** les événements sont consultables dans la propriété Firebase/Google Analytics liée au projet. La durée Analytics configurée dans la console Google doit être vérifiée par l'administrateur ; le code source ne peut pas confirmer ni modifier ce paramètre de compte.
- **Cloudflare Workers Logs :** le Worker est configuré pour conserver les événements personnalisés sans journalisation automatique de chaque invocation. La rétention historique affichée par Cloudflare Workers Logs est limitée à 7 jours. Le dépassement des volumes inclus peut entraîner une facturation Cloudflare ; le volume doit être surveillé.
- **Supabase `activity_log` :** reste séparé. Il contient les traces opérationnelles du produit et ses événements autorisés ; ce changement n'y ajoute pas de journal de navigation détaillé et ne réactive pas l'ancien identifiant visiteur persistant.

L'accès aux journaux Cloudflare doit être réservé aux administrateurs VAlex qui en ont besoin. Une exportation de longue durée vers R2/Logpush n'est pas activée par cette modification : elle doit faire l'objet d'un choix distinct sur la rétention, le contrôle d'accès et les coûts.

## Contrôles et critères d'acceptation

1. Aucun SDK Firebase Analytics n'est initialisé avant le consentement.
2. Après consentement, les vues, durées visibles, clics de navigation interne et recherches (longueur seulement) sont enregistrés.
3. Après retrait du consentement, aucun nouvel écouteur d'événement de navigation ne reste actif.
4. Les événements serveur ne contiennent ni adresse IP ni User-Agent complet.
5. Un User-Agent connu est marqué comme déclaration, sauf si Cloudflare fournit une preuve de vérification.
6. Les routes API et privées ne sont jamais journalisées par le classificateur.
7. Les tests unitaires couvrent les catégories de routes, les étiquettes d'agents, les niveaux de confiance et la minimisation des données.

## Références techniques

- [OpenAI — Overview of OpenAI Crawlers](https://developers.openai.com/api/docs/bots)
- [Perplexity — Perplexity Crawlers](https://docs.perplexity.ai/docs/resources/perplexity-crawlers)
- [Cloudflare — Verified bots](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/)
- [Cloudflare — Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- [Cloudflare — Wrangler observability configuration](https://developers.cloudflare.com/workers/wrangler/configuration/#observability)
