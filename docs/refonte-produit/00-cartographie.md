# VAlex Boutique — Cartographie du formulaire « Nouveau produit »

**Périmètre audité :** branche `main`, commit de référence `7459ab28e286debec95336c32edecec6faaa5e19` ; route `#/produits/nouveau` ; SPA `site/index.html`, Worker `site/_worker.js`, dictionnaire `site/locale.js`, Edge Function IA et schéma Supabase actif.  
**Date de l’audit :** 19 décembre 2026. **Mode :** lecture seule pour le code existant et la base ; aucune requête d’écriture, migration ou modification de donnée exécutée.

## Résumé exécutif — 10 constats

1. Le formulaire est construit par `V.productForm(id)` dans `site/index.html:3674`, via la route vendeur déclarée à `site/index.html:2705`.
2. Les trois onglets partagent l’objet d’état `d` ; `collect()` lit l’onglet actif avant chaque changement d’onglet ou sauvegarde (`site/index.html:3704-3717,3752-3775,3944-3946`).
3. `#pub` et `#drf` appellent la même fonction `persist(status)` ; seule la valeur `published` / `draft` diffère (`site/index.html:3948-4063`).
4. Le Worker réécrit le script inline de la SPA et y injecte les blocs `vx-*` (`site/_worker.js:277-298`, runtime embarqué physiquement à la ligne 280).
5. Le navigateur vérifie les champs principaux, les photos, certains frais, doublons de variantes et métadonnées Worker (`site/index.html:3951-3982`, Worker runtime lignes virtuelles 229-243).
6. PostgreSQL impose des contrôles supplémentaires : prix/stock/lot, pièces, départements, images rattachées à la bonne variante, modération des photos et droits RLS. La limite par acheteur a toutefois une faille intra-commande lorsque plusieurs variantes du même produit sont achetées ensemble.
7. Le classement IA produit séparément `category_id_guess` et `audience_guess` ; aucune contrainte DB ne lie la sous-catégorie au public (`supabase/functions/valex-ai/index.ts:1334-1395`).
8. Les filtres d’accueil autorisent `audience='mixte'` dans les onglets Femmes et Hommes (`site/index.html:5650-5653,6057-6065`).
9. Plusieurs champs encore lus/écrits en base ne sont plus proposés dans le formulaire courant : couleur de fiche, unité caisse/sac/carton et maximum par client (`site/index.html:3715,3997,8464-8468,8648-8653`).
10. Cette branche ne contient que le présent rapport ; aucun changement fonctionnel n’a été fait au site ni à la base.

## Les 5 problèmes les plus importants trouvés

1. **Risque de mauvais public doublé :** catégorie et public sont appliqués indépendamment ; `mixte` s’affiche dans Femmes et Hommes.
2. **Classification IA partiellement appliquée :** une catégorie suggérée qui n’est pas dans les options du rayon actuellement sélectionné n’est pas appliquée, alors que le public peut l’être.
3. **Nouveau produit bloqué tant que la composition n’est pas choisie :** le Worker initialise `pieceMode` à vide pour un nouvel article et bloque publication **et** brouillon tant que l’utilisateur n’a pas choisi « une pièce » ou « ensemble ».
4. **Champs historiques invisibles :** `color_label`, `sell_unit`, `units_per_pack` et `max_per_buyer` sont conservés / sauvegardés, mais leurs contrôles ne sont pas rendus par `T.info`.
5. **UX Worker fragile et incohérente en kreyòl :** HTML/style inline générés dans une grosse chaîne JS, libellés Worker non présents dans le dictionnaire kreyòl, et deux boutons distincts de rédaction IA dans l’onglet Article.

---

## 1. Construction du formulaire, onglets, brouillon et publication

### Entrée et composition

- La route SPA `produits` délègue à `V.productForm(null)` pour `nouveau`, ou à `V.productForm(id)` pour une fiche existante (`site/index.html:2705`, fonction route).
- La fonction principale est `V.productForm(id)` (`site/index.html:3674`). Elle charge le produit, ses `product_variants` et `product_images`, puis construit l’objet de travail `d` (`site/index.html:3697-3717`). Les valeurs audience, âge, sexe enfant, options, prix, lots, stock, photos, couleur de fiche, livraison, unité de vente et maximum par acheteur y sont hydratées.
- Le rendu HTML est dans l’objet `T` : `T.info` (article), `T.var` (variantes/stock), `T.pho` (photos) (`site/index.html:3794-3837`).
- `paint()` reconstruit `#tb` à partir de l’onglet actif et réattache les gestionnaires (`site/index.html:3889-3943`).

### Gestion des trois onglets

| Onglet affiché | Construction | Champs / comportement |
|---|---|---|
| **Atik la / L’article** | `T.info`, `site/index.html:3794-3821` | Nom, code-barres, rayon, sous-rayon, état, public, occasions, âge, grande taille, prix, description, livraison. |
| **Varyant ak estòk / Variantes et stock** | `T.var`, `site/index.html:3823-3833`; `vrow()`, `3839-3863` | Interrupteur `#hv`, `#vlist`, variantes taille/couleur, prix, quantité, lots de 3 et 12, mesures par profil. |
| **Foto / Photos** | `T.pho`, `site/index.html:3834-3837`; `shots()`, `3873-3887` | Galerie `#shots`, ajout depuis `#pPh`, appareil photo `#pCam`, association photo/variante, maximum 8 photos. |

Le changement d’onglet appelle d’abord `collect()`, met à jour `tab`, puis appelle `paint()` (`site/index.html:3944-3946`). Les trois onglets ne sont donc pas des formulaires indépendants : ils partagent `d`. Attention : `collect()` ne relit que les champs du panneau actuellement rendu (`site/index.html:3752-3775`).

### Brouillon et publication

