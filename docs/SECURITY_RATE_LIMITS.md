# VAlex — limites anti-saturation et quotas de téléversement

Cette modification ajoute plusieurs niveaux de limitation. Elle conserve la règle Cloudflare existante de protection contre les identifiants compromis et ne modifie pas les quotas de stockage par boutique.

## 1. Limitation à l'entrée Cloudflare Worker

Les compteurs Worker sont des freins rapides par adresse IP et par centre Cloudflare. Ils sont approximatifs et ne constituent pas un compteur mondial strict.

- Pages et ressources du site : 3 000 requêtes par 60 secondes.
- Routes API servies par le Worker : 900 requêtes par 60 secondes.
- Routes de téléversement R2 : 600 requêtes par 60 secondes.

Les seuils réseau sont volontairement élevés parce que plusieurs clients peuvent partager une même adresse IP (opérateur mobile, foyer, école ou entreprise). Les plafonds individuels stricts sont appliqués en base de données. Si une liaison de limitation manque, les routes API échouent de manière fermée au lieu de laisser passer silencieusement les requêtes.

## 2. Limites des opérations d'écriture en base

Les RPC d'écriture qui utilisent déjà `private.take_limit` reçoivent aussi des compteurs atomiques UTC par minute, heure et jour :

- Par compte authentifié : 120/minute, 900/heure, 3 000/jour.
- Par adresse IP : 900/minute, 6 000/heure, 20 000/jour.

Les limites individuelles déjà présentes pour chaque RPC sont conservées. Les tâches de confiance qui utilisent le rôle `service_role` ne consomment pas les nouveaux plafonds agrégés.

**Périmètre :** cela couvre uniquement les RPC d'écriture qui appellent déjà `private.take_limit`. Cela ne transforme pas tous les appels REST de lecture de Supabase en trafic passant par Cloudflare.

## 3. Limites des fichiers

Les quotas sont atomiques et appliqués côté serveur. Ils comptent les écritures réelles dans Storage ou les envois vers R2, pas les simples réservations de médias.

| Catégorie | Par minute | Par heure | Par jour |
|---|---:|---:|---:|
| Médias de conversation et pièces jointes | 12 | 50 | 100 |
| Statuts | 3 | 10 | 30 |
| Pièces jointes au support | 3 | 10 | 30 |
| Documents d'identité et livreurs | 2 | 6 | 20 |
| Photos de profil | 3 | 10 | 20 |
| Photos relais | 8 | 30 | 100 |
| Preuves de défis (R2) | 3 | 10 | 20 |
| Publications vidéo (R2) | 2 | 8 | 20 |
| Images produits/boutiques en stockage temporaire | 10 | 40 | 80 |
| Vidéos produits (R2 ou ancien bucket direct) | 4 | 12 | 30 |

Plafond global supplémentaire : **25 fichiers/minute, 100/heure et 200/jour par compte**. Pour les envois directs dans Supabase Storage, le plafond IP partagé est de 900/minute, 6 000/heure et 20 000/jour.

Les limites de boutique préexistantes restent inchangées : 20 images/jour, 3 vidéos/jour, 1 Gio par boutique, ainsi que les plafonds de taille individuels déjà configurés.

## 4. Limites connues et suite nécessaire

Les appels effectués par le SDK Supabase du navigateur vont directement vers le domaine Supabase et ne traversent pas le Worker Valex. Le limiteur Cloudflare protège donc les routes qui arrivent au Worker, et les quotas SQL protègent les RPC d'écriture ciblées et les téléversements Storage/R2. Les lectures REST directes ne sont pas toutes couvertes par un compteur global. Pour les centraliser, il faudrait migrer ces accès derrière une passerelle API, ce qui est un chantier distinct et doit être réalisé progressivement pour ne pas casser le site.

Les compteurs Cloudflare Worker sont approximatifs et séparés par emplacement Cloudflare ; Cloudflare précise qu'un seuil peut être dépassé avant la synchronisation des compteurs. Les compteurs SQL, eux, sont atomiques dans PostgreSQL.

## 5. Ordre de déploiement

1. Appliquer la migration SQL.
2. Déployer le Worker et les trois liaisons de limitation Cloudflare.
3. Vérifier une navigation réelle, un téléversement autorisé et un compte de test qui dépasse les limites.
4. Surveiller les réponses HTTP 429/503 et les journaux avant d'augmenter ou de réduire un plafond.
