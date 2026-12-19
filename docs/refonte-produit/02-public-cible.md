# Tâche 2 — Cohérence du public cible des produits

**Dépôt :** `princemacy/Valex-boutique-`  
**Statut :** implémentation proposée dans la PR #334 ; migration SQL non appliquée à Supabase de production.

## Règles du catalogue

1. Les sous-rayons `mode-hauts-femme`, `mode-bas-femme` et `chaussures-femme` imposent `audience = femme`.
2. Les sous-rayons `mode-hauts-homme`, `mode-bas-homme` et `chaussures-homme` imposent `audience = homme`.
3. Le rayon `bebe` (y compris ses sous-rayons) impose `audience = enfant`.
4. La présence de `kid_gender` ou de `age_group` impose également `audience = enfant`.
5. Dans les rayons génériques `mode` et `chaussures`, un produit ne peut être publié sans public cible explicite.
6. `audience = mixte` reste autorisé dans les catégories génériques et rend le produit visible dans Femmes et Hommes.
7. Les marqueurs enfants et le rayon Bébé sont prioritaires dans le filtrage public : un produit enfant ne doit jamais être présenté dans Femmes ou Hommes.

## Formulaire vendeur

- Le formulaire préselectionne le public lorsque le sous-rayon détermine une cible unique.
- Si le vendeur choisit une cible contradictoire, l’interface affiche une explication et bloque la sauvegarde.
- Une tranche d’âge n’est conservée que lorsque le public est Enfant.
- Le contrôle navigateur améliore le retour utilisateur ; le déclencheur PostgreSQL demeure la protection d’autorité.

## Migration et sûreté des données

La migration `20261219193000_product_audience_consistency.sql` :
- backfill les valeurs vides uniquement pour les catégories dont le public est sans ambiguïté ;
- interrompt la migration si des valeurs déjà renseignées contredisent le rayon ou les marqueurs enfant ;
- ajoute un déclencheur avant insertion/mise à jour ;
- ajoute une contrainte empêchant les marqueurs enfant sans public Enfant.

La lecture seule de production précédant la PR a trouvé :
- zéro conflit entre un public renseigné, les marqueurs enfant et les sous-rayons genrés ;
- un seul public vide dans une catégorie explicitement féminine, que le backfill peut dériver en `femme` ;
- une fiche publiée non classée dans un rayon mode/chaussures, qui correspond à cette même catégorie féminine explicite.

Aucune migration n’est appliquée à la base de production par cette PR. La CI applique la migration uniquement à une base PostgreSQL 17 jetable et vérifie le backfill, les dérivations automatiques et les refus de combinaisons incohérentes.

## Contrôles avant publication

- `npm test` et `npm run check` doivent réussir.
- Le workflow isolé PostgreSQL doit réussir sur la migration et les cas positifs/négatifs.
- Le smoke test du Worker doit confirmer que les filtres et le formulaire restent fonctionnels.
- Le hash CSP doit correspondre au script inline livré.
- Le service worker public et sa copie intégrée dans `site/_worker.js` doivent être identiques ; le cache PWA passe de v64 à v65.
- Après fusion, le nouveau déploiement Cloudflare doit être confirmé avant d’annoncer la mise en ligne.