- Le bouton `#pub` appelle `persist('published')` ; `#drf` appelle `persist('draft')` (`site/index.html:4062-4063`).
- Les deux passent par la même séquence : collecte, validation, sauvegarde de `products`, synchronisation des variantes, rattachement des images, invalidation du cache, retour à `#/produits` (`persist()`, `site/index.html:3948-4060`).
- Une publication depuis le formulaire peut rester en brouillon pendant l’analyse des photos. Le code vérifie les lignes `media_assets` en `media-staging`, conserve le brouillon si une photo attend la modération, et ne passe automatiquement en publié qu’après approbation (`site/index.html:3986-3990,4008,4050-4058`).
- En contexte partenaire, le bouton publier peut être masqué et le statut réécrit pour conserver le statut existant ou le brouillon (`site/index.html:3741-3747,3948-3949`).

### Validations côté navigateur

Dans `persist()` (`site/index.html:3948-3982`) :

- Obligatoires : titre non vide, prix strictement positif, description non vide.
- Publication : au moins une photo, sauf cas de permissions média partenaire.
- Unité différente de `piece` : `units_per_pack` doit être au moins 2 ; validation prévue dans le code même si le contrôle correspondant n’est pas rendu actuellement.
- Livraison par défaut de la boutique : frais usuels au plus 20 % du prix unitaire minimum.
- Frais spécifiques à l’article : montant positif et au plus 20 % du prix unitaire minimum.
- Variantes : refus de deux lignes avec même combinaison taille + couleur.
- Photos : ajout limité à 8 ; retrait et association de photos à une variante.

Le Worker ajoute un deuxième garde-fou aux clics `pub` **et** `drf` (`site/_worker.js:280`, runtime virtuel lignes 229-243) :

- une composition doit être choisie (`single` ou `multiple`) ;
- en mode ensemble, au moins deux noms de pièces non vides ;
- si la limitation de départements est activée, au moins un département doit être choisi.

**Conséquence à signaler :** pour un nouveau produit, `startEditor()` initialise `pieceMode:''` ; les deux boutons sont donc bloqués jusqu’à une sélection manuelle. Pour une fiche existante, la valeur chargée par défaut est `single` si elle est absente (`site/_worker.js:280`, runtime virtuel lignes 246-254).

### Validations côté serveur / base active

- RLS sur `products` : lecture publique limitée aux produits publiés de boutiques publiques ; lecture propriétaire/admin/délégation ; insertion, modification et suppression réservées au propriétaire, à l’admin ou au rôle délégué correspondant.
- RLS sur `product_variants` et `product_images` : lecture publique seulement si `product_visible(product_id)` ; écritures liées à la propriété du produit ou aux permissions déléguées.
- RLS sur `categories` : lecture publique ; gestion globale limitée à `is_admin()`.
- RLS sur `media_assets` : lecture authentifiée limitée au propriétaire de boutique, admin/modérateur ou permission média déléguée. Storage `media-staging` : upload dans le dossier utilisateur, avec ligne `media_assets` correspondante en attente et appartenant au même utilisateur / délégataire.
- Contraintes SQL : `products.base_price_cents > 0`, titre nettoyé de longueur minimale 2, audience parmi `femme|homme|enfant|mixte`, âge parmi `0-3|4-7|8-12|13-16`, `kid_gender` parmi `fille|garcon|mixte`, `max_per_buyer` nul ou ≥ 1, unité de vente parmi `piece|caisse|carton|paquet|sac|douzaine`, unités par paquet entre 2 et 10000.
- `product_variants` : prix > 0, stock ≥ 0, `lot3_cents` et `lot12_cents` nuls ou > 0.
- Trigger `ensure_default_variant()` : crée une variante par défaut à l’insertion du produit si aucune n’existe, avec prix de base et stock 1.
- Trigger `normalize_product_publication_metadata()` : impose `piece_mode`, au moins deux pièces en mode multiple et des départements valides en mode limité ; normalise la liste de départements.
- Trigger `guard_publish()` : vérifie `shop_missing(shop_id)` avant publication.
- Trigger `guard_product_publish_media()` : refuse la publication si une photo du produit est toujours en `pending` ou `quarantined`.
- Trigger `validate_product_image_variant()` : refuse qu’une photo soit associée à une variante d’un autre produit.
- Trigger `order_items_max` / fonction `guard_max_per_buyer()` : vérifie la quantité du même produit par acheteur sur 24 heures, hors commandes annulées. **Faille identifiée :** la fonction exclut `o.id = new.order_id` de son cumul. Elle ignore donc les lignes déjà insérées dans la commande en cours. Si un panier contient deux variantes du même produit, chaque ligne peut passer séparément alors que leur somme dépasse `max_per_buyer`. Exemple : plafond 5, variante A × 3 et variante B × 3 ; les deux lignes peuvent passer. Le cumul entre commandes est vérifié, mais pas le cumul intra-commande.
- Trigger `order_items_delivery_department_guard` / fonction `guard_product_delivery_department()` : refuse une commande hors des départements autorisés d’un produit à zone limitée.

**Limite de la validation serveur :** les checks SQL valident les valeurs autorisées de `audience` et de `category_id` séparément. Aucun check, trigger ou FK trouvé ne garantit qu’un produit dans `Pantalons et shorts homme` a `audience='homme'`, ni qu’un pantalon garçon est enregistré dans une catégorie enfant.

---

## 2. Blocs injectés par scripts de correction et blocs de tableau de bord

### Injection principale

Le script `site/_worker.js` déclare `patchProductPublishingUX(source)` à la ligne 277. Il reconnaît le script de la SPA par les ancres textuelles `async productForm(id)` et `start().catch(error=>`; il évite une double injection via `window.__VALEX_PRODUCT_PUBLISHING_UX`. Le Worker ajoute les champs `piece_mode`, `included_pieces`, `delivery_scope`, `delivery_departments` à l’objet `body`, puis insère le runtime avant le démarrage de la SPA (fonction `patchProductPublishingUX`, portion physiquement située après la ligne 280). `checkoutScriptHandler()` appelle ce patch sur le script inline (`site/_worker.js:294-298`) ; le transformateur HTML utilise `checkoutScriptHandler()` (`site/_worker.js:377`).

