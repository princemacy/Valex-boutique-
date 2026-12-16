# Audit VAlex AI — 16 décembre 2026

## État du code vérifié

### Identifiants des produits
- La migration `20261211214403_product_public_codes_and_scoped_api_keys.sql` ajoute `products.public_code`, attribue un code de dix chiffres, impose son unicité et son immutabilité, et génère le code à l'insertion.
- Le tableau partenaire affichait déjà ce code. Le catalogue vendeur principal et la fiche produit publique ne l'affichaient pas.
- Cette branche ajoute l'affichage de la référence dans ces deux écrans et renforce le test correspondant. Aucune nouvelle migration ni aucun second identifiant ne sont nécessaires.

### Studio Photo
- Le parcours Luma existe réellement côté interface et côté fonction Supabase `valex-ai`. Les actions serveur présentes sont l'amélioration légère, le détourage, le fond studio, le nouveau décor, la retouche protégée et les variantes.
- L'ajout d'une image sans texte est déjà acheminé vers l'action photo par défaut. Cette branche route automatiquement les pièces jointes vers Luma (ou Luma Pro si le droit Pro Boutique est actif) et rend les quatre actions photo courantes plus visibles.
- Les actions rapides préremplissent la demande : l'utilisateur doit encore appuyer sur Envoyer. Cela évite qu'un simple choix de fichier déclenche un débit de crédits sans action explicite.
- Les rendus restent des aperçus privés. L'original n'est pas remplacé par ce traitement.
- Les instructions envoyées au modèle demandent de conserver l'identité, la forme, les proportions, la couleur et les détails du produit. Toutefois, le modèle d'édition est génératif : le prompt ne constitue pas une garantie mathématique ou pixel à pixel. L'aperçu doit être comparé à l'original avant toute utilisation ou publication.
- Les demandes de placement sur mannequin/personne sont explicitement arrêtées dans l'interface tant qu'un vrai parcours d'essayage virtuel validé n'est pas intégré. Elles ne doivent pas retomber sur une retouche générique qui ferait croire que la fonction est disponible.

## IA vidéo : état réel

- Le code actuel gère l'import/téléversement, le stockage R2, la modération et la publication de vidéos.
- Ce pipeline ne crée pas une vidéo IA depuis une photo ou un prompt.
- La politique produit existante classe la génération vidéo IA et le montage par modèle comme non activés commercialement. Aucun endpoint de génération vidéo n'a été trouvé dans la fonction `valex-ai` ni dans l'interface Luma.
- Un fournisseur peut techniquement proposer image-to-video, mais les schémas et informations consultés ne certifient pas la conservation exacte de la silhouette, de la taille relative, des inscriptions ou des détails d'un article. Il ne faut donc pas présenter une vidéo générative comme respectant à 100 % la fidélité du produit.

## Conditions obligatoires avant activation de la vidéo IA

1. Choisir un fournisseur et un endpoint réels, confirmer les formats, durées, limites, droits d'utilisation et coûts actuels.
2. Stocker la clé fournisseur uniquement dans le coffre de secrets serveur. Aucun appel fournisseur direct depuis le navigateur avec une clé privée.
3. Créer une file de tâches avec identifiant idempotent, état explicite (`queued`, `processing`, `failed`, `ready_for_review`, `approved`, `published`), reprise contrôlée et gestion des délais.
4. Réserver les crédits avant l'appel, capturer uniquement au succès et libérer au moindre échec. Appliquer les limites quotidiennes et les protections contre les doubles soumissions.
5. Envoyer la source depuis le stockage privé, rapatrier le résultat fournisseur dans le stockage R2 privé VAlex, puis appliquer modération, analyse et contrôle de sortie. Ne pas dépendre d'un lien CDN fournisseur temporaire pour la livraison finale.
6. Lier le travail au produit par son UUID interne et afficher également son `public_code`. Une génération ne doit jamais publier ou remplacer automatiquement les photos/vidéos du produit.
7. Exiger une validation humaine avant publication et conserver l'original comme référence de comparaison.
8. Ajouter des tests de bout en bout couvrant les succès, délais dépassés, échecs fournisseur, crédits, doublons, droits d'accès, modération, reprise et publication.

## Règle de fidélité produit

Si la conservation stricte de l'objet est une exigence absolue, privilégier le détourage et le compositing qui réutilisent les pixels du produit d'origine. Une IA peut créer le décor ou le mouvement autour du produit, mais l'objet lui-même doit provenir de la source originale. Un essayage sur mannequin est une visualisation indicative et ne peut être garanti identique à l'article réel sans contrôle humain.

## Limite de cette livraison

Cette branche apporte l'affichage des codes produit, les actions rapides et les garde-fous d'interface du Studio Photo. Elle n'active pas la génération vidéo, ne change pas les tarifs/crédits, ne modifie aucune migration et ne déploie rien en production. La configuration des secrets fournisseur et les validations opérationnelles restent nécessaires avant l'activation de la vidéo IA.
