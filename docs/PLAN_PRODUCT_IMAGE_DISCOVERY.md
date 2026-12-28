# VAlex — Recherche intelligente d’images produits

État au 28 décembre 2026 :
- Déjà en production : reconnaissance d’image dans Luma et Luma Pro, recherche Pixabay en première source, Google Images via Serper en recours, comparaison visuelle, cache, quotas et garde-fous de droits.
- Branche de travail : `feat/product-image-search-new-product-20261228`.
- Extension en cours de validation : recherche par nom / marque / modèle depuis le formulaire « Nouveau produit », ajout d’Openverse comme source de consultation, et composition Pixabay intégrant obligatoirement une photo réelle du vendeur.
- Pas de mise en production de cette extension avant validation CI et revue du diff.
Dépôt source : princemacy/Valex-boutique-.


## 1. Objectif

Quand un vendeur joint une photo à Luma, VAlex doit d’abord identifier le produit et rechercher des images déjà existantes qui correspondent réellement à l’article. La génération d’images ne doit plus être le premier réflexe. Elle reste un outil distinct, réservé aux opérations que la recherche et les retouches déterministes ne peuvent pas accomplir.

La photo originale du vendeur reste intacte. Toute image trouvée constitue une proposition séparée et ne remplace jamais silencieusement l’original.

## 2. Décisions structurantes

1. Reconnaissance avant recherche. Décrire le type d’objet, la marque et le modèle uniquement lorsqu’ils sont lisibles ou suffisamment établis, les caractéristiques visibles et le niveau d’incertitude. Une marque ou un modèle incertain reste inconnu, jamais inventé.
2. Noms haïtiens et variantes. Construire les mots-clés en créole haïtien, français et anglais. Conserver la graphie originale des réponses, leur langue et leurs variantes normalisées. Le moteur ne doit pas traiter des noms proches comme des synonymes sans validation.
3. Pixabay en première source. Utiliser l’API officielle côté serveur. Afficher clairement la source Pixabay. Dans le parcours de publication, une illustration Pixabay n’est pas ajoutée comme photo autonome : VAlex la compose avec une photo réelle du vendeur, un crédit visible et une mention signalant qu’elle peut différer du modèle vendu. La composition passe ensuite par le circuit média normal.
4. Ne pas confondre similarité et identité. Les images Pixabay peuvent montrer des modèles, couleurs ou marques différents. Chaque image est évaluée séparément. Une collection de résultats ne doit jamais être présentée comme les différents angles d’un même SKU sans vérification visuelle et validation du vendeur.
5. Google en deuxième recours, avec garde-fous. Une recherche d’images Google peut découvrir des références, mais un résultat Google Images n’est pas une licence d’utilisation. Aucun téléchargement/import automatique sans droits commerciaux établis. Ne pas bâtir l’intégration sur l’API Custom Search JSON, qui n’accepte plus de nouveaux clients et arrive à échéance pour les clients existants.
6. Openverse comme source complémentaire. Afficher la licence, sa version, l’auteur, la page d’origine et l’attribution comme métadonnées à vérifier sur la source. La recherche filtre les licences annoncées comme compatibles avec un usage commercial et la modification, mais n’autorise pas l’import automatique : les résultats restent des références tant que la licence et les droits de tiers n’ont pas été contrôlés. Ne pas modifier les œuvres ND. Les licences SA exigent de respecter leur partage à l’identique et leur attribution.
7. Validation et apprentissage. Pour un concept encore inconnu, demander une seule fois au vendeur : « Est-ce bien un(e) [nom proposé] ? Quels autres noms utilisez-vous ? ». Enregistrer la réponse et ne pas reposer la question au même compte pour le même concept, sauf si une correction est demandée.
8. Consensus contrôlé. Seuil initial proposé : au moins 5 vendeurs distincts, répartis sur au moins 3 boutiques distinctes, avec au moins 70 % des réponses en faveur du même terme. Un compte ne vote qu’une fois par concept. Avant ce seuil, les alias restent provisoires. Le dictionnaire est versionné et corrigible par l’administration ; un vote majoritaire ne modifie pas silencieusement un terme déjà vérifié.
9. Retouche non générative. Créer une copie avec des opérations déterministes et réversibles : exposition, luminosité, contraste modéré, balance des blancs prudente, netteté légère, rotation et cadrage. Préserver les couleurs, logos, étiquettes, formes, coutures et défauts réels. Toute retouche peut être annulée. La suppression de fond nécessite une segmentation fiable et ne doit pas être présentée comme une simple correction de lumière.
10. Catalogue VAlex avant import. Chercher les produits déjà publiés ou en brouillon à partir du titre, de la marque, du modèle, de la catégorie, du code-barres, des tags et, ultérieurement, d’une empreinte visuelle. Afficher les doublons potentiels ; ne jamais fusionner ni supprimer automatiquement.
11. Réutilisation du circuit média existant. Toute image choisie passe par les mécanismes déjà établis de quotas, media_assets, stockage privé, media-staging, modération et publication. Aucun accès direct au bucket public ni circuit d’upload parallèle.
12. Aucune dépense surprise. Les fournisseurs payants et les API à crédits sont désactivés par défaut. La présence d’une clé dans le coffre ne vaut pas autorisation de dépense. Définir une limite de coût et un quota avant d’activer une source payante.