Le runtime est une chaîne JavaScript embarquée sur une seule ligne physique (`site/_worker.js:280`). Les lignes virtuelles ci-dessous sont les lignes du texte une fois cette chaîne décodée, et non des numéros physiques du fichier Worker.

| Bloc demandé | Injecteur / emplacement | Effet réel |
|---|---|---|
| `vx-publish-guide` | `guide()`, runtime Worker virtuel 8-20 | Insère un guide 3 étapes après `#view .phead` ; ses boutons activent les onglets SPA existants. |
| `vx-composition` | `composition()` et `ensureInfo()`, runtime 31-42 et 57-61 | Insère après le champ `#pT` le choix « une seule pièce / plusieurs pièces » et les noms de pièces. |
| `vx-delivery-scope` | `delivery()` et `ensureInfo()`, runtime 50-56 et 62-65 | Insère après `#pD` la limitation aux départements haïtiens. |
| `vx-variant-help` | `ensureVariantHelp()`, runtime 67-73 | Ajoute une aide au-dessus du panneau Variantes. |
| `vx-photo-help` | `photoGuide()`, runtime 74-76 | Ajoute les consignes de photos dans l’onglet Photo. |
| `vx-photo-ai` | `photoAI()` et `ensureEditor()`, runtime 77-89 et 219-227 | Ajoute la source photo IA, l’action, la conservation de l’original, et les boutons classification / avis / transformation. |
| `vx-ai-classify` | `runAIClassify()`, runtime 150-182 | Envoie la photo à la tâche IA `describe`, montre les propositions puis les applique après confirmation. |
| `vx-ai-review` | `runAIReview()`, runtime 133-145 | Envoie l’image à `clean_photo` pour obtenir un avis de qualité. |
| `vx-ai-run` | `runAI()`, runtime 106-130 | Envoie l’image à `seller_photo`, puis propose un aperçu avant ajout à la galerie. |

Les boutons `pub` / `drf` sont interceptés en capture par `bindSaveGuards()` avant les gestionnaires de `persist()` (runtime 229-243). Le Worker lit / réinjecte les métadonnées via `readMeta()`, `bindEditorEvents()` et `startEditor()` (runtime 190-258). Le Worker enveloppe aussi `V.product()` pour ajouter `#vx-buyer-disclosure` à la fiche publique du produit (runtime 261-309) ; ce dernier bloc n’appartient pas à `#/produits/nouveau`.

**Style et langue :** ces blocs sont construits avec `style=`, `.style.cssText` et des libellés statiques directement dans le Worker (runtime virtuel 8-88). Les expressions ne réutilisent pas exclusivement les classes du design system. Les chaînes du guide, de composition, d’aide variantes, d’aide photo et d’atelier IA ne figurent pas toutes dans `FRENCH_TO_HT` (`site/locale.js:193-253`) ; le `MutationObserver` retraduit ce qu’il reconnaît, mais les chaînes absentes du dictionnaire restent en français.

### Blocs du tableau de bord vendeur — pas sur la page Nouveau produit

Ces blocs sont injectés par des wrappers de `V.dash()`, pas par `V.productForm()`. Ils sont donc liés au tableau de bord vendeur et ne sont pas des sections de `#/produits/nouveau`.

| Bloc | Source et fonction |
|---|---|
| `advCard` | `V.dash()` enveloppée, insère le conseiller après `.phead` ou au début du tableau de bord (`site/index.html:10673-10697`). |
| `.lvcard` | `levelHTML()` construit la carte ; wrapper `V.dash()` l’insère après le titre (`site/index.html:8549-8563,8571-8575`). |
| `.verifcta` | CSS à `site/index.html:1509-1511` ; wrapper `V.dash()` l’ajoute lorsque la boutique n’est pas vérifiée et qu’aucune demande n’est en attente (`8265-8272`). |
| `pcCard` | Wrapper `V.dash()` et RPC codes partenaires (`site/index.html:10550-10563`). |
| `adcCard` | Wrapper `V.dash()` et crédits d’annonce (`site/index.html:10565-10591`). |

---

## 3. Champs et identifiants demandés

| Identifiant | Emplacement / fonction | Statut actuel |
|---|---|---|
| `pT` | `T.info`, `site/index.html:3797-3799` | Actif : nom du produit. |
| `pR` | `T.info`, `3802-3803` ; `subSelect()`, `3865-3871` | Actif : rayon parent. |
| `pS` | `T.info`, `3804-3805` ; `subSelect()` | Actif : sous-rayon. |
| `pE` | `T.info`, `3806-3807` | Actif : état. |
| `pA` | `T.info`, `3808-3810` ; mapping dans `collect()`, `3754-3761` | Actif : public. Valeurs `femme`, `homme`, `garcon`, `fille`, `bebe`, `enfant`, `unisexe`. |
| `pAge` | `T.info`, `3813` ; lecture `3762` | Actif : âge enfant. |
| `pOcc` | `T.info`, `3812` ; lecture `3762` | Actif : occasions. |
| `pPlus` | `T.info`, `3814` ; lecture `3762` | Actif : grande taille. |
| `pP` | `T.info`, `3815-3817` | Actif : prix de base GDS. |
| `pD` | `T.info`, `3818-3821` | Actif : description annoncée en kreyòl. |
| `pBar` | `T.info`, `3800-3801` ; code-barres / scan `3898-3906` | Actif : code-barres. |
| `hv` | `T.var`, `3825-3829` | Actif : bascule multi-variantes. |
| `vlist` | `T.var`, `3830` ; `paint()`, `3889-3890` | Actif : conteneur des lignes variantes. |
| `v0_price`, `v0_stock` | `vrow(v,i,f)`, `3849-3852` | IDs non écrits littéralement : générés avec l’index `i`; pour la première ligne (`i=0`), le navigateur obtient ces IDs. |
| `v0_lot3`, `v0_lot12` | `vrow(v,i,f)`, `3854-3857` | Même génération dynamique par index ; champs actifs pour la première variante. |
| `shipm` | `shipHTML(d)`, `site/index.html:8484-8493` | Actif : mode de livraison. |
| `pShip` | `shipHTML(d)`, `8490-8492` ; lecture `collect()`, `3764` | Actif si frais spécifiques sélectionnés. |
| `vx-limit-department` | Worker runtime `delivery()`, virtuel 52-55 ; lecture `readMeta()`, 190-199 | Actif, injecté ; sauvegardé dans `delivery_scope` / `delivery_departments`. |
| `pPh` | `T.pho`, `site/index.html:3835-3837` | Actif : galerie. |
| `pCam` | `T.pho`, `3835-3837` | Actif : capture appareil photo. |
| `shots` | `T.pho` et `shots()`, `3836,3873-3887` | Actif : galerie / aperçus. |

