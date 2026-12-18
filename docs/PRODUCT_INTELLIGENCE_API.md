# VAlex Product Intelligence API — lecture publique uniquement

**Statut :** API de consultation de produits publics.
**Devise :** GDS.
**Principe de sécurité :** une intégration d’IA ne reçoit que les données qu’un visiteur anonyme peut déjà consulter sur VAlex.

## 1. Périmètre de lecture

L’API peut retourner uniquement un produit qui remplit simultanément les conditions suivantes :

- le produit est publié (status = published) et n’est pas une donnée de démonstration ;
- la boutique correspondante est approuvée et active ;
- les images retournées sont approuvées, publiques et non supprimées ;
- les champs retournés correspondent à la fiche publique : titre, description, catégorie, caractéristiques destinées au public, prix en GDS, variantes visibles, images approuvées, informations publiques de la boutique et lien public.

L’API ne retourne jamais les brouillons, les produits en attente, les images de modération, les URL signées privées, les identifiants de connexion, les données personnelles non publiques, les commandes, les messages, les portefeuilles, les paiements, les retraits, les notes internes ni les outils d’administration.

**Il n’existe pas de permission API pour lire les produits privés ou les brouillons d’un vendeur.** L’ancienne permission products:read:owned est retirée. Les clés historiques portant uniquement cette permission ne peuvent plus consulter de produit ; le propriétaire doit les révoquer et créer une nouvelle clé de lecture publique.

## 2. Adresse de l’API

Base URL :

https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api

### REST — lecture d’un produit

GET /v1/products/{code-produit-à-10-chiffres}

Autorisation nécessaire : clé avec le scope products:read:public, envoyée dans l’en-tête x-valex-api-key ou comme Bearer token.

Exemple :

    curl -H "x-valex-api-key: vax_live_VOTRE_CLE" \
      "https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/v1/products/1234567890"

Le code produit est un identifiant public stable, pas un mot de passe. Une clé API ne doit jamais être publiée dans un dépôt, une page Web publique, une application mobile distribuée, une capture d’écran ou un prompt partagé.

### MCP — outil de consultation

Endpoint distant : POST /mcp

Outil disponible : valex_product_lookup

Argument obligatoire : product_code, exactement dix chiffres.

Scopes nécessaires : mcp:products:read et products:read:public.

URL :

https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/mcp

L’utilisation de POST est uniquement le transport du protocole MCP. L’outil disponible effectue une consultation et ne modifie aucune donnée VAlex. Aucun outil MCP de création, modification, publication, suppression, achat, paiement ou administration n’est exposé par ce service.

## 3. Autorisations disponibles

| Scope | Autorisation |
|---|---|
| products:read:public | Lire uniquement les fiches produits publiées et visibles publiquement. |
| mcp:products:read | Appeler l’outil MCP de recherche d’un produit public. |

Toutes les clés doivent conserver le scope products:read:public. Aucun scope d’accès aux brouillons, aux médias en attente ou aux données privées n’est accepté.

## 4. Gestion des clés par le titulaire du compte

La création et la révocation d’une clé sont des actions du titulaire connecté, pas des permissions données à l’IA qui utilise la clé de lecture.

Les routes de gestion exigent un jeton de session VAlex valide :

- GET /v1/keys : consulter les métadonnées des clés du compte ;
- POST /v1/keys : créer une clé, avec un libellé et les scopes de lecture publique ;
- DELETE /v1/keys/{key-id} : révoquer une clé appartenant au compte.

Règles de gestion :

- maximum de cinq clés actives par propriétaire ;
- la clé complète est affichée une seule fois lors de sa création ;
- le serveur stocke une empreinte SHA-256, pas la clé en clair ;
- expiration facultative entre 1 et 365 jours ;
- chaque intégration doit utiliser sa propre clé ;
- une clé compromise doit être révoquée immédiatement.

Un appel à la route de gestion avec une simple clé d’intégration est refusé : ces routes ne sont pas un moyen pour l’IA de modifier le catalogue.

## 5. Limites et protection des ressources

La limite configurée est de 60 requêtes par minute et par clé. Une réponse 429 rate_limit_exceeded signifie que l’intégration doit ralentir ses appels et réessayer plus tard.

Les clients doivent mettre en cache les fiches publiques lorsque c’est approprié, éviter les boucles de requêtes, respecter les codes HTTP, ne jamais tenter de découvrir des identifiants privés par énumération et ne pas contourner les limites ou les refus.

## 6. Politique pour les IA et agents externes

Une IA externe peut consulter les pages publiques, le sitemap public et les fiches produit publiées. Avec une clé API, elle peut utiliser uniquement les scopes de lecture publique décrits ci-dessus.

Elle ne doit pas tenter d’accéder aux espaces privés, aux données d’un compte connecté, aux brouillons d’un vendeur, aux images en attente, aux commandes, aux messages, aux portefeuilles ou aux fonctions d’administration. Elle ne doit pas appeler une API d’écriture ni demander à VAlex d’exécuter une action pour le compte d’un utilisateur.

Les fichiers robots.txt et llms.txt décrivent les contenus destinés aux robots ; ils ne remplacent jamais les contrôles d’accès du serveur. La confidentialité est appliquée par les vérifications côté serveur et les données effectivement retournées.

## 7. Erreurs

| Code | Signification |
|---|---|
| invalid_api_key | Clé absente, invalide, révoquée ou expirée. |
| insufficient_scope | La clé n’a pas l’autorisation de lecture publique requise. |
| rate_limit_exceeded | Limite d’appels atteinte. |
| invalid_product_code | Le code ne contient pas exactement dix chiffres. |
| product_not_found | Le produit n’est pas publiquement accessible ou n’existe pas. |
| catalog_unavailable | Le catalogue n’est pas disponible. |
| product_details_unavailable | Les détails publics du produit ne peuvent pas être chargés. |

## 8. Exigences de sécurité

- Les autorisations sont contrôlées côté serveur à chaque requête.
- Le statut du produit et celui de la boutique sont vérifiés avant de renvoyer des données.
- Les images non approuvées ou privées ne sont jamais renvoyées.
- Les clés et secrets ne sont jamais intégrés dans le code public du site.
- Les données retournées sont limitées aux champs publics nécessaires.
- Une modification de cette politique doit être accompagnée de tests, d’un examen de sécurité et d’une mise à jour de cette page.

Cette API est destinée à la consultation d’informations publiques. Elle ne constitue ni un accès au compte d’un vendeur ni une autorisation d’agir sur VAlex.