## 2 bis. Extension du formulaire « Nouveau produit » (validation en cours)

Le formulaire de publication en deux étapes propose une recherche textuelle depuis le nom du produit, avec marque et modèle facultatifs :
1. Pixabay est interrogé en premier.
2. Openverse enrichit la recherche ; sa miniature, sa page source et ses métadonnées de licence sont affichées, mais aucune image Openverse n’est importée automatiquement.
3. Google Images via Serper reste un recours de découverte si les premières sources ne donnent pas assez de résultats. Ses images sont des références uniquement.
4. Seules les propositions Pixabay peuvent être préparées pour ajout, sous forme d’une composition avec une photo réelle du vendeur, un crédit visible et un avertissement explicite. Le vendeur confirme qu’il a vérifié l’absence de logos, marques et personnes identifiables.
5. La composition passe par `ctx.upload("product-images", ...)`, puis le stockage privé, la quarantaine et la modération existants. Elle ne peut jamais remplacer la photo réelle de couverture.

La recherche textuelle réutilise le cache de 24 heures et le quota quotidien existants. Openverse partage le plafond d’appels Pixabay dans le registre actuel des fournisseurs ; aucune nouvelle migration de quota n’est requise pour cette extension.

## 3. Parcours vendeur

### Étape 1 — Photo originale
Le vendeur joint sa photo dans Luma. VAlex explique qu’elle sera analysée et utilisée comme référence de recherche. La photo d’origine n’est ni publiée ni remplacée par cette opération.

### Étape 2 — Identification visuelle
Le moteur retourne des données structurées :
- type de produit ;
- marque et modèle uniquement s’ils sont établis ;
- nom canonique proposé ;
- attributs réellement visibles ;
- termes de recherche en créole, français et anglais ;
- champs incertains et niveau de confiance ;
- empreinte de la photo originale.

### Étape 3 — Validation des noms
VAlex compare la proposition au dictionnaire. Si le concept est nouveau, il demande la confirmation du vendeur et ses autres appellations. Une réponse existante est montrée à nouveau sans nouvelle question. Les termes restent provisoires jusqu’au consensus défini plus haut.

### Étape 4 — Recherche séquentielle
1. Pixabay : marque + modèle exacts, si connus ; sinon nom canonique et meilleurs alias.
2. Deuxième ou troisième requête Pixabay : synonymes ou traductions utiles, seulement si les premiers résultats sont insuffisants.
3. Google Images : uniquement via une intégration compatible, autorisée et dont le coût est maîtrisé ; résultats de découverte, pas preuve de licence.
4. Openverse : source complémentaire avec filtrage et conservation des licences.