### Champs historiques présents dans l’état mais pas éditables actuellement

- `colorLabelHTML(d)` construit `#pCol` (`site/index.html:8464-8468`), mais cette fonction n’est pas appelée par `T.info`. Le champ `colorLabel` est chargé et sauvegardé (`3715,3997`) sans contrôle visible pour le modifier.
- `sellUnitHTML(d)` construit `#pU` / `#pN` pour pièce, caisse, carton, paquet, sac, douzaine (`site/index.html:8648-8653`), mais n’est pas appelé par `T.info`. `collect()` lit pourtant `pU` / `pN` s’ils existent (`3764`) et `persist()` réécrit `sell_unit` / `units_per_pack` (`3997`).
- `maxBuyer` est hydraté depuis `products.max_per_buyer` (`site/index.html:3715`) et réécrit (`3997`), mais aucun champ correspondant n’est présent dans `T.info`. La fiche acheteur n’affiche que « Maximum X par client » (`10595-10598`). Ces champs sont aussi renvoyés par l’API produit (`supabase/functions/valex-product-api/index.ts:15,40`) avec `color_label`, `sell_unit` et `units_per_pack` ; ils ne sont donc pas uniquement des colonnes dormantes.
- Le test existant confirme l’absence de contrôles `pMax` et `pCol` dans le formulaire SPA (`tests/site.test.mjs:644-659`).

---

## 4. Appels IA : boutons, tâches, fournisseur, prompt et coût

### Appels depuis le formulaire

| Bouton / fonction | Appel | Rôle |
|---|---|---|
| `aiDesc` | `callAI('describe', {title, category, details, image})` | Bouton inséré dynamiquement avant `#pD` par `aiForProduct()` (`site/index.html:8108-8125`), fonction déclenchée par l’observateur de l’écran (`8171-8173`). Utilise le titre, les sélecteurs de catégorie, les détails et éventuellement la dernière photo choisie. |
| `pDescAI` | `callAI('describe', {title, category, details, language:'ht'})` | Bouton construit dans `T.info` puis lié par `paint()` (`site/index.html:3820-3821,3889-3895`). Il rédige en kreyòl sans image jointe. |
| `aiPhoto` | `callAI('clean_photo', {image})` | Bouton d’avis de photo ajouté par `aiPhotoAdvice()` (`site/index.html:10653-10671`). |
| `vx-ai-classify` | `callAI('describe', {..., image})` | Analyse photo + proposition de public et sous-catégorie (Worker runtime virtuel 150-182). |
| `vx-ai-review` | `callAI('clean_photo', {image, language:'ht'})` | Avis qualité photo, pas une transformation (Worker runtime virtuel 133-145). |
| `vx-ai-run` | `callAI('seller_photo', {photo_action, prompt, image})` | Transformation photo avec aperçu, confirmation, puis réimport dans `#pPh` (Worker runtime virtuel 106-130). |

`callAI()` exige un utilisateur connecté puis appelle `sb.functions.invoke('valex-ai', ...)` (`site/index.html:8052-8065`). Les secrets restent côté serveur ; le code frontal n’en fournit pas.

### Classification et description — tâche serveur `describe`

- Entrée Edge Function : `supabase/functions/valex-ai/index.ts`, branche `task === "describe"`, lignes 1334-1395.
- Pour une image, le backend demande d’abord à `cloudflareVision()` de décrire uniquement les éléments visuellement visibles (type d’article, nombre, couleur, forme, détails), sans deviner marque, taille ou matière (`index.ts:1334-1338`).
- Le backend charge les catégories actives de `public.categories`, construit une liste `UUID | rayon > sous-catégorie`, puis donne cette taxonomie au modèle (`index.ts:1338-1345,1365`).
- Le prompt système impose : ne rien inventer ; utiliser un ID de sous-catégorie exact ; choisir un public dans `femme|homme|garcon|fille|bebe|unisexe|unknown` ; ne jamais classer un vêtement enfant en homme/femme ; retourner `unknown` avec faible confiance si les indices manquent ; produire une description en véritable kreyòl si `language=ht` (`index.ts:1350-1365)).
- La sortie est filtrée côté serveur : `category_id_guess` doit être une feuille active ; les enums audience, sexe enfant et confiance sont bornés (`index.ts:1375-1395`).
- Fournisseur : la classification structurée passe par `askCloudflare()` / Cloudflare Workers AI (`index.ts:369-377,1367-1374`). La vision photo appelle `@cf/moondream/moondream3.1-9B-A2B`, avec fallback Gemini Vision si nécessaire (`index.ts:379-420`). Pour la génération texte compatible OpenAI, les candidats définis par le code Cloudflare sont `@cf/openai/gpt-oss-120b` puis `@cf/zai-org/glm-4.7-flash` (`index.ts:179-188`) ; le modèle effectif est celui qui réussit dans la configuration courante et ne peut pas être confirmé sans consulter les logs d’exécution.
- Quota / facturation : une description avec boutique utilise l’opération `seller_question` (1 crédit) ; avant ouverture de boutique, le quota gratuit `describe_free` est limité à 5 essais à vie (`core/ai-billing.mjs:14,20,79-120` ; `index.ts:1314-1329`). Les coûts sont imposés par le serveur via `credit_costs`, pas par le navigateur.

### Transformation photo — tâche serveur `seller_photo`

- `vx-ai-run` est la fonction cliente `runAI()` du runtime Worker ; elle appelle `seller_photo` (`site/_worker.js:280`, runtime virtuel 106-130).
- Le backend utilise `sellerPhotoEdit()` (`supabase/functions/valex-ai/index.ts:675-812`). Il exige les identifiants Cloudflare du coffre, contrôle la photo source, la redimensionne, appelle le modèle `@cf/black-forest-labs/flux-2-klein-4b` (`index.ts:698-717,741-762`), puis contrôle la sortie avant de sauvegarder l’aperçu privé (`index.ts:794-810`).
- Prompt de base serveur : préserver exactement le produit, son contour, sa couleur, sa texture, coutures, étiquettes et éléments inclus ; ne jamais inventer texte, logo, prix, marque ou accessoire ; modifier uniquement l’arrière-plan, l’éclairage ou la scène (`VALEX_IMAGE_POLICY`, `index.ts:667-697`).
- Actions disponibles côté serveur : amélioration lumière/netteté, nouvelle scène, fond studio, retouche protégée, suppression du fond, trois variantes (`index.ts:685-693`). Le choix « mannequin » du Worker est converti en `new_scene` avec un prompt qui demande explicitement un mannequin ou modèle **adulte** (`site/_worker.js:280`, runtime virtuel 114-116) ; ce choix mérite une règle particulière pour les vêtements enfant.
- L’image résultat est conservée dans `ai-private-media` avec une URL signée expirant après 3600 secondes ; elle n’est pas publiée automatiquement. Après confirmation, le navigateur charge l’image via `#pPh`, puis le flux normal de staging/modération s’applique (`index.ts:30-35,82-106,799-810`; Worker runtime virtuel 122-130).

### Avis de photo — tâche serveur `clean_photo`

`cleanPhoto()` commence par une évaluation de qualité via Cloudflare Vision : netteté, éclairage, cadrage, arrière-plan, recadrage et reflets. Sans `removeBackground`, elle retourne seulement `advice` et `cutout:null` (`supabase/functions/valex-ai/index.ts:592-610`). Les appels `aiPhoto` et `vx-ai-review` n’envoient pas `remove_background` ; ils demandent donc un avis, pas une retouche. Pourtant `billingFor('clean_photo')` choisit `photo_light_enhance` (2 crédits), sauf action explicite `remove_background` (1 crédit) (`core/ai-billing.mjs:115-120)). **Risque :** un bouton présenté comme simple avis peut consommer le tarif de l’amélioration photo.

### Estimation du coût fournisseur image

La table active `credit_costs` indique les crédits facturés au vendeur : lumière 2, nouvelle scène 5, fond Pro 3, retouche protégée 7, détourage 1, trois variantes 12 ; question IA vendeur 1. Ce sont des crédits VAlex, pas le prix USD payé au fournisseur.

Pour FLUX.2 Klein 4B, les tarifs Workers AI publiés sont de 0,000059 USD par tuile d’entrée 512×512 et 0,000287 USD par tuile de sortie 512×512 ; la grille générale indique 0,011 USD / 1 000 Neurons avec une allocation gratuite quotidienne de 10 000 Neurons. Le code VAlex réduit la source à 480 px max et la sortie à 768 px max : **ordre de grandeur du seul appel FLUX : environ 0,00035 à 0,00121 USD par image**, selon le nombre de tuiles de sortie. Ce chiffre **exclut** les appels de contrôle visuel Moondream, les éventuels fallback Gemini, les tentatives en erreur et l’infrastructure. Source tarifaire officielle, publiée le 9 décembre 2026 : [Cloudflare Workers AI — Pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).

---

## 5. Base de données, catégories, RLS et catalogue public

### Tables et colonnes liées au formulaire

Structure vérifiée en lecture seule dans la base Supabase active, via `information_schema.columns`, `pg_constraint`, `pg_policies`, `pg_trigger` et `pg_proc`.

| Table | Colonnes liées au formulaire / catalogue |
|---|---|
| `public.products` | `id, shop_id, category_id, declared_category_id, title, description, condition, status, has_variants, base_price_cents, compare_at_cents, audience, occasions, age_group, kid_gender, plus_size, barcode, color_label, ship_mode, ship_fee_cents, sell_unit, units_per_pack, max_per_buyer, piece_mode, included_pieces, delivery_scope, delivery_departments, published_at`. |
| `public.product_variants` | `id, product_id, size, color, color_hex, price_cents, stock, measures, is_default, position, lot3_cents, lot12_cents`. |
| `public.product_images` | `id, product_id, storage_path, position, is_primary, color, variant_id`. |
| `public.media_assets` | `id, shop_id, product_id, uploaded_by, bucket, storage_path, mime, bytes, kind, status, reviewed_by, review_note, deleted_at, publish_bucket, moderation_provider, moderation_model, moderation_confidence, moderation_categories, moderation_decision, orientation, aspect_ratio, moderation_version`. |
| `public.categories` | `id, parent_id, slug, label, position, measure_profile, is_active`. |

Images et contrôle IA : le formulaire charge des photos liées au produit, puis les rattache à `product_images`. Les médias en staging sont suivis dans `media_assets` et ne doivent pas devenir visibles tant que le contrôle n’est pas approuvé. Les migrations qui documentent ce pipeline dans le dépôt comprennent `20261210130000_private_media_staging.sql`, `20261210134158_complete_staged_product_media.sql` et `20261211004000_public_catalog_only_approved_product_images.sql`.

### Catégories actives

La base active contient 39 catégories actives : 8 rayons racines et 31 sous-catégories. `loadCategories()` charge les catégories actives, sépare les racines `S.rayons` et remplit `S.subs` (`site/index.html:2348-2375`). `subsOf()` et `catBySlug()` servent aux sélecteurs (`site/index.html:2376-2378`).

Rayons racines et sous-catégories actifs (liste complète relevée dans la base) :

- **Vêtements (`mode`)** : Hauts femme (`mode-hauts-femme`), Robes et jupes (`mode-robes`), Pantalons et shorts femme (`mode-bas-femme`), T-shirts et chemises homme (`mode-hauts-homme`), Pantalons et shorts homme (`mode-bas-homme`), Ensembles et tenues (`mode-ensembles`).
- **Chaussures (`chaussures`)** : Baskets, Chaussures femme, Chaussures homme, Sandales et claquettes.
- **Sacs et accessoires (`sacs`)** : Sacs à main, Sacs à dos, Bijoux et montres, Lunettes/casquettes/ceintures.
- **Téléphones et électronique (`tech`)** : Téléphones, Écouteurs et casques, Chargeurs et accessoires, Ordinateurs et tablettes.
- **Beauté et soins (`beaute`)** : Parfums, Maquillage, Cheveux et perruques, Soins du corps.
- **Maison et cuisine (`maison`)** : Cuisine, Décoration, Électroménager.
- **Bébé et enfant (`bebe`)** : Vêtements enfant (`bebe-vetements`), Jouets, Soins bébé.
- **Autres (`autre`)** : Sport, Livres et école, Divers.

Les catégories ont `parent_id`, `slug`, `label` et `measure_profile`, mais **pas de colonne audience/sexe**. Les slugs `mode-bas-femme`, `mode-bas-homme` et `bebe-vetements` ne sont donc pas liés par contrainte DB à `products.audience` ou `kid_gender`.

### Vue et parcours du catalogue public

- `public.catalog_products` agrège produits publiés, boutiques actives et approuvées, rayon/sous-catégorie, audience, âge, public enfant, occasions, grande taille, prix min/max, stock total, variantes couleur et chemins images publics. Sa définition a été lue en base (`pg_get_viewdef('public.catalog_products')`) ; la migration de vue actuellement suivie est `supabase/migrations/20261211004000_public_catalog_only_approved_product_images.sql:22-112`.
- `fetchCatalog()` lit `catalog_products`, applique rayon, sous-catégorie, boutique, texte, ville, stock et prix max, puis met en cache 20 secondes (`site/index.html:2482-2517`).
- `V.home()` récupère le catalogue et filtre les onglets audience ; les produits `mixte` sont inclus en Femme **et** Homme (`site/index.html:5637-5696`, surtout 5650-5653).
- `AUD_FILTER` sert aux rayons/couvertures ; Femme et Homme y incluent `mixte`, Enfant utilise `audience='enfant'` ou le rayon bébé (`site/index.html:6057-6065`). La grille des cercles enfants filtre en plus `kid_gender` et `age_group` (`site/index.html:6150-6161`).
- `V.rayon()` utilise `_listing()` pour une catégorie et ses sous-catégories (`site/index.html:5782-5797`). `V.search()` utilise aussi `_listing({q})` ; les suggestions de sous-catégories viennent de `S.cats` (`site/index.html:5799-5825`). Les filtres de recherche appliquent également audience, prix, ville, promotion et stock (`_listing()`, `site/index.html:5737-5780)).
- Le détail public des produits utilise les mêmes champs pour afficher les variantes, les lots et les limites de quantité (`site/index.html:5977,6295-6296,6366`).