Les recherches sont mises en cache au moins 24 heures pour Pixabay. Les requêtes sont dédupliquées et limitées afin d’éviter les appels inutiles.

### Étape 5 — Classement
Le classement combine :
- correspondance exacte de marque et modèle ;
- type de produit ;
- termes canoniques et synonymes confirmés ;
- attributs visuels effectivement observables ;
- qualité, résolution et orientation ;
- proximité avec la photo originale ;
- licence et conditions d’usage.

Afficher trois catégories distinctes :
- Correspondance exacte probable : modèle/référence concordants et forte validation visuelle.
- Produit similaire : même famille mais modèle, couleur ou variante non confirmés.
- Illustration : référence visuelle seulement, pas une preuve du produit vendu.

Un score textuel n’est jamais présenté comme une certitude visuelle.

### Étape 6 — Galerie et décision
Chaque carte montre la source, le créateur, la page d’origine, la licence, l’attribution éventuelle et le niveau de correspondance. Le vendeur peut sélectionner plusieurs images, refuser une correspondance, corriger la couleur/le modèle ou signaler un problème de droits.

### Étape 7 — Optimisation
Les images sélectionnées sont téléchargées côté serveur depuis des domaines autorisés, après contrôle HTTPS, redirections, taille, MIME réel, dimensions et empreinte. Les fichiers dangereux, SVG non nécessaires et formats ambigus sont rejetés. Les retouches déterministes créent une copie et proposent un aperçu avant/après.

### Étape 8 — Contrôle du catalogue et stockage
VAlex affiche les produits déjà présents dans le catalogue qui pourraient correspondre. Le vendeur peut ouvrir une fiche existante au lieu d’en créer une nouvelle. Toute nouvelle photo est ensuite claimée, déposée dans media-staging, modérée et publiée seulement par les mécanismes actuels de VAlex.

## 4. Architecture technique cible

- Frontend : atelier Luma, écran d’identification, confirmation de noms, galerie et comparaison avant/après ; mobile-first.
- Supabase Edge Function : authentification, orchestration, limites d’appels, recherche, classement, journaux et médiation des fournisseurs.
- Secrets : PIXABAY_API_KEY dans Supabase Vault ou Edge Secrets, jamais dans le JavaScript public.
- Vision : réutiliser Cloudflare Moondream avec le repli Gemini déjà présents dans VAlex. OpenRouter vision reste une option facultative : vérifier que le modèle choisi annonce réellement image dans ses modalités d’entrée avant de lui transmettre une photo.
- Fournisseurs : adaptateurs Pixabay, recherche Google via fournisseur autorisé, et Openverse.
- Cache : requête normalisée + langue + filtres, avec TTL d’au moins 24 h pour Pixabay.
- Apprentissage : dictionnaire des concepts, alias, réponses uniques par vendeur, état de vérification et historique de versions.
- Catalogue : recherche de doublons par attributs structurés, puis similarité visuelle lorsqu’un index adapté sera disponible.
- Médias : réutiliser media_assets, media-staging, quotas et modération actuels.

## 5. Contraintes des fournisseurs

### Pixabay
L’API officielle utilise le paramètre q limité à 100 caractères. Les langues admises incluent français et anglais, mais pas ht. Pour une expression créole, envoyer le texte créole comme requête tout en utilisant fr ou en comme paramètre lang ; essayer ensuite ses variantes traduites. La limite publiée est de 100 requêtes par minute. Les résultats doivent être mis en cache au moins 24 heures. Éviter les téléchargements massifs et le hotlinking permanent.

La licence Pixabay autorise généralement les usages commerciaux, mais interdit notamment la redistribution d’un média pratiquement inchangé comme fichier autonome. Un recadrage, une correction de lumière ou un changement de taille ne rendent pas automatiquement l’œuvre réutilisable. Les logos, marques et autres droits de tiers exigent une vérification spécifique. Les images de produits de marque trouvées sur Pixabay ne doivent donc pas être automatiquement utilisées pour présenter un produit de marque comme s’il s’agissait de la marchandise exacte.