### Historique des migrations / limites de provenance

- Les migrations présentes documentent surtout les évolutions récentes : variantes/images, staging, visibilité des images approuvées, frais et règles de commande.
- Recherche GitHub effectuée sur les créations `CREATE TABLE products`, `product_variants`, `product_images`, `categories` et sur `guard_max_per_buyer` : **introuvable** dans les fichiers suivis. Les structures et fonctions correspondantes sont confirmées par introspection de la base active ; ne pas inventer le nom d’une migration initiale.
- Les migrations contiennent des appels de commande à `line_total(v.price_cents, v.lot3_cents, v.lot12_cents, q)` (`20261212115000_charge_delivery_only_in_separate_mode.sql:70`, également `20261210182944_enforce_adult_age_for_shop_and_orders.sql:174`). La définition runtime de `public.line_total()` a été lue dans PostgreSQL.

---

## 6. Occurrences textuelles / identifiants demandés

Recherche effectuée dans les fichiers principaux (`site/index.html`, `site/_worker.js`, `site/locale.js`, Edge Function IA), dans les tests et dans les migrations pertinentes. Les occurrences ci-dessous distinguent les contrôles du formulaire des faux positifs sémantiques.

| Terme recherché | Occurrences pertinentes et sens |
|---|---|
| « couleur fiche » | `site/index.html:8464-8468`, fonction `colorLabelHTML(d)` (`#pCol`) ; helper non appelé par `T.info`. La valeur `color_label` est toutefois renvoyée dans l’API produit (`supabase/functions/valex-product-api/index.ts:15,40`). |
| Équivalent kreyòl | `site/locale.js:253` : « Koulè fich sa a » pour « Couleur de cette fiche ». Entrée de dictionnaire, pas un contrôle actuellement rendu. |
| Maximum client / jour | Libellé traduit : `site/locale.js:251` (« Maximum par client et par jour » / « Maksimòm pou chak kliyan pa jou »). Lecture/écriture : `site/index.html:3715,3997`. Affichage acheteur : `site/index.html:10596-10597`. L’API produit sélectionne puis expose `max_per_buyer` (`supabase/functions/valex-product-api/index.ts:15,40`). Base : trigger `order_items_max` et fonction `guard_max_per_buyer()` (voir le risque de dépassement dans une même commande ci-dessus). Le test actuel affirme l’absence du contrôle vendeur `pMax` dans le formulaire (`tests/site.test.mjs:644-659`). |
| `caisse` | Mot exact uniquement dans le helper d’unité de vente : commentaire `site/index.html:8648`, entrée `UNITS.caisse` `8649`, libellé de secours dans le calcul du champ `pN` `8652`. Traduction : `site/locale.js:246`. Les formes « encaisse », « encaisser » et « encaissement » ne sont pas le mot exact `caisse`. |
| `carton` | Champ lot de 12 pièces / carton (`site/index.html:3856-3857`), helper unité de vente (`8648-8649`). Traduction : `site/locale.js:247`. Le mot est aussi présent dans l’aide du lot de prix (`3853`). |
| `sac` | Unité historique : `site/index.html:8649`, traduction `site/locale.js:249`. Autres usages : logo-sac animé (SVG `#sac` / CSS, `site/index.html:1116,3313`), profil de mesure `sac` (`2098`), catégorie / icône sacs (`2102,6064-6065,6603`), exemple de recherche (`8146`), synonyme IA créole `sak:'sac'` (`8308`). Hors formulaire : animation de sac dans `site/loading-animations.css:1,70` et `site/loading-animations.js:1` ; fixture « sac en cuir » du diagnostic IA (`supabase/functions/valex-ai/index.ts:1052`), fixtures dans `tests/site.test.mjs:37,39-40,64` et test d’animation `tests/ai-studio-entry.test.mjs:27`. |
| `lot3` | `site/index.html:3712-3713` hydratation ; `3772` collecte ; `3854-3855` champ ; `3919` ajout variante ; `3925` calcul aperçu ; `4015,4030` sauvegarde SQL ; `5977` aperçu panier ; `6296` calcul du total ; `6366` choix du lot ; `6579,6581` génération de variantes dans le sélecteur. |
| `lot12` | `site/index.html:3712-3713,3772,3856-3857,3919,3925,4015,4030,6295,6366,6579,6581` ; mêmes étapes que `lot3`, avec lot de 12 / carton. |
| « Article 1 » / « Atik 1 » | **Introuvable** comme chaînes exactes dans la SPA, le Worker, le dictionnaire, l’Edge Function et les tests. Le libellé dynamique réellement rendu est `Nom de la pièce ${i+1}` dans le runtime Worker (`site/_worker.js:280`, runtime virtuel ligne 27) : la première ligne devient « Nom de la pièce 1 ». |
| `vx-piece-mode` | Worker uniquement : `site/_worker.js:280`, runtime virtuel lignes 36-37 (radios), 191 (lecture), 205-207 (gestion du changement). Pas de champ littéral dans `site/index.html` ni le dictionnaire. |
| `v0_price`, `v0_stock`, `v0_lot3`, `v0_lot12` | **Aucune chaîne littérale** trouvée. Les identifiants sont créés dynamiquement dans `vrow(v,i,f)` (`site/index.html:3839-3862`) avec l’index `i` ; la ligne initiale (`i=0`) donne les quatre IDs demandés. |
| `vx-limit-department` | Worker uniquement : `site/_worker.js:280`, runtime virtuel lignes 53-55 (contrôle), 194 et 209 (lecture / événement). |
| `pPh`, `pCam`, `shots` | `site/index.html:3834-3837` (champs) ; `shots()` `3873-3887` ; upload et capture `3931-3940`. |

---

## 7. Reproduction logique du bug : pantalon garçon dans Femme et Homme

**Le cas exact du produit signalé n’a pas été retrouvé dans les lignes de produits actuellement retournées par l’échantillon de la base active.** La reproduction ci-dessous est celle du chemin de code : elle explique comment le résultat est possible, sans prétendre avoir retrouvé ou modifié la fiche précise.

1. **Réponse IA.** `runAIClassify()` envoie la photo à `callAI('describe')` (Worker runtime virtuel 150-161). Le prompt serveur accepte `audience_guess='unisexe'` et renvoie indépendamment `category_id_guess` (`supabase/functions/valex-ai/index.ts:1356-1365,1378-1394`).
2. **Sous-catégorie.** Le backend construit une taxonomie de feuilles, dont « Pantalons et shorts homme » et « Pantalons et shorts femme » (`index.ts:1338-1345`). Mais le Worker n’applique `category_id_guess` que si cet ID est déjà présent dans les options du `#pS` actuellement affiché (runtime virtuel 165). Il ne change pas automatiquement le rayon `#pR` pour rendre la catégorie cible sélectionnable.
3. **Public.** Le même Worker applique le public séparément (runtime virtuel 162-179). `unisexe` devient `publicChoice='unisexe'`, puis `collect()` le transforme en `audience='mixte'`, sans `kid_gender` (`site/index.html:3754-3761`). Si l’IA retourne une catégorie homme et un public unisexe — ou si la catégorie proposée n’est pas appliquée mais le public oui — le couple est accepté.
4. **Sauvegarde.** `persist()` écrit `category_id` et `audience` séparément (`site/index.html:3991-3997`). Les checks DB n’interdisent pas `category_id=mode-bas-homme` avec `audience='mixte'` ; les contraintes ne vérifient que les domaines possibles.
5. **Accueil.** `V.home()` filtre Femme et Homme chacun par `p.audience===aud` **ou** `p.audience==='mixte'` (`site/index.html:5650-5653`). `AUD_FILTER` répète le même choix pour Femme et Homme (`6057-6060`). Donc ce produit apparaît dans les deux onglets. Dans le flux Enfants, la condition d’accueil autorise aussi `mixte`, mais les cercles d’âge enfants réclament `kid_gender` et `age_group` (`6150-6157`) : cela peut produire une visibilité incohérente entre le feed et les tuiles enfants.

**Reproduction déterministe du filtre :** pour un objet produit dont `audience='mixte'`, les prédicats Femme et Homme sont tous deux vrais ; le slug de sous-catégorie n’est pas consulté par le filtre feed à cette étape.

**Observation DB complémentaire :** la requête de contrôle sur les titres contenant « pantalon » n’a pas ramené le pantalon garçon précis. Elle a toutefois retourné une autre fiche « Pantalon noir à jambe droite, style classique » classée dans « Hauts femme » avec audience nulle : exemple distinct de divergence entre titre et catégorie, pas preuve du cas signalé.

---

## 8. Risques et ordre conseillé des travaux