Documentation :
- https://pixabay.com/api/docs/
- https://pixabay.com/service/license-summary/
- https://pixabay.com/service/terms/

### Google
Google Custom Search JSON API n’est plus ouverte aux nouveaux clients et son service existant arrive à échéance le 1er janvier 2027. VAlex ne doit pas être construit autour de cette API. Une intégration tierce de recherche d’images doit être autorisée séparément, protégée par un plafond de coût et ne doit jamais interpréter la présence d’une image dans Google comme un droit de republication.

Documentation :
- https://developers.google.com/custom-search/v1/overview

### Openverse
Openverse expose notamment le type et la version de licence, l’URL de licence, l’auteur, l’attribution et la page source. La plateforme prévient que les métadonnées de licence peuvent être inexactes : vérifier chaque média avant usage. Respecter les conditions CC0, CC BY, NC, ND et SA selon le cas.

Documentation :
- https://docs.openverse.org/api/reference/
- https://api.openverse.org/v1/

### OpenRouter vision
N’envoyer une photo que si le modèle sélectionné annonce explicitement la modalité d’entrée image. Les requêtes texte seules ne suffisent pas à prouver cette capacité.

Documentation :
- https://openrouter.ai/docs/features/multimodal/images

## 6. Sécurité et qualité

- Authentification VAlex requise pour recherche liée au compte.
- Clés fournisseurs uniquement côté serveur.
- Limites par vendeur, boutique, source et période.
- Cache, déduplication et verrouillage des requêtes identiques simultanées.
- Contrôler le type MIME par signature réelle ; ne jamais croire le nom ni le Content-Type du navigateur.
- Prévenir SSRF : aucun téléchargement depuis une URL arbitraire fournie par l’utilisateur.
- Vérifier HTTPS, domaines de destination autorisés, redirections, taille réelle et dimensions.
- Conserver SHA-256, source, URL de page, auteur, licence, version, date et attribution.
- Journaliser les décisions et échecs sans exposer les clés ou les photos privées.
- Les aperçus privés sont signés et expirent.
- Les résultats ne sont jamais publiés sans sélection du vendeur et contrôle de modération.
- Une incertitude d’identité ou de licence bloque l’import automatique.

## 7. Phases de livraison

### Phase 0 — Fondation
Plan métier, fonctions pures de normalisation des mots-clés, expansion des requêtes, score de pertinence textuelle et calcul du consensus.

### Phase 1 — Dictionnaire haïtien
Migration SQL, concepts, alias, réponses uniques, seuil de consensus, permissions RLS et tests.

### Phase 2 — Pixabay
Adaptateur API, secret Vault, cache 24 h, limites, attribution et téléchargement contrôlé.

### Phase 3 — Atelier Luma
Parcours de confirmation, galerie, sélection, retour vendeur, maintien de l’original et statut de correspondance.

### Phase 4 — Google et Openverse
Connecteurs de secours, contrôle des coûts, licences et provenance.

### Phase 5 — Catalogue et retouches
Détection de doublons, score visuel, retouches non génératives et réversibles, intégration staging/modération.

### Phase 6 — Tests et activation graduelle
Tests unitaires, Edge, RLS, mobile et sécurité ; essai avec un petit groupe ; mesure du taux de correspondance avant activation générale.

## 8. Critères d’acceptation

- Une photo ne déclenche pas un générateur d’image par défaut.
- L’original du vendeur reste intact.
- Aucun code de langue ht non pris en charge n’est envoyé à Pixabay.
- La même personne ne peut pas voter plusieurs fois pour un même concept.
- Le consensus exige plusieurs comptes et plusieurs boutiques.
- Les résultats de similarité et les correspondances exactes sont clairement séparés.
- Chaque image importée conserve sa provenance et ses droits.
- Une image Google sans licence établie n’est pas importée.
- Le circuit de staging, quotas et modération VAlex reste obligatoire.
- Une erreur fournisseur ne détruit pas la photo originale ni la fiche du vendeur.
- Aucun coût externe n’est engagé silencieusement.