1. **P0 — Cohérence taxonomie/public :** définir une seule règle métier pour catégorie, public, `kid_gender` et âge. Si l’IA propose `unknown` ou faible confiance, demander une confirmation ; si la sous-catégorie change de rayon, synchroniser `pR` et `pS`. Ajouter une validation serveur / DB qui refuse les couples manifestement incohérents. Ne pas laisser `mixte` signifier « tout public » par défaut pour un vêtement enfant.
2. **P0 — Filtres d’accueil :** décider explicitement si `mixte` doit vraiment apparaître dans Femmes et Hommes, et si un produit mixte peut apparaître dans Enfants. Aligner le feed, `AUD_FILTER`, les filtres de recherche et les tuiles d’âge.
3. **P1 — Champs historiques et limite d’achat :** choisir quoi faire de `color_label`, `sell_unit`, `units_per_pack` et `max_per_buyer` : les remettre dans un parcours simple et traduit, ou documenter leur dépréciation sans les écraser silencieusement. Le contrôle SQL du maximum par client existe, mais le vendeur ne peut pas régler le champ depuis le formulaire et le trigger exclut les autres lignes de la commande en cours ; corriger et tester aussi le cumul entre variantes d’une même commande.
4. **P1 — Composition :** donner un défaut sûr `single` pour les nouveaux produits ou expliquer plus tôt pourquoi le choix est obligatoire. Garder les validations serveur additives et préserver les données historiques.
5. **P1 — IA :** aligner les actions description et classification pour éviter deux boutons rédaction équivalents ; ne pas appliquer un public si la catégorie proposée est incompatible ou indisponible dans le rayon courant ; clarifier qu’un avis photo n’est pas une transformation et facturer en conséquence.
9. **P1 — Limite par acheteur :** corriger `guard_max_per_buyer()` pour cumuler aussi les lignes déjà présentes dans la commande courante (ou agréger les quantités par `product_id` dans `place_order()` avant insertion). Ajouter un test avec deux variantes du même produit dont la somme dépasse la limite.
10. **P2 — Prix des lots :** les contraintes DB exigent que `lot3_cents` et `lot12_cents` soient positifs, mais ne vérifient pas qu’ils soient moins chers que le prix régulier correspondant. `line_total()` applique les lots de 12, puis de 3, même si le prix du lot est supérieur au prix unitaire cumulé. L’aperçu frontend ne montre une remise que si le lot est moins cher, mais il ne bloque pas une valeur plus élevée. Ajouter une validation serveur ou ne pas appliquer un lot plus cher que le prix unitaire cumulé.
6. **P1 — Langue / design :** déplacer les chaînes Worker vers i18n, compléter le kreyòl et remplacer les styles inline des blocs injectés par les classes du design system.
7. **P2 — Robustesse Worker :** remplacer les injections basées sur les ancres textuelles fragiles par des points d’extension stables ; ajouter un test de non-régression qui vérifie l’écran final rendu, pas uniquement la présence des chaînes dans le fichier.
8. **P2 — Sauvegarde par étapes :** `persist()` enchaîne plusieurs écritures REST (produit, variantes, images) ; un échec tardif peut laisser une fiche brouillon partiellement enregistrée. Évaluer une RPC transactionnelle de sauvegarde dans un chantier séparé, sans toucher aux paiements/portefeuille.

### Contrôle supplémentaire à ajouter à la suite de l’audit

Le trigger `guard_max_per_buyer()` calcule `already` avec `o.id <> new.order_id`. L’exclusion évite de compter les lignes déjà créées dans la commande actuelle. Or `place_order()` insère les éléments de `p_items` en boucle, et `order_items` n’a pas d’index/contrainte unique sur `(order_id, product_id)` : seul l’ID de ligne est unique. Un test de non-régression devrait créer une commande de test contenant deux variantes du même produit, chacune sous le maximum individuel, mais dont la somme le dépasse. Le résultat attendu est un refus de la commande entière. La fonction SQL peut être corrigée en comptant les autres lignes du même produit déjà insérées dans `new.order_id`, en plus des commandes antérieures des dernières 24 heures. Aucun test ou achat réel n’a été lancé dans cet audit.

### Trois vérifications à effectuer sur téléphone (360 px minimum)

1. Créer un pantalon garçon avec l’analyse photo ; vérifier la sous-catégorie, le public, l’âge et que le produit ne s’affiche pas dans Femmes ou Hommes après publication.
2. Passer Français → kreyòl en gardant la page Nouveau produit ouverte ; vérifier chaque bloc Worker (guide, composition, départements, aide variantes, atelier photo) sans mélange de langue.
3. Créer un produit à variantes avec prix unitaire, lot de 3, lot de 12 et photos associées ; sauvegarder en brouillon, rouvrir, et vérifier prix, stock, photos, associations et aperçus sans créer de vraie commande.

### Tests et limites de cet audit

- Tests repo identifiés : `npm test` (`package.json`) ; `tests/site.test.mjs:631-683` vérifie la présence du patch Worker, des métadonnées de composition/livraison, des boutons IA et du garde-fou de classification. Un test affirme explicitement l’absence de `pMax` et `pCol` dans le formulaire SPA (`tests/site.test.mjs:644-659`).
- Le workflow `.github/workflows/verify.yml` exécute `npm run check`, `npm test`, les vérifications Deno et `npm run dry-run`, mais se déclenche sur push `main`, pull request vers `main` ou lancement manuel. Aucun workflow n’a été déclenché pour cette branche de documentation.
- Aucune création, suppression ou modification de données Supabase n’a été faite. Le schéma, les politiques RLS, triggers, fonctions SQL et tarifs `credit_costs` ont été interrogés en lecture seule.
- Les noms d’objets SQL cités sont ceux lus dans la base active. Les fichiers historiques de création initiale de `products`, `product_variants`, `product_images`, `categories` et du trigger `guard_max_per_buyer` n’ont pas été trouvés dans le dépôt ; ne pas déduire leur nom.
- Les tarifs USD sont une estimation fournisseur documentée pour FLUX seul, pas une facture de compte Cloudflare ni le coût global des analyses Moondream/Gemini.